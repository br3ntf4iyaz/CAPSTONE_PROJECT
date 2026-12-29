"""
Reports about community posts and comments.

A signed-in person reports something that should not be on the feed; LYDO looks at the queue and either dismisses the
report or removes the post (permanently, with its photos) / hides the comment (kept in the database, only not shown).
Every decision is written in the audit log, and the report stays as a record.
"""
from datetime import timedelta

from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework import permissions, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.accounts.models import AuditLog
from apps.accounts.permissions import IsAdminRole
from apps.notifications.models import Notification

from . import notify
from .models import REPORT_REASONS, CommunityComment, CommunityPost, ContentReport

MAX_REPORTS_PER_HOUR = 10   # nobody can flood the queue


def _client_ip(request):
    from apps.accounts.views import get_client_ip
    return get_client_ip(request)


def _excerpt(text: str, n: int = 160) -> str:
    text = ' '.join((text or '').split())
    return text if len(text) <= n else text[: n - 1] + '…'


# Reports about a person's safety or dignity go to LYDO at once. The others wait in the reports inbox.
URGENT_REASONS = ('privacy_minor', 'harassment')


def alert_lydo(report):
    """One notice to every LYDO administrator, with a link to that report. Never blocks the report."""
    try:
        from django.contrib.auth import get_user_model
        what = 'comment' if report.target_kind == 'comment' else 'post'
        for admin in get_user_model().objects.filter(role__in=('lgu_admin', 'super_admin'), is_active=True):
            Notification.objects.create(
                user=admin, title='Urgent community report',
                message=f'A {what} by {report.target_author} was reported: {report.get_reason_display()}. Please look at it now.',
                notification_type='system', link=f'/admin/community-reports?report={report.pk}')
    except Exception:
        pass


def make_report(request, *, post, comment=None):
    """Creates the report from the body {reason, details}. Returns a DRF Response."""
    reason = request.data.get('reason')
    if reason not in dict(REPORT_REASONS):
        return Response({'detail': 'Choose a reason for the report.'}, status=status.HTTP_400_BAD_REQUEST)
    details = (request.data.get('details') or '').strip()[:300]
    target = comment or post
    author = comment.author if comment else post.author
    if author.id == request.user.id:
        return Response({'detail': 'This is your own. You can delete it yourself.'}, status=status.HTTP_400_BAD_REQUEST)
    recent = ContentReport.objects.filter(reporter=request.user, created_at__gte=timezone.now() - timedelta(hours=1)).count()
    if recent >= MAX_REPORTS_PER_HOUR:
        return Response({'detail': 'You have sent many reports in a short time. Please try again later.'}, status=status.HTTP_429_TOO_MANY_REQUESTS)
    try:
        with transaction.atomic():
            report = ContentReport.objects.create(
                reporter=request.user, post=None if comment else post, comment=comment,
                reason=reason, details=details, target_kind='comment' if comment else 'post',
                target_author=notify.name_of(author),
                target_excerpt=_excerpt(target.content) if target.content else ('(sticker)' if comment and target.sticker else '(photo)' if comment and target.image else '(video)' if comment and target.video else '(shared post)' if not comment and target.is_share else ('(video)' if target.video or target.video_link else '(photo)') if not comment else ''),
            )
    except IntegrityError:
        return Response({'detail': 'You already reported this. LYDO will look at it.'}, status=status.HTTP_409_CONFLICT)
    if reason in URGENT_REASONS:
        alert_lydo(report)
    return Response({'detail': 'Thank you. LYDO will look at your report. The person is not told who reported.'}, status=status.HTTP_201_CREATED)


# ── LYDO side ──────────────────────────────────────────────────────────────────
class ReportSerializer(serializers.ModelSerializer):
    kind = serializers.SerializerMethodField()
    reason_label = serializers.SerializerMethodField()
    reporter_name = serializers.SerializerMethodField()
    post_id = serializers.SerializerMethodField()
    content = serializers.SerializerMethodField()
    images = serializers.SerializerMethodField()
    video_url = serializers.SerializerMethodField()
    video_link = serializers.CharField(source='post.video_link', read_only=True, default='')
    content_gone = serializers.SerializerMethodField()
    same_target_open = serializers.SerializerMethodField()
    resolved_by_name = serializers.SerializerMethodField()

    class Meta:
        model = ContentReport
        fields = ['id', 'kind', 'reason', 'reason_label', 'details', 'status', 'created_at', 'reporter_name', 'target_author',
                  'target_excerpt', 'post_id', 'comment_id', 'content', 'images', 'video_url', 'video_link', 'content_gone', 'same_target_open',
                  'resolved_at', 'resolved_by_name', 'resolution_note']

    def get_kind(self, o):
        return o.target_kind

    def get_reason_label(self, o):
        return o.get_reason_display()

    def get_reporter_name(self, o):
        return notify.name_of(o.reporter) if o.reporter else 'Deleted account'

    def get_post_id(self, o):
        return o.post_id or (o.comment.post_id if o.comment_id else None)

    def get_content(self, o):
        if o.comment_id:
            return o.comment.content or (f'[Sticker: {o.comment.sticker}]' if o.comment.sticker else '')
        return o.post.content if o.post_id else ''

    def get_images(self, o):
        if o.comment_id:
            return [self.context.get('request').build_absolute_uri(o.comment.image.url)] if o.comment.image else []
        if not o.post_id:
            return []
        request = self.context.get('request')
        return [request.build_absolute_uri(i.image.url) for i in o.post.images.all()]

    def get_video_url(self, o):
        if o.comment_id:
            return self.context.get('request').build_absolute_uri(o.comment.video.url) if o.comment.video else None
        if not (o.post_id and o.post.video):
            return None
        return self.context.get('request').build_absolute_uri(o.post.video.url)

    def get_content_gone(self, o):
        return not (o.post_id or o.comment_id)

    def get_same_target_open(self, o):
        qs = ContentReport.objects.filter(status=ContentReport.Status.OPEN)
        if o.comment_id:
            return qs.filter(comment_id=o.comment_id).count()
        if o.post_id:
            return qs.filter(post_id=o.post_id, comment__isnull=True).count()
        return 0

    def get_resolved_by_name(self, o):
        return notify.name_of(o.resolved_by) if o.resolved_by else ''


class ReportAdminViewSet(viewsets.ReadOnlyModelViewSet):
    """GET /api/community/reports/?status=open|dismissed|actioned. LYDO admins only."""
    serializer_class = ReportSerializer
    permission_classes = [IsAdminRole]

    def get_queryset(self):
        qs = ContentReport.objects.select_related('reporter', 'resolved_by', 'post', 'post__author', 'comment', 'comment__author') \
            .prefetch_related('post__images')
        wanted = self.request.query_params.get('status')
        if wanted in dict(ContentReport.Status.choices):
            qs = qs.filter(status=wanted)
        return qs

    @action(detail=False, methods=['get'])
    def counts(self, request):
        return Response({'open': ContentReport.objects.filter(status=ContentReport.Status.OPEN).count()})

    @action(detail=True, methods=['post'])
    def resolve(self, request, pk=None):
        """{action: 'dismiss' | 'remove', note?}. It settles every open report about the same post or comment together."""
        report = self.get_object()
        decision = request.data.get('action')
        if decision not in ('dismiss', 'remove'):
            return Response({'detail': 'Choose dismiss or remove.'}, status=status.HTTP_400_BAD_REQUEST)
        if report.status != ContentReport.Status.OPEN:
            return Response({'detail': 'This report was already settled.'}, status=status.HTTP_400_BAD_REQUEST)
        note = (request.data.get('note') or '').strip()[:300]
        removed = None
        if decision == 'remove':
            if report.comment_id:
                comment = report.comment
                comment.is_hidden = True
                comment.hidden_by = request.user
                comment.hidden_at = timezone.now()
                comment.save(update_fields=['is_hidden', 'hidden_by', 'hidden_at'])
                removed = ('comment', comment.author, comment.post_id)
            elif report.post_id:
                post = report.post
                removed = ('post', post.author, post.pk)
            else:
                return Response({'detail': 'That content is already gone.'}, status=status.HTTP_400_BAD_REQUEST)

        now = timezone.now()
        status_value = ContentReport.Status.ACTIONED if decision == 'remove' else ContentReport.Status.DISMISSED
        siblings = ContentReport.objects.filter(status=ContentReport.Status.OPEN)
        siblings = siblings.filter(comment_id=report.comment_id) if report.comment_id else (
            siblings.filter(post_id=report.post_id, comment__isnull=True) if report.post_id else siblings.filter(pk=report.pk))
        sibling_ids = list(siblings.values_list('pk', flat=True))

        if decision == 'remove' and removed and removed[0] == 'post':
            post_pk = removed[2]
            CommunityPost.objects.filter(pk=post_pk).delete()   # the photos go from the disk too (signal on the images)
            notify.forget_post(post_pk)

        ContentReport.objects.filter(pk__in=sibling_ids).update(
            status=status_value, resolved_by=request.user, resolved_at=now, resolution_note=note)

        AuditLog.objects.create(
            user=request.user, action='community_content_removed' if decision == 'remove' else 'community_report_dismissed',
            model_name='ContentReport', object_id=report.pk, ip_address=_client_ip(request),
            details={'kind': 'comment' if report.comment_id else 'post', 'author': report.target_author, 'reason': report.reason,
                     'reports_settled': len(sibling_ids), 'note': note},
        )
        if removed:   # tell the writer, kindly, and without saying who reported
            kind, author, post_id = removed
            Notification.objects.create(
                user=author, title=f'LYDO removed your {"post" if kind == "post" else "comment"} from the Community.',
                message='It did not follow the community rules (for example: no photos of other people without their permission, no bullying, no spam). '
                        'If you think this is a mistake, contact LYDO through Need Help.',
                notification_type='system', link='/help',
            )
        return Response({'detail': 'Done.', 'settled': len(sibling_ids)})
