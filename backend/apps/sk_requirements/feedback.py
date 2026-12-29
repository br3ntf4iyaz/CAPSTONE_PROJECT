"""User feedback: sending it, reading it, answering it, reporting it.

    POST   /sk-requirements/feedback/                send (verified, active, unrestricted members)
    GET    /sk-requirements/feedback/                LYDO: all, with filters. Others: only what is addressed to them
    GET    /sk-requirements/feedback/mine/           what I sent
    GET    /sk-requirements/feedback/me/             what the form needs: may I send, and as whom
    GET    /sk-requirements/feedback/targets/        the councils and organizations it can be about
    GET    /sk-requirements/feedback/<id>/           one
    PATCH  /sk-requirements/feedback/<id>/           status (LYDO, or the SK it is for); response (LYDO)
    DELETE /sk-requirements/feedback/<id>/           the sender takes it out of their inbox (nothing is erased)
    DELETE /sk-requirements/feedback/<id>/purge/     LYDO erases it for good, with its reports (written in the audit log)
    POST   /sk-requirements/feedback/<id>/report/    LYDO, or somebody it is addressed to
    GET    /sk-requirements/feedback/summary/        counts
    GET    /sk-requirements/feedback/filters/        the barangays and organizations in the records (LYDO)
"""
from datetime import datetime, time, timedelta

from django.db import IntegrityError, transaction
from django.db.models import Count, Exists, OuterRef, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.accounts.models import AccountSanction, AuditLog
from apps.accounts.moderation import in_force, require_allowed
from apps.accounts.permissions import IsAdminRole
from apps.accounts.uploads import IMAGE_EXTS, check_upload
from apps.notifications.models import Notification
from apps.youth_orgs.models import YouthOrganization

from .access import addressed_to, is_admin, organizations_led_by, sender_problem, sk_barangay_of
from .feedback_notices import announce, announce_report, tell_sender
from .feedback_serializers import (
    REPORT_STATES, AdminFeedbackDetailSerializer, AdminFeedbackSerializer, OwnFeedbackSerializer,
    RecipientFeedbackSerializer, ReportSerializer,
)
from .identity import ACCOUNT_TYPES, officials_of, snapshot
from .models import FeedbackReport, SKBarangay, SKFeedback

MAX_PER_DAY = 20
MAX_REPORTS_PER_HOUR = 10


def _number(value):
    value = str(value if value is not None else '')
    return int(value) if value.isdigit() else 0


def _audit(request, name, feedback, details=None):
    from apps.accounts.views import get_client_ip
    AuditLog.objects.create(user=request.user, action=name, model_name='SKFeedback', object_id=feedback.pk,
                            ip_address=get_client_ip(request), details=details or {})


class SKFeedbackViewSet(viewsets.GenericViewSet):
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    # ── what may be read ────────────────────────────────────────────────
    def _base(self):
        return SKFeedback.objects.select_related('barangay', 'organization', 'submitted_by').prefetch_related('reports')

    def _readable(self):
        """Everything this account may open as LYDO or as somebody it is addressed to."""
        if is_admin(self.request.user):
            return self._base()
        condition = addressed_to(self.request.user)
        return self._base().filter(condition) if condition is not None else SKFeedback.objects.none()

    def _own(self):
        return self._base().filter(submitted_by=self.request.user, deleted_by_sender_at__isnull=True)

    def _reader_serializer(self):
        return AdminFeedbackSerializer if is_admin(self.request.user) else RecipientFeedbackSerializer

    def _render(self, obj, serializer, code=200):
        return Response(serializer(obj, context=self.get_serializer_context()).data, status=code)

    def _page(self, queryset, serializer):
        page = self.paginate_queryset(queryset)
        return self.get_paginated_response(serializer(page, many=True, context=self.get_serializer_context()).data)

    def _filtered(self, queryset):
        p = self.request.query_params
        admin = is_admin(self.request.user)
        for param in ('recipient', 'category', 'status'):
            if p.get(param):
                queryset = queryset.filter(**{param: p[param]})
        if admin:
            if p.get('sender_type'):
                queryset = queryset.filter(sender_type=p['sender_type'])
            barangay = (p.get('barangay') or '').strip()
            if barangay:
                queryset = queryset.filter(Q(barangay__barangay_name__iexact=barangay) | Q(sender_barangay__iexact=barangay))
            organization = (p.get('organization') or '').strip()
            if organization:
                queryset = queryset.filter(Q(organization__name__iexact=organization) | Q(sender_organization__iexact=organization))
            for param, lookup, extra in (('date_from', 'created_at__gte', 0), ('date_to', 'created_at__lt', 1)):
                try:
                    day = parse_date(p.get(param) or '')
                except ValueError:
                    day = None
                if day:
                    queryset = queryset.filter(**{lookup: timezone.make_aware(datetime.combine(day + timedelta(days=extra), time.min))})
            state = p.get('report')
            if state:
                reports = FeedbackReport.objects.filter(feedback=OuterRef('pk'))
                if state == 'none':
                    queryset = queryset.filter(~Exists(reports))
                elif state == 'any':
                    queryset = queryset.filter(Exists(reports))
                elif state in REPORT_STATES:
                    queryset = queryset.filter(Exists(reports.filter(status=state)))
        words = (p.get('search') or '').strip()
        if words:
            found = (Q(subject__icontains=words) | Q(message__icontains=words) | Q(barangay__barangay_name__icontains=words)
                     | Q(organization__name__icontains=words) | Q(target_official__icontains=words))
            who = Q()
            for word in words.split():
                who &= Q(sender_name__icontains=word)
            if admin:
                found |= (who | Q(sender_email__icontains=words) | Q(sender_username__icontains=words) | Q(sender_barangay__icontains=words)
                          | Q(sender_organization__icontains=words) | Q(sender_position__icontains=words))
            else:   # a search must never find out who hid their name
                found |= who & Q(is_anonymous=False)
            queryset = queryset.filter(found)
        return queryset.order_by('-created_at', '-pk')

    def list(self, request):
        return self._page(self._filtered(self._readable()), self._reader_serializer())

    def retrieve(self, request, pk=None):
        readable = self._readable().filter(pk=_number(pk)).first()
        if readable:
            return self._render(readable, AdminFeedbackDetailSerializer if is_admin(request.user) else RecipientFeedbackSerializer)
        return self._render(get_object_or_404(self._own(), pk=_number(pk)), OwnFeedbackSerializer)

    @action(detail=False, methods=['get'])
    def mine(self, request):
        queryset = self._own()
        if request.query_params.get('status'):
            queryset = queryset.filter(status=request.query_params['status'])
        return self._page(queryset.order_by('-created_at', '-pk'), OwnFeedbackSerializer)

    @action(detail=False, methods=['get'])
    def me(self, request):
        """What the form needs to know about the signed-in person, read from their own account."""
        problem = sender_problem(request.user)
        data = snapshot(request.user)
        code, words = problem or ('', '')
        if not problem:
            try:
                require_allowed(request.user, 'feedback')
            except PermissionDenied as refusal:
                code, words = 'account_restricted', str(refusal.detail['detail'])
        return Response({
            'can_send': not words, 'problem': words, 'code': code,
            'name': data['sender_name'], 'email': data['sender_email'], 'account_type': ACCOUNT_TYPES.get(data['sender_type'], ''),
            'barangay': data['sender_barangay'], 'position': data['sender_position'], 'organization': data['sender_organization'],
            'reads_inbox': addressed_to(request.user) is not None,
            'inbox_names': ([f'SK {sk_barangay_of(request.user)}'] if sk_barangay_of(request.user) else [])
                           + list(organizations_led_by(request.user).values_list('name', flat=True)),
        })

    @action(detail=False, methods=['get'])
    def targets(self, request):
        councils = [{'id': b.pk, 'name': b.barangay_name,
                     'officials': [{'key': k, 'name': n, 'position': p} for k, n, p in officials_of(b)]}
                    for b in SKBarangay.objects.filter(is_active=True).order_by('barangay_name')]
        organizations = list(YouthOrganization.objects.filter(status='approved', is_active=True).order_by('name').values('id', 'name', 'barangay'))
        return Response({'barangays': councils, 'organizations': organizations})

    @action(detail=False, methods=['get'])
    def summary(self, request):
        if not (is_admin(request.user) or addressed_to(request.user) is not None):
            return Response({'detail': 'Permission denied.'}, status=403)
        queryset = self._filtered(self._readable()) if is_admin(request.user) else self._readable()

        def tally(field):
            return {row[field]: row['n'] for row in queryset.order_by().values(field).annotate(n=Count('pk', distinct=True))}

        by_status = tally('status')
        data = {'total': sum(by_status.values()), 'by_status': by_status, 'by_category': tally('category'), 'by_recipient': tally('recipient')}
        if is_admin(request.user):
            data['reported'] = queryset.filter(Exists(FeedbackReport.objects.filter(feedback=OuterRef('pk')))).count()
            data['reports_waiting'] = FeedbackReport.objects.filter(status__in=FeedbackReport.OPEN).count()
        return Response(data)

    @action(detail=False, methods=['get'])
    def filters(self, request):
        if not is_admin(request.user):
            return Response({'detail': 'Permission denied.'}, status=403)
        barangays = set(SKBarangay.objects.values_list('barangay_name', flat=True))
        barangays.update(SKFeedback.objects.exclude(sender_barangay='').values_list('sender_barangay', flat=True))
        organizations = set(SKFeedback.objects.exclude(sender_organization='').values_list('sender_organization', flat=True))
        organizations.update(SKFeedback.objects.filter(organization__isnull=False).values_list('organization__name', flat=True))
        return Response({'barangays': sorted(barangays), 'organizations': sorted(organizations)})

    # ── writing ─────────────────────────────────────────────────────────
    @transaction.atomic
    def create(self, request):
        problem = sender_problem(request.user)
        if problem:
            raise PermissionDenied({'detail': problem[1], 'code': problem[0]})
        require_allowed(request.user, 'feedback')
        data = request.data

        def bad(text):
            return Response({'detail': text}, status=400)

        recipient = data.get('recipient') or 'sk'
        if recipient not in dict(SKFeedback.RECIPIENT_CHOICES):
            return bad('Choose whom the feedback is for.')
        category = data.get('category') or 'concern'
        if category not in dict(SKFeedback.CATEGORY_CHOICES):
            return bad('Invalid category.')
        subject = str(data.get('subject') or '').strip()
        message = str(data.get('message') or '').strip()
        if not subject:
            return bad('Subject is required.')
        if len(subject) > 200:
            return bad('Subject must not exceed 200 characters.')
        if not message:
            return bad('Message is required.')
        if len(message) > 2000:
            return bad('Message must not exceed 2000 characters.')
        rating = data.get('rating')
        if rating not in (None, ''):
            if str(rating) not in ('1', '2', '3', '4', '5'):
                return bad('Rating must be between 1 and 5.')
            rating = int(rating)
        else:
            rating = None

        sender = snapshot(request.user)   # from the account and the official records; nothing about the sender is taken from the form
        own_barangay = SKBarangay.objects.filter(barangay_name__iexact=sender['sender_barangay']).first() if sender['sender_barangay'] else None
        barangay, organization, official = own_barangay, None, None
        if recipient == 'sk':
            if data.get('barangay'):
                barangay = SKBarangay.objects.filter(pk=_number(data['barangay']), is_active=True).first()
                if not barangay:
                    return bad('Choose a barangay from the list.')
            if not barangay:
                return bad('Choose the barangay whose SK this is for.')
            if data.get('official'):
                official = next((o for o in officials_of(barangay) if o[0] == str(data['official'])), None)
                if not official:
                    return bad(f'That official is not in the records of SK {barangay.barangay_name}.')
        elif recipient == 'org_leader' and data.get('organization'):
            organization = YouthOrganization.objects.filter(pk=_number(data['organization']), status='approved', is_active=True).first()
            if not organization:
                return bad('That organization is not in the directory.')

        recent = SKFeedback.objects.filter(submitted_by=request.user, created_at__gte=timezone.now() - timedelta(days=1))
        if recent.filter(recipient=recipient, subject=subject, message=message, created_at__gte=timezone.now() - timedelta(minutes=10)).exists():
            return bad('You already sent this feedback.')
        if recent.count() >= MAX_PER_DAY:
            return Response({'detail': 'You have sent many messages today. Please try again tomorrow.'}, status=429)

        image = request.FILES.get('image')
        if image:
            try:
                check_upload(image, IMAGE_EXTS, 5 * 1024 * 1024, field=None)
            except serializers.ValidationError as refusal:
                return bad(str(refusal.detail[0]))
        feedback = SKFeedback.objects.create(
            recipient=recipient, barangay=barangay, organization=organization,
            target_official=official[1] if official else '', target_official_position=official[2] if official else '',
            submitted_by=request.user, category=category, subject=subject, message=message, rating=rating, image=image,
            is_anonymous=str(data.get('is_anonymous', 'false')).lower() in ('true', '1'), **sender)
        announce(feedback)
        return self._render(feedback, OwnFeedbackSerializer, status.HTTP_201_CREATED)

    @transaction.atomic
    def partial_update(self, request, pk=None):
        feedback = get_object_or_404(self._readable(), pk=_number(pk))
        # LYDO manages every feedback. For the SK, only the representative of the barangay it is addressed to answers it; the other SK officials read.
        from . import representative
        mine_to_mark = feedback.recipient == 'sk' and feedback.barangay and representative.is_representative(request.user, feedback.barangay)
        if not (is_admin(request.user) or mine_to_mark):
            raise PermissionDenied('Only LYDO, or the SK representative of the barangay it is addressed to, can answer this feedback.')
        new_status = request.data.get('status')
        answer = request.data.get('response')
        if new_status is None and answer is None:
            return Response({'detail': 'Nothing to change.'}, status=400)
        if new_status is not None and new_status not in dict(SKFeedback.FEEDBACK_STATUS_CHOICES):
            return Response({'detail': 'Invalid status.'}, status=400)
        before, changed, answered = feedback.status, [], False
        if new_status and new_status != feedback.status:
            feedback.status = new_status
            changed.append('status')
        if answer is not None:
            answer = str(answer).strip()[:2000]
            if answer != feedback.response:
                feedback.response, feedback.responded_by, feedback.responded_at = answer, request.user, timezone.now()
                changed += ['response', 'responded_by', 'responded_at']
                answered = bool(answer)
        if changed:
            feedback.save(update_fields=changed)
            _audit(request, 'feedback_updated', feedback, {'from': before, 'to': feedback.status, 'response_changed': 'response' in changed})
        # one notice for what changed now; saving the same thing again tells nobody anything
        if feedback.submitted_by_id != request.user.pk:
            who = 'LYDO' if is_admin(request.user) else 'Your SK'
            if answered:
                tell_sender(feedback, f'{who} responded to your feedback', f'“{feedback.subject}”: {answer[:200]}')
            elif 'status' in changed and feedback.status in ('acknowledged', 'resolved'):
                tell_sender(feedback, f'Your feedback was {feedback.status}', f'“{feedback.subject}” is now marked {feedback.get_status_display().lower()}.')
        return self._render(feedback, self._reader_serializer())

    @transaction.atomic
    def destroy(self, request, pk=None):
        """Only the sender, and only out of their own inbox: LYDO's record, the reports and the audit log stay."""
        feedback = get_object_or_404(self._own(), pk=_number(pk))
        feedback.deleted_by_sender_at = timezone.now()
        feedback.save(update_fields=['deleted_by_sender_at'])
        _audit(request, 'feedback_deleted_by_sender', feedback, {'subject': feedback.subject})
        return Response(status=204)

    @action(detail=True, methods=['delete'])
    @transaction.atomic
    def purge(self, request, pk=None):
        """LYDO only, for good: the feedback, its picture, its reports, and the lines of the sender's account history that came
        from it (a restriction or suspension still in force is kept: restore the account first). Who erased what stays in the audit log."""
        if not is_admin(request.user):
            raise PermissionDenied('Only LYDO can delete feedback for good.')
        feedback = get_object_or_404(SKFeedback, pk=_number(pk))
        _audit(request, 'feedback_deleted_permanently', feedback, {
            'subject': feedback.subject, 'sender': feedback.sender_name, 'recipient': feedback.recipient,
            'reports': feedback.reports.count(), 'deleted_by': request.user.get_full_name() or request.user.email,
        })
        # notices that point to this very message would only open an empty place
        Notification.objects.filter(link__in=[f'/admin/user-feedback?feedback={feedback.pk}',
                                              f'/sk-feedback?tab=mine&feedback={feedback.pk}']).delete()
        if feedback.image:
            storage, name = feedback.image.storage, feedback.image.name
            transaction.on_commit(lambda: storage.delete(name))
        if feedback.submitted_by_id:
            lines =AccountSanction.objects.filter(user_id=feedback.submitted_by_id, feedback_ref=feedback.pk)
            lines.exclude(pk__in=in_force(lines).values_list('pk', flat=True)).delete()
        feedback.delete()
        return Response(status=204)

    @action(detail=True, methods=['post'])
    def report(self, request, pk=None):
        feedback = get_object_or_404(self._readable(), pk=_number(pk))
        if feedback.submitted_by_id == request.user.pk:
            return Response({'detail': 'This is your own feedback. You can delete it from your inbox.'}, status=400)
        reason = request.data.get('reason')
        description = str(request.data.get('description') or '').strip()[:1000]
        if reason not in dict(FeedbackReport.REASONS):
            return Response({'detail': 'Choose a reason for the report.'}, status=400)
        if len(description) < 10:
            return Response({'detail': 'Explain what is wrong (at least a sentence).'}, status=400)
        mine = FeedbackReport.objects.filter(reporter=request.user)
        if mine.filter(created_at__gte=timezone.now() - timedelta(hours=1)).count() >= MAX_REPORTS_PER_HOUR:
            return Response({'detail': 'You have sent many reports in a short time. Please try again later.'}, status=429)
        earlier = mine.filter(feedback=feedback)
        if earlier.filter(status__in=FeedbackReport.OPEN).exists():
            return Response({'detail': 'You already reported this. LYDO is looking at it.'}, status=409)
        if earlier.filter(reason=reason, description__iexact=description).exists():
            return Response({'detail': 'You already sent this report. Report it again only when there is something new to tell.'}, status=409)
        try:
            with transaction.atomic():
                report = FeedbackReport.objects.create(
                    feedback=feedback, reporter=request.user, reporter_name=request.user.get_full_name() or request.user.email,
                    reporter_email=request.user.email, reason=reason, description=description)
        except IntegrityError:
            return Response({'detail': 'You already reported this. LYDO is looking at it.'}, status=409)
        announce_report(report)
        _audit(request, 'feedback_reported', feedback, {'report': report.pk, 'reason': reason})
        return Response({'detail': 'Thank you. LYDO will review your report. The sender is not told who reported.'}, status=201)


class FeedbackReportViewSet(viewsets.GenericViewSet):
    """LYDO: the reports, and moving each through review."""
    permission_classes = [IsAuthenticated, IsAdminRole]

    def get_queryset(self):
        queryset = FeedbackReport.objects.select_related('feedback', 'handled_by')
        state = self.request.query_params.get('status')
        if state == 'open':
            queryset = queryset.filter(status__in=FeedbackReport.OPEN)
        elif state:
            queryset = queryset.filter(status=state)
        return queryset.order_by('-created_at', '-pk')

    def list(self, request):
        page = self.paginate_queryset(self.get_queryset())
        return self.get_paginated_response(ReportSerializer(page, many=True).data)

    @transaction.atomic
    def partial_update(self, request, pk=None):
        report = get_object_or_404(FeedbackReport.objects.select_related('feedback', 'handled_by'), pk=_number(pk))
        new_status = request.data.get('status', report.status)
        if new_status not in REPORT_STATES:
            return Response({'detail': 'Invalid status.'}, status=400)
        note = str(request.data.get('admin_note', report.admin_note) or '').strip()[:1000]
        before = report.status
        report.status, report.admin_note, report.handled_by, report.handled_at = new_status, note, request.user, timezone.now()
        try:
            with transaction.atomic():
                report.save(update_fields=['status', 'admin_note', 'handled_by', 'handled_at'])
        except IntegrityError:
            return Response({'detail': 'This person already has another open report on this feedback.'}, status=409)
        _audit(request, 'feedback_report_updated', report.feedback, {'report': report.pk, 'from': before, 'to': new_status, 'note': note})
        # the reported person is told of a decision against them (never who reported); a dismissed report concerns nobody
        if new_status == 'action_taken' and before != 'action_taken' and report.feedback.submitted_by_id != request.user.pk:
            tell_sender(report.feedback, 'LYDO took action on your feedback',
                        f'LYDO reviewed “{report.feedback.subject}” after a report ({report.get_reason_display().lower()}) and took action.')
        return Response(ReportSerializer(report).data)
