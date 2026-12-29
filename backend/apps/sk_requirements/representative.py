"""Who submits the requirements of a barangay's SK council.

Several people can hold SK seats in one barangay, so ONE account is the representative: it alone uploads, replaces and withdraws the
requirements. The other SK accounts can look at everything. An SK asks to be the representative and LYDO decides.
"""
from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsAdminRole
from apps.accounts.verification import is_id_verified

from .models import SKBarangay, SKRepresentativeRequest

NOT_REPRESENTATIVE = 'Only your barangay\'s SK representative submits the requirements. Ask LYDO to make you the representative, or ask the representative to submit.'


def own_barangay(user):
    from .views import _own_barangay
    return _own_barangay(user)


def is_representative(user, barangay):
    return bool(barangay and user and getattr(user, 'pk', None) and barangay.representative_id == user.pk)


def refuse_unless_representative(user, barangay):
    """None when this account may submit for the barangay, otherwise the 403 answer to send back."""
    if is_representative(user, barangay):
        return None
    return Response({'detail': NOT_REPRESENTATIVE, 'code': 'not_representative'}, status=status.HTTP_403_FORBIDDEN)


def _notify(users, title, message, link):
    from apps.compliance import sk_compliance as sk
    return sk.notify(users, title, message, link, within_days=0)


def card(barangay, user):
    """What an SK account sees about who submits for its barangay."""
    rep = barangay.representative
    mine = barangay.representative_requests.filter(user=user).first()
    return {
        'barangay': barangay.barangay_name,
        'representative': {'name': rep.full_name or rep.email, 'is_me': rep.pk == user.pk} if rep else None,
        'my_request': {'status': mine.status, 'status_display': mine.get_status_display(), 'note': mine.decision_note, 'position': mine.position} if mine else None,
        'can_request': bool(is_id_verified(user)) and not is_representative(user, barangay) and not (mine and mine.status == 'pending'),
        'verified': bool(is_id_verified(user)),
    }


class MyRepresentativeView(APIView):
    """GET: who submits for my barangay, and the state of my own request. POST: ask to be the representative."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        barangay = own_barangay(request.user)
        if barangay is None:
            return Response({'detail': 'This is for SK officials whose profile has a barangay with an SK council.'}, status=status.HTTP_403_FORBIDDEN)
        return Response(card(barangay, request.user))

    @transaction.atomic
    def post(self, request):
        user = request.user
        barangay = own_barangay(user)
        if barangay is None:
            return Response({'detail': 'This is for SK officials whose profile has a barangay with an SK council.'}, status=status.HTTP_403_FORBIDDEN)
        if not is_id_verified(user):
            return Response({'detail': 'Verify your identity first. LYDO must know who is asking.'}, status=status.HTTP_403_FORBIDDEN)
        if is_representative(user, barangay):
            return Response({'detail': 'You are already the representative.'}, status=status.HTTP_409_CONFLICT)
        if SKRepresentativeRequest.objects.filter(user=user, barangay=barangay, status='pending').exists():
            return Response({'detail': 'Your request is already waiting for LYDO.'}, status=status.HTTP_409_CONFLICT)
        position = str(request.data.get('position', '') or '').strip()[:60]
        SKRepresentativeRequest.objects.create(barangay=barangay, user=user, position=position)
        from apps.compliance import sk_compliance as sk
        _notify(sk.admin_users(), 'SK representative request',
                f'{user.full_name or user.email} asks to be the SK representative of {barangay.barangay_name}.', '/admin/sk-compliance?tab=representatives')
        return Response(card(barangay, user), status=status.HTTP_201_CREATED)


def request_row(r):
    rep = r.barangay.representative
    return {'id': r.pk, 'barangay': r.barangay.barangay_name, 'barangay_id': r.barangay_id, 'name': r.user.full_name or r.user.email, 'email': r.user.email,
            'position': r.position, 'verified': bool(is_id_verified(r.user)), 'status': r.status, 'status_display': r.get_status_display(),
            'created_at': r.created_at, 'decision_note': r.decision_note,
            'current_representative': (rep.full_name or rep.email) if rep else None}


class RepresentativeRequestsView(APIView):
    """LYDO: the requests, and the current representative of every barangay."""
    permission_classes = [IsAuthenticated, IsAdminRole]

    def get(self, request):
        pending = SKRepresentativeRequest.objects.filter(status='pending').select_related('barangay__representative', 'user')
        recent = SKRepresentativeRequest.objects.exclude(status='pending').select_related('barangay__representative', 'user')[:30]
        barangays = SKBarangay.objects.filter(is_active=True).select_related('representative').order_by('barangay_name')
        return Response({
            'pending': [request_row(r) for r in pending],
            'decided': [request_row(r) for r in recent],
            'barangays': [{'id': b.pk, 'name': b.barangay_name, 'representative': (b.representative.full_name or b.representative.email) if b.representative else None,
                           'representative_id': b.representative_id} for b in barangays],
        })


class DecideRepresentativeView(APIView):
    permission_classes = [IsAuthenticated, IsAdminRole]

    @transaction.atomic
    def post(self, request, pk):
        req = SKRepresentativeRequest.objects.select_for_update().select_related('barangay', 'user').filter(pk=pk).first()
        if req is None:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        if req.status != 'pending':
            return Response({'detail': 'This request was already decided.'}, status=status.HTTP_409_CONFLICT)
        decision = str(request.data.get('decision', '')).lower()
        note = str(request.data.get('note', '') or '').strip()[:500]
        if decision not in ('approve', 'reject'):
            return Response({'detail': 'Choose approve or reject.'}, status=status.HTTP_400_BAD_REQUEST)
        if decision == 'reject' and not note:
            return Response({'detail': 'Give the reason, so the SK knows.'}, status=status.HTTP_400_BAD_REQUEST)
        barangay = req.barangay
        previous = barangay.representative
        if decision == 'approve':
            still_sk = own_barangay(req.user)
            if still_sk is None or still_sk.pk != barangay.pk or not is_id_verified(req.user):
                return Response({'detail': 'This account is no longer a verified SK official of this barangay.'}, status=status.HTTP_409_CONFLICT)
            barangay.representative = req.user
            barangay.save(update_fields=['representative'])
        req.status = 'approved' if decision == 'approve' else 'rejected'
        req.decision_note, req.decided_by, req.decided_at = note, request.user, timezone.now()
        req.save()
        if decision == 'approve':
            SKRepresentativeRequest.objects.filter(barangay=barangay, status='pending').exclude(pk=req.pk).update(
                status='rejected', decision_note='Another SK official was made the representative.', decided_by=request.user, decided_at=timezone.now())
            _notify([req.user], 'You are the SK representative', f'LYDO made you the SK representative of {barangay.barangay_name}. You submit its requirements now.', '/sk-compliance')
            if previous and previous.pk != req.user.pk:
                _notify([previous], 'You are no longer the SK representative', f'LYDO made {req.user.full_name or req.user.email} the SK representative of {barangay.barangay_name}. What you submitted stays with the barangay.', '/sk-compliance')
        else:
            _notify([req.user], 'SK representative request not approved', f'LYDO did not approve your request for {barangay.barangay_name}. {note}', '/sk-compliance')
        return Response(request_row(req))


class RemoveRepresentativeView(APIView):
    """LYDO takes the role away (for example when the person left the council). The barangay then has none until someone is approved."""
    permission_classes = [IsAuthenticated, IsAdminRole]

    @transaction.atomic
    def post(self, request, barangay_id):
        barangay = SKBarangay.objects.select_for_update().filter(pk=barangay_id).first()
        if barangay is None:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        previous = barangay.representative
        barangay.representative = None
        barangay.save(update_fields=['representative'])
        if previous:
            _notify([previous], 'You are no longer the SK representative', f'LYDO removed you as the SK representative of {barangay.barangay_name}.', '/sk-compliance')
        return Response({'barangay': barangay.barangay_name, 'representative': None})
