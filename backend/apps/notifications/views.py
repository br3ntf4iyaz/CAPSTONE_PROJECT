import logging

from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.db import transaction
from django.db.models import Count, Q
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.pagination import PageNumberPagination
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.accounts.permissions import IsAdminRole
from apps.accounts.words import count_of
from .models import BroadcastNotification, Notification
from .serializers import (
    BroadcastCreateSerializer,
    BroadcastNotificationSerializer,
    NotificationSerializer,
    may_delete_broadcast,
)

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Helper – importable by other apps
# ---------------------------------------------------------------------------

def create_notification(user, title, message, notif_type, link=''):
    """
    Create a Notification for `user`.

    Usage from another app::

        from apps.notifications.views import create_notification
        create_notification(user, 'New Badge!', 'You earned the Leader badge.', 'badge')
    """
    return Notification.objects.create(
        user=user,
        title=title,
        message=message,
        notification_type=notif_type,
        link=link,
    )


# ---------------------------------------------------------------------------
# Target audience → queryset filter
# ---------------------------------------------------------------------------

def _resolve_recipients(target_audience: str):
    """Return a User queryset matching the given audience slug."""
    from django.contrib.auth import get_user_model
    User = get_user_model()

    audience_filters = {
        'all':          Q(),
        'sk':           Q(role='youth', youth_type='sk'),
        'youth_leaders': Q(role='youth', youth_type='youth_org_leader'),
        'general':      Q(role='youth', youth_type='general_youth'),
        'lgu_admin':    Q(role__in=['lgu_admin', 'super_admin']),
    }
    q = audience_filters.get(target_audience)
    if q is None:
        raise ValueError(f"Unknown target_audience: {target_audience!r}")
    return User.objects.filter(q).filter(is_active=True).distinct()


# ---------------------------------------------------------------------------
# Email helpers
# ---------------------------------------------------------------------------

def _build_email_html(title: str, message: str) -> str:
    """Return a simple branded HTML email body."""
    safe_message = message.replace('\n', '<br>')
    return f"""<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0">
    <tr><td align="center" style="padding:32px 16px;">
      <table width="600" cellpadding="0" cellspacing="0"
             style="max-width:600px;background:#ffffff;border-radius:12px;
                    overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,.08);">
        <!-- Header -->
        <tr>
          <td style="background:#1d4ed8;padding:24px 32px;">
            <p style="margin:0;color:#ffffff;font-size:13px;letter-spacing:.05em;
                      text-transform:uppercase;opacity:.8;">
              Local Youth Development Office
            </p>
            <h1 style="margin:8px 0 0;color:#ffffff;font-size:22px;line-height:1.3;">
              {title}
            </h1>
          </td>
        </tr>
        <!-- Body -->
        <tr>
          <td style="padding:32px;color:#334155;font-size:15px;line-height:1.7;">
            <p style="margin:0;">{safe_message}</p>
          </td>
        </tr>
        <!-- Footer -->
        <tr>
          <td style="padding:20px 32px;background:#f8fafc;border-top:1px solid #e2e8f0;">
            <p style="margin:0;color:#94a3b8;font-size:12px;">
              You received this notification because you are registered on the
              <strong>Local Youth Development Office Platform (LYDOP)</strong>.<br>
              If you believe this was sent in error, please contact
              <a href="mailto:lydolucenacity@gmail.com"
                 style="color:#3b82f6;">lydolucenacity@gmail.com</a>.
            </p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>"""


def _send_broadcast_emails(recipients, title: str, message: str, attachment=None) -> int:
    """
    Send one email per recipient.  Opens a single SMTP connection for all.
    Returns the count of successfully sent emails.

    `attachment` is an UploadedFile (or None).  Its content is read once and
    attached to every message; the file pointer is reset afterward so Django
    can still save it to disk.
    """
    from_email = getattr(settings, 'DEFAULT_FROM_EMAIL', settings.EMAIL_HOST_USER)
    html_body = _build_email_html(title, message)
    sent = 0

    # Read attachment bytes once so we don't exhaust the file pointer per recipient
    attachment_data = None
    if attachment:
        try:
            attachment.seek(0)
            attachment_data = {
                'name': attachment.name,
                'content': attachment.read(),
                'mimetype': getattr(attachment, 'content_type', 'application/octet-stream'),
            }
            attachment.seek(0)  # reset so Django can save the file to disk after this call
        except Exception as exc:
            logger.warning("Could not read attachment for email: %s", exc)

    # Build all messages first, then send in one connection
    messages = []
    for user in recipients:
        if not user.email:
            continue
        msg = EmailMultiAlternatives(
            subject=f"[LYDO] {title}",
            body=message,          # plain-text fallback
            from_email=from_email,
            to=[user.email],
        )
        msg.attach_alternative(html_body, "text/html")
        if attachment_data:
            msg.attach(
                attachment_data['name'],
                attachment_data['content'],
                attachment_data['mimetype'],
            )
        messages.append(msg)

    if not messages:
        return 0

    # Use a single SMTP connection
    try:
        from django.core.mail import get_connection
        connection = get_connection()
        connection.open()
        for msg in messages:
            try:
                msg.connection = connection
                msg.send()
                sent += 1
            except Exception as exc:
                logger.warning("Failed to send email to %s: %s", msg.to, exc)
        connection.close()
    except Exception as exc:
        logger.error("SMTP connection failed: %s", exc)

    return sent


# ---------------------------------------------------------------------------
# ViewSet
# ---------------------------------------------------------------------------

class NotificationPagination(PageNumberPagination):
    """20 a page, and the screens may ask for more (?page_size=50), so older messages are not cut off."""
    page_size = 20
    page_size_query_param = 'page_size'
    max_page_size = 200


class NotificationViewSet(viewsets.ModelViewSet):
    """
    User-facing endpoints (authentication required):
      GET  /notifications/             – own inbox, unread first
      GET  /notifications/{id}/        – single notification
      POST /notifications/{id}/mark_read/
      POST /notifications/mark_all_read/
      DELETE /notifications/{id}/      – remove one item from the caller's own inbox
      POST /notifications/delete_all/  – remove the caller's updates; {"include_messages": true} removes messages too

    Admin-only endpoints (IsAdminRole required):
      POST /notifications/             – broadcast to target audience (never to the sender)
      GET  /notifications/admin-history/ – list past broadcasts
      DELETE /notifications/broadcasts/{id}/ – take back a broadcast: it leaves every recipient's inbox
    """

    serializer_class = NotificationSerializer
    pagination_class = NotificationPagination
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    http_method_names = ['get', 'post', 'delete', 'head', 'options']

    def get_permissions(self):
        if self.action in ('create', 'admin_history', 'delete_broadcast'):
            return [IsAuthenticated(), IsAdminRole()]
        return [IsAuthenticated()]

    def list(self, request, *args, **kwargs):
        # an SK official is told what still has to be submitted (checked at most every few minutes, each notice made once)
        from apps.compliance.due_reminders import remind_on_visit
        remind_on_visit(request.user)
        return super().list(request, *args, **kwargs)

    def get_queryset(self):
        qs = (
            Notification.objects.filter(user=self.request.user)
            .select_related('actor')
            .order_by('is_read', '-created_at')
        )
        # optional narrowing, used by the SK Compliance Monitoring page: ?type=sk_compliance&unread=1
        kind = self.request.query_params.get('type')
        if kind:
            qs = qs.filter(notification_type=kind)
        if self.request.query_params.get('unread') in ('1', 'true'):
            qs = qs.filter(is_read=False)
        return qs

    # ── Admin: broadcast ──────────────────────────────────────────────────

    def create(self, request):
        """
        POST /notifications/
        Admin sends a notification (and optionally an email) to a target audience.
        """
        ser = BroadcastCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data

        # the sender never receives their own reminder (decided here, by account id)
        recipients = list(_resolve_recipients(data['target_audience']).exclude(pk=request.user.pk))
        if not recipients:
            return Response({'detail': 'There is nobody else in this audience, so nothing was sent.'}, status=status.HTTP_400_BAD_REQUEST)

        # 1. Send emails first (attachment still in memory; _send_broadcast_emails
        #    resets the file pointer afterward so Django can still save it to disk)
        email_sent_count = 0
        if data['send_email']:
            email_sent_count = _send_broadcast_emails(
                recipients, data['title'], data['message'],
                attachment=data.get('attachment'),
            )

        with transaction.atomic():
            # 2. Record the broadcast (saves attachment to disk)
            broadcast = BroadcastNotification.objects.create(
                title=data['title'],
                message=data['message'],
                target_audience=data['target_audience'],
                via_email=data['send_email'],
                recipient_count=len(recipients),
                email_sent_count=email_sent_count,
                sent_by=request.user,
                attachment=data.get('attachment'),
            )

            # 3. Create inbox Notification for each recipient, linking to the
            #    attachment so users can open the document from their inbox
            attachment_link = ''
            if broadcast.attachment:
                attachment_link = request.build_absolute_uri(broadcast.attachment.url)

            Notification.objects.bulk_create([
                Notification(
                    user=r,
                    title=data['title'],
                    message=data['message'],
                    notification_type='announcement',
                    link=attachment_link,
                    broadcast=broadcast,
                )
                for r in recipients
            ])

        return Response(
            BroadcastNotificationSerializer(broadcast, context={'request': request}).data,
            status=status.HTTP_201_CREATED,
        )

    # ── Admin: history ────────────────────────────────────────────────────

    @action(detail=False, methods=['get'], url_path='admin-history')
    def admin_history(self, request):
        """GET /notifications/admin-history/ — returns past broadcasts."""
        broadcasts = BroadcastNotification.objects.select_related('sent_by').annotate(in_inboxes=Count('deliveries')).order_by('-sent_at', '-id')
        serializer = BroadcastNotificationSerializer(broadcasts, many=True, context={'request': request})
        return Response(serializer.data)

    # ── Admin: take back a broadcast ──────────────────────────────────────

    @action(detail=False, methods=['delete'], url_path=r'broadcasts/(?P<broadcast_id>\d+)')
    def delete_broadcast(self, request, broadcast_id=None):
        """Delete a sent reminder and every inbox copy made from it. Emails already sent cannot be taken back."""
        from apps.accounts.models import AuditLog
        from apps.accounts.views import get_client_ip

        with transaction.atomic():
            broadcast = BroadcastNotification.objects.select_for_update().filter(pk=broadcast_id).first()
            if not broadcast:
                return Response({'detail': 'This reminder was already deleted.'}, status=status.HTTP_404_NOT_FOUND)
            if not may_delete_broadcast(request.user, broadcast):
                return Response({'detail': 'Only the admin who sent this reminder, or a super admin, can delete it.'}, status=status.HTTP_403_FORBIDDEN)
            removed = broadcast.deliveries.count()
            AuditLog.objects.create(
                user=request.user, action='broadcast_deleted', model_name='BroadcastNotification', object_id=broadcast.pk,
                ip_address=get_client_ip(request),
                details={'deleted_by': request.user.full_name or request.user.email, 'title': broadcast.title,
                         'audience': broadcast.target_audience, 'inbox_copies_removed': removed},
            )
            attachment = broadcast.attachment
            broadcast.delete()   # the inbox copies go with it (cascade); nothing else points to it
        if attachment:
            attachment.delete(save=False)
        return Response({'detail': 'Reminder deleted.', 'inbox_copies_removed': removed})

    # ── User: delete one item of their own inbox ──────────────────────────

    def destroy(self, request, *args, **kwargs):
        """
        DELETE /notifications/{id}/ — remove ONE item (an update or a message) from the caller's own inbox.

        get_queryset() only contains the caller's rows, so someone else's notification is a 404
        (it is never confirmed to exist). Only that row goes: the broadcast and the other people's copies stay.
        """
        self.get_object().delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    # ── User: mark read ───────────────────────────────────────────────────

    @action(detail=True, methods=['post'], url_path='mark_read')
    def mark_read(self, request, pk=None):
        notification = self.get_object()
        if not notification.is_read:
            notification.is_read = True
            notification.read_at = timezone.now()
            notification.save(update_fields=['is_read', 'read_at'])
        return Response(self.get_serializer(notification).data)

    @action(detail=False, methods=['get'], url_path='unread_count')
    def unread_count(self, request):
        qs = Notification.objects.filter(user=request.user, is_read=False)
        kind = request.query_params.get('type')
        if kind:
            qs = qs.filter(notification_type=kind)
        return Response({'count': qs.count()})

    @action(detail=False, methods=['post'], url_path='mark_submission_read')
    def mark_submission_read(self, request):
        """POST /notifications/mark_submission_read/ {key}: the signed-in person opened that SK submission, so its notification is read."""
        key = str(request.data.get('key', ''))[:60]
        if not key:
            return Response({'detail': 'key is required.'}, status=status.HTTP_400_BAD_REQUEST)
        n = Notification.objects.filter(user=request.user, submission_key=key, is_read=False).update(is_read=True, read_at=timezone.now())
        return Response({'updated': n})

    @action(detail=False, methods=['post'], url_path='delete_all')
    def delete_all(self, request):
        """POST /notifications/delete_all/ — empty the caller's own updates. Messages are kept unless include_messages is true."""
        mine = Notification.objects.filter(user=request.user)
        if str(request.data.get('include_messages', '')).lower() not in ('true', '1'):
            mine = mine.exclude(notification_type='announcement')
        deleted, _ = mine.delete()
        return Response({'detail': f'{count_of(deleted, "notification")} deleted.', 'deleted': deleted})

    @action(detail=False, methods=['post'], url_path='mark_all_read')
    def mark_all_read(self, request):
        now = timezone.now()
        updated = (
            Notification.objects.filter(user=request.user, is_read=False)
            .update(is_read=True, read_at=now)
        )
        return Response(
            {'detail': f'{count_of(updated, "notification")} marked as read.'},
            status=status.HTTP_200_OK,
        )
