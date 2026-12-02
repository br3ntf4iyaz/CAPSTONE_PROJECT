from django.db import transaction
from django.utils import timezone
from rest_framework import filters, status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated, IsAuthenticatedOrReadOnly
from rest_framework.response import Response

from apps.accounts.models import AuditLog
from apps.accounts.permissions import IsAdminRole
from apps.accounts.views import get_client_ip

from .models import FAQ, SupportTicket, UserFeedback
from .serializers import FAQSerializer, SupportTicketSerializer, UserFeedbackSerializer

ADMIN_ROLES = ('lgu_admin', 'super_admin')
MAX_BULK_DELETE = 100


def _log_admin_deletion(request, ticket, delete_type):
    """Keeps only what accountability needs: who deleted, which concern, from whom, and how.
    The message and the reply are deliberately not copied. The date and time are the entry's own."""
    AuditLog.objects.create(
        user=request.user,
        action='support_ticket_deleted',
        model_name='SupportTicket',
        object_id=ticket.pk,
        ip_address=get_client_ip(request),
        details={
            'deleted_by': request.user.get_full_name() or request.user.email,
            'ticket_subject': ticket.subject,
            'submitted_by': ticket.name or ticket.email,
            'delete_type': delete_type,
        },
    )


class SupportTicketViewSet(viewsets.ModelViewSet):
    """
    User    – create, list/retrieve and delete their own tickets
    Admin   – list all tickets (filterable by status/priority/assigned_to), update status/assign,
              delete one or several (each deletion is written to the audit log)

    A deletion is a real delete: the ticket leaves both the Support Inbox and the sender's My concerns.
    """

    serializer_class = SupportTicketSerializer
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['subject', 'message', 'name', 'email']
    ordering_fields = ['created_at', 'priority', 'status']
    ordering = ['-created_at']

    def get_queryset(self):
        user = self.request.user
        role = getattr(user, 'role', None)

        if role in ('lgu_admin', 'super_admin'):
            qs = SupportTicket.objects.select_related('user', 'assigned_to').all()

            ticket_status = self.request.query_params.get('status')
            if ticket_status:
                qs = qs.filter(status=ticket_status)

            priority = self.request.query_params.get('priority')
            if priority:
                qs = qs.filter(priority=priority)

            assigned_to = self.request.query_params.get('assigned_to')
            if assigned_to:
                qs = qs.filter(assigned_to_id=assigned_to)

            unassigned = self.request.query_params.get('unassigned')
            if unassigned in ('true', '1'):
                qs = qs.filter(assigned_to__isnull=True)

            return qs

        # Regular user – see own tickets only
        return SupportTicket.objects.filter(user=user).select_related('assigned_to')

    def get_permissions(self):
        if self.action in ('update', 'partial_update', 'bulk_delete'):
            # Admins can update any; users cannot update their tickets (read-only after creation)
            return [IsAuthenticated(), IsAdminRole()]
        return [IsAuthenticated()]

    def perform_create(self, serializer):
        user = self.request.user if self.request.user.is_authenticated else None
        serializer.save(user=user, status='open', admin_response='')

    # Anyone signed in may call destroy: get_queryset() limits a non-admin to their own tickets,
    # so another person's ticket answers 404 and nothing is removed.
    @transaction.atomic
    def perform_destroy(self, instance):
        if getattr(self.request.user, 'role', None) in ADMIN_ROLES:
            _log_admin_deletion(self.request, instance, 'Individual Delete')
        instance.delete()

    @action(detail=False, methods=['get'], url_path='my-summary')
    def my_summary(self, request):
        """Counts over all of the signed-in person's own concerns, not only the first page of the list."""
        mine = SupportTicket.objects.filter(user=request.user)
        return Response({
            'total': mine.count(),
            'open': mine.filter(status__in=('open', 'in_progress')).count(),
            'replied': mine.exclude(admin_response__regex=r'^\s*$').count(),
        })

    @action(detail=False, methods=['post'], url_path='delete-mine')
    def delete_mine(self, request):
        """Deletes every concern of the signed-in person, and only theirs (the request body is ignored)."""
        deleted, _ = SupportTicket.objects.filter(user=request.user).delete()
        return Response({'deleted': deleted})

    @action(detail=False, methods=['post'], url_path='bulk-delete')
    def bulk_delete(self, request):
        """Admin only. Body: {"ids": [1, 2, 3]} — exactly the tickets ticked on the screen."""
        ids = request.data.get('ids') if isinstance(request.data, dict) else None
        if (
            not isinstance(ids, list) or not ids or len(ids) > MAX_BULK_DELETE
            or not all(type(i) is int and 0 < i < 2**63 for i in ids)
        ):
            return Response(
                {'detail': f'Send "ids" as a list of 1 to {MAX_BULK_DELETE} ticket numbers.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        with transaction.atomic():
            tickets = list(SupportTicket.objects.select_for_update().filter(pk__in=ids))
            if not tickets:
                return Response({'detail': 'Those tickets no longer exist.'}, status=status.HTTP_404_NOT_FOUND)
            for ticket in tickets:
                _log_admin_deletion(request, ticket, 'Bulk Delete')
            SupportTicket.objects.filter(pk__in=[t.pk for t in tickets]).delete()
        return Response({'deleted': len(tickets)})

    def partial_update(self, request, *args, **kwargs):
        """
        Admins can update status, priority, and assigned_to.
        Auto-sets resolved_at when status flips to 'resolved'.
        """
        instance = self.get_object()
        new_status = request.data.get('status')
        resolved_at = None
        if new_status == 'resolved' and instance.status != 'resolved':
            resolved_at = timezone.now()

        serializer = self.get_serializer(instance, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)

        save_kwargs = {}
        if resolved_at:
            save_kwargs['resolved_at'] = resolved_at

        serializer.save(**save_kwargs)
        return Response(serializer.data)


class FAQViewSet(viewsets.ModelViewSet):
    """
    list/retrieve – published FAQs for any visitor; admin sees all
    CRUD          – admin only
    """

    serializer_class = FAQSerializer
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['question', 'answer', 'category']
    ordering_fields = ['order', 'created_at']
    ordering = ['order', 'created_at']

    def get_queryset(self):
        user = self.request.user
        role = getattr(user, 'role', None) if user.is_authenticated else None

        if role in ('lgu_admin', 'super_admin'):
            qs = FAQ.objects.all()
        else:
            qs = FAQ.objects.filter(is_published=True)

        category = self.request.query_params.get('category')
        if category:
            qs = qs.filter(category__icontains=category)

        return qs

    def get_permissions(self):
        if self.action in ('create', 'update', 'partial_update', 'destroy'):
            return [IsAuthenticated(), IsAdminRole()]
        return [IsAuthenticatedOrReadOnly()]


class UserFeedbackViewSet(viewsets.ModelViewSet):
    """
    create – authenticated users submit feedback
    list/retrieve – admin only
    update/destroy – admin only
    """

    serializer_class = UserFeedbackSerializer
    filter_backends = [filters.OrderingFilter]
    ordering_fields = ['submitted_at', 'rating']
    ordering = ['-submitted_at']

    def get_queryset(self):
        user = self.request.user
        role = getattr(user, 'role', None)

        if role in ('lgu_admin', 'super_admin'):
            qs = UserFeedback.objects.select_related('user').all()

            # Filter by rating
            rating = self.request.query_params.get('rating')
            if rating:
                qs = qs.filter(rating=rating)

            # Filter by page
            page = self.request.query_params.get('page')
            if page:
                qs = qs.filter(page__icontains=page)

            return qs

        # Non-admins see only their own feedback
        return UserFeedback.objects.filter(user=user)

    def get_permissions(self):
        if self.action == 'create':
            return [IsAuthenticated()]
        if self.action in ('list', 'retrieve', 'update', 'partial_update', 'destroy'):
            return [IsAuthenticated(), IsAdminRole()]
        return [IsAuthenticated()]

    def perform_create(self, serializer):
        user = self.request.user if self.request.user.is_authenticated else None
        serializer.save(user=user)
