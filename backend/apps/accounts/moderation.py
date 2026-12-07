"""Restrictions and suspensions of accounts: what is in force, what it blocks, and the endpoints for it.

A report never does any of this by itself. Only a LYDO administrator does, with a reason, after looking.
"""
from datetime import timedelta

from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import AccountSanction, AuditLog, User
from .permissions import IsAdminRole

FEATURE_LABELS = dict(AccountSanction.FEATURES)
ADMIN_ROLES = ('lgu_admin', 'super_admin')


def in_force(queryset=None):
    queryset = AccountSanction.objects.all() if queryset is None else queryset
    return queryset.filter(action__in=('restrict', 'suspend'), lifted_at__isnull=True).filter(
        Q(ends_at__isnull=True) | Q(ends_at__gt=timezone.now()))


def active_of(user):
    return list(in_force(AccountSanction.objects.filter(user=user)))


def suspension_of(user):
    return in_force(AccountSanction.objects.filter(user=user, action='suspend')).first()


def restricted_features(sanctions):
    return sorted({f for s in sanctions if s.action == 'restrict' for f in s.features})


def until(sanction):
    if not sanction.ends_at:
        return 'until LYDO restores it'
    local = timezone.localtime(sanction.ends_at)
    return f'until {local:%B} {local.day}, {local.year}, {local.hour % 12 or 12}:{local:%M %p}'


def status_text(user):
    """One line that says where an account stands."""
    if not user.is_active:
        return 'Deactivated'
    sanctions = active_of(user)
    suspension = next((s for s in sanctions if s.action == 'suspend'), None)
    if suspension:
        return f'Suspended {until(suspension)}'
    features = restricted_features(sanctions)
    if features:
        return 'Restricted: ' + ', '.join(FEATURE_LABELS.get(f, f).lower() for f in features)
    return 'Active'


def require_allowed(user, feature):
    """Refuse an activity that is restricted for this account. Everything else of the account keeps working."""
    for sanction in active_of(user):
        if sanction.action == 'suspend' or feature in sanction.features:
            label = FEATURE_LABELS.get(feature, 'This activity')
            raise PermissionDenied({
                'detail': f'{label} is restricted on your account {until(sanction)}. Reason: {sanction.reason}',
                'code': 'account_restricted',
            })


def as_notice(sanction):
    """What the account owner may read. Which administrator decided is not part of it."""
    return {
        'id': sanction.pk, 'action': sanction.action, 'action_label': sanction.get_action_display(),
        'features': [FEATURE_LABELS.get(f, f) for f in sanction.features],
        'reason': sanction.reason, 'created_at': sanction.created_at, 'ends_at': sanction.ends_at,
        'until': until(sanction) if sanction.action != 'restore' else '',
        'review_requested_at': sanction.review_requested_at, 'review_message': sanction.review_message,
        'review_answer': sanction.review_answer,
    }


def notice_of(user):
    sanctions = active_of(user)
    return {'suspended': any(s.action == 'suspend' for s in sanctions), 'active': [as_notice(s) for s in sanctions]}


def as_record(sanction):
    """The whole line of the history, for administrators."""
    name = lambda u: (u.get_full_name() or u.email) if u else ''
    running = sanction.action != 'restore' and sanction.lifted_at is None and (sanction.ends_at is None or sanction.ends_at > timezone.now())
    return {
        **as_notice(sanction), 'feature_keys': sanction.features, 'duration_days': sanction.duration_days,
        'by': name(sanction.created_by), 'previous_status': sanction.previous_status, 'new_status': sanction.new_status,
        'lifted_at': sanction.lifted_at, 'lifted_by': name(sanction.lifted_by), 'feedback_ref': sanction.feedback_ref,
        'in_force': running,
    }


def account_card(user):
    profile = getattr(user, 'profile', None)
    return {
        'id': user.pk, 'name': user.get_full_name() or user.email, 'email': user.email, 'username': user.username or '',
        'role': user.role, 'account_type': (user.youth_type if user.role == 'youth' else 'staff'),
        'barangay': (getattr(profile, 'barangay', '') or ''), 'organization': (getattr(profile, 'organization', '') or ''),
        'position': (getattr(profile, 'sk_position', '') or ''), 'status': status_text(user), 'date_joined': user.date_joined,
    }


def _tell(user, title, message, link='/profile#account'):
    from apps.notifications.views import create_notification
    create_notification(user, title, message, 'system', link)


def _audit(request, name, user, details):
    from .views import get_client_ip
    AuditLog.objects.create(user=request.user, action=name, model_name='User', object_id=user.pk,
                            ip_address=get_client_ip(request), details={'target_email': user.email, **details})


def _target(request, user_id):
    user = get_object_or_404(User, pk=user_id)
    if user.pk == request.user.pk:
        raise PermissionDenied('You cannot restrict or suspend your own account.')
    if user.role != User.Role.YOUTH and request.user.role != User.Role.SUPER_ADMIN:
        raise PermissionDenied('Only a Super Admin can moderate a staff account.')
    return user


class AccountModerationView(APIView):
    """GET / POST /api/auth/admin/moderation/<user id>/ - LYDO only."""
    permission_classes = [IsAuthenticated, IsAdminRole]

    def get(self, request, user_id):
        user = get_object_or_404(User, pk=user_id)
        history = AccountSanction.objects.filter(user=user).select_related('created_by', 'lifted_by')
        return Response({'account': account_card(user), 'history': [as_record(s) for s in history]})

    @transaction.atomic
    def post(self, request, user_id):
        user = _target(request, user_id)
        action = request.data.get('action')
        reason = str(request.data.get('reason') or '').strip()[:1000]
        if action not in ('restrict', 'suspend', 'restore'):
            return Response({'detail': 'Choose restrict, suspend or restore.'}, status=400)
        if len(reason) < 5:
            return Response({'reason': 'Write the reason (at least a few words).'}, status=400)
        features = request.data.get('features') or []
        if action == 'restrict' and (not isinstance(features, list) or not features or any(f not in FEATURE_LABELS for f in features)):
            return Response({'features': 'Choose what to restrict.'}, status=400)
        days = request.data.get('duration_days')
        if days in (None, '') or action == 'restore':
            days = None
        else:
            try:
                days = int(days)
                if not 1 <= days <= 365:
                    raise ValueError
            except (TypeError, ValueError):
                return Response({'duration_days': 'The duration is 1 to 365 days, or empty for "until restored".'}, status=400)

        before = status_text(user)
        running = in_force(AccountSanction.objects.filter(user=user))
        ref = str(request.data.get('feedback') or '')
        if action == 'restore':
            if not running.exists():
                return Response({'detail': 'This account has no restriction or suspension in force.'}, status=400)
            running.update(lifted_at=timezone.now(), lifted_by=request.user)
        else:
            # a new decision of the same kind replaces the running one
            running.filter(action=action).update(lifted_at=timezone.now(), lifted_by=request.user)
        sanction = AccountSanction.objects.create(
            user=user, action=action, features=sorted(set(features)) if action == 'restrict' else [], reason=reason,
            duration_days=days, ends_at=timezone.now() + timedelta(days=days) if days else None,
            created_by=request.user, previous_status=before, feedback_ref=int(ref) if ref.isdigit() else None)
        sanction.new_status = status_text(user)
        sanction.save(update_fields=['new_status'])

        if action == 'restore':
            _tell(user, 'Your account was restored', f'LYDO removed the restriction on your account. Note: {reason}')
        elif action == 'suspend':
            _tell(user, 'Your account was suspended', f'Your account is suspended {until(sanction)}. Reason: {reason} You can ask LYDO to review this decision.')
        else:
            what = ', '.join(FEATURE_LABELS[f].lower() for f in sanction.features)
            _tell(user, 'Your account was restricted', f'Restricted {until(sanction)}: {what}. Reason: {reason} You can ask LYDO to review this decision.')
        _audit(request, f'account_{action}', user, {'reason': reason, 'features': sanction.features, 'duration_days': days,
                                                    'feedback': sanction.feedback_ref, 'from': before, 'to': sanction.new_status})
        return Response(as_record(sanction), status=status.HTTP_201_CREATED)


    @transaction.atomic
    def delete(self, request, user_id):
        """DELETE /api/auth/admin/moderation/<user id>/ {ids: [...]} - removes lines of the history for good (all of them when no ids).
        A restriction or suspension that is still in force is never removed: restore the account first. The deletion is written in the audit log."""
        user = _target(request, user_id)
        ids = request.data.get('ids') if hasattr(request.data, 'get') else None
        lines = AccountSanction.objects.filter(user=user)
        if ids is not None:
            if not isinstance(ids, list) or not all(isinstance(i, int) for i in ids):
                return Response({'detail': 'Choose which lines of the history to delete.'}, status=400)
            lines = lines.filter(pk__in=ids)
        running = in_force(lines)
        removable = lines.exclude(pk__in=running.values_list('pk', flat=True))
        gone = list(removable.values_list('pk', 'action'))
        removable.delete()
        if gone:
            _audit(request, 'account_history_deleted', user, {'deleted': len(gone), 'lines': [f'#{pk} {action}' for pk, action in gone]})
        return Response({'deleted': len(gone), 'kept_in_force': running.count()})


class ModerationOverviewView(APIView):
    """GET /api/auth/admin/moderation/ - what is in force and who asked for a review."""
    permission_classes = [IsAuthenticated, IsAdminRole]

    def get(self, request):
        rows = in_force().select_related('user', 'user__profile', 'created_by', 'lifted_by')
        out = [{**as_record(s), 'account': account_card(s.user)} for s in rows[:200]]
        return Response({'in_force': out, 'reviews_waiting': sum(1 for r in out if r['review_requested_at'] and not r['review_answer'])})


class ReviewAnswerView(APIView):
    """POST /api/auth/admin/moderation/reviews/<sanction id>/ {answer} - LYDO answers a request for review."""
    permission_classes = [IsAuthenticated, IsAdminRole]

    def post(self, request, sanction_id):
        sanction = get_object_or_404(AccountSanction, pk=sanction_id, review_requested_at__isnull=False)
        _target(request, sanction.user_id)
        answer = str(request.data.get('answer') or '').strip()[:1000]
        if len(answer) < 5:
            return Response({'answer': 'Write your answer.'}, status=400)
        if sanction.review_answered_at:
            return Response({'detail': 'This request was already answered.'}, status=400)
        sanction.review_answer, sanction.review_answered_at = answer, timezone.now()
        sanction.save(update_fields=['review_answer', 'review_answered_at'])
        _tell(sanction.user, 'LYDO answered your review request', answer)
        _audit(request, 'account_review_answered', sanction.user, {'sanction': sanction.pk, 'answer': answer})
        return Response(as_record(sanction))


class MyAccountStatusView(APIView):
    """GET: my restrictions and suspension. POST {sanction, message}: ask LYDO to review one (once)."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(notice_of(request.user))

    def post(self, request):
        ref = str(request.data.get('sanction') or '')
        sanction = in_force(AccountSanction.objects.filter(user=request.user, pk=ref if ref.isdigit() else 0)).first()
        if sanction is None:
            return Response({'detail': 'There is no such restriction in force.'}, status=404)
        if sanction.review_requested_at:
            return Response({'detail': 'You already asked for a review of this decision.'}, status=400)
        message = str(request.data.get('message') or '').strip()[:1000]
        if len(message) < 10:
            return Response({'message': 'Explain why LYDO should look again (at least a sentence).'}, status=400)
        sanction.review_message, sanction.review_requested_at = message, timezone.now()
        sanction.save(update_fields=['review_message', 'review_requested_at'])
        for admin in User.objects.filter(role__in=ADMIN_ROLES, is_active=True):
            _tell(admin, 'Account review requested', f'{request.user.get_full_name() or request.user.email} asked LYDO to review a {sanction.get_action_display().lower()}.',
                  '/admin/user-feedback?tab=accounts')
        return Response(as_notice(sanction), status=status.HTTP_201_CREATED)
