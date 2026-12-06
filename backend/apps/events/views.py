import hmac
import secrets
import string

from django.db import transaction
from django.db.models import Avg, Count, Prefetch, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import viewsets, status, filters
from rest_framework.decorators import action
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from apps.accounts.gallery import GalleryMixin
from apps.accounts.permissions import IsAdminRole
from apps.accounts.words import count_of
from apps.notifications.views import create_notification

from .throttles import CheckinThrottle
from .models import (
    Event,
    EventPhoto,
    EventRegistration,
    FeaturedPost,
    Poll,
    PollOption,
    PollResponse,
    Survey,
    SurveyResponse,
    Feedback,
)
from .serializers import (
    AttendanceSerializer,
    EventDetailSerializer,
    EventListSerializer,
    EventRegistrationSerializer,
    FeaturedPostSerializer,
    FeedbackSerializer,
    PollResponseSerializer,
    PollSerializer,
    SurveyResponseSerializer,
    SurveySerializer,
)


# ---------------------------------------------------------------------------
# EventViewSet
# ---------------------------------------------------------------------------

class EventPagination(PageNumberPagination):
    """20 events a page, but a page can ask for more (page_size=200), so the old events never hide the new ones."""
    page_size = 20
    page_size_query_param = 'page_size'
    max_page_size = 200


def _registration_details(data):
    """Who is registering: full name, age, barangay and gender. Returns (fields, None) or (None, (field, message))."""
    from apps.youth_orgs.serializers import sanitize
    name = sanitize(str(data.get('full_name', '') or '').strip())[:200]
    barangay = sanitize(str(data.get('barangay', '') or '').strip())[:100]
    gender = str(data.get('gender', '') or '').strip()
    if len(name.split()) < 2:
        return None, ('full_name', 'Write your full name (first and last name).')
    try:
        age = int(data.get('age'))
    except (TypeError, ValueError):
        return None, ('age', 'Write your age as a number.')
    if not 10 <= age <= 100:
        return None, ('age', 'Write your real age.')
    if not barangay:
        return None, ('barangay', 'Choose the barangay where you live.')
    if gender not in ('Male', 'Female', 'Prefer not to say'):
        return None, ('gender', 'Choose your gender.')
    return {'reg_full_name': name, 'reg_age': age, 'reg_barangay': barangay, 'reg_gender': gender}, None


class EventViewSet(GalleryMixin, viewsets.ModelViewSet):
    """
    list/retrieve: authenticated users see published+active events.
    create/update/destroy: admin only.
    register / unregister: authenticated users.
    attendance: admin only.
    """

    gallery_photo_model = EventPhoto
    gallery_owner_field = 'event'
    gallery_noun = 'event'

    pagination_class = EventPagination
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['title', 'description', 'location']
    ordering_fields = ['start_datetime', 'created_at', 'title']
    ordering = ['start_datetime']

    def get_queryset(self):
        qs = Event.objects.select_related('organizer').prefetch_related('photos').annotate(
            registration_count=Count('registrations', filter=~Q(registrations__status='declined'), distinct=True),
            pending_count=Count('registrations', filter=Q(registrations__status='pending'), distinct=True),
        )
        if not (self.request.user.is_authenticated and IsAdminRole().has_permission(self.request, self)):
            qs = qs.filter(is_published=True, is_active=True)
        # Optional filters
        is_featured = self.request.query_params.get('is_featured')
        if is_featured in ('true', '1'):
            qs = qs.filter(is_featured=True)
        # ?upcoming=1: only the events that have not ended yet (an ongoing event is still upcoming)
        if self.request.query_params.get('upcoming') in ('true', '1'):
            qs = qs.filter(end_datetime__gte=timezone.now())
        return qs

    def get_serializer_class(self):
        if self.action in ('list',):
            return EventListSerializer
        return EventDetailSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [AllowAny()]
        if self.action in ('register', 'unregister', 'checkin'):
            return [IsAuthenticated()]
        return [IsAuthenticated(), IsAdminRole()]

    def perform_create(self, serializer):
        serializer.save(organizer=self.request.user)

    # ------------------------------------------------------------------
    # Custom actions
    # ------------------------------------------------------------------

    @action(detail=True, methods=['post'], url_path='register', permission_classes=[IsAuthenticated])
    def register(self, request, pk=None):
        # Only verified users may register for events
        try:
            verified = request.user.id_verification.status == "approved"
        except Exception:
            verified = False
        if not verified:
            return Response(
                {"detail": "Identity verification required to register for events. Please verify your ID first."},
                status=status.HTTP_403_FORBIDDEN,
            )

        event = self.get_object()
        if event.end_datetime and event.end_datetime < timezone.now():
            return Response({'detail': 'This event has already ended.'}, status=status.HTTP_400_BAD_REQUEST)
        details, problem = _registration_details(request.data)
        if problem:
            return Response({problem[0]: [problem[1]], 'detail': problem[1]}, status=status.HTTP_400_BAD_REQUEST)
        with transaction.atomic():
            locked_event = Event.objects.select_for_update().get(pk=event.pk)
            existing = EventRegistration.objects.filter(event=locked_event, user=request.user).first()
            if existing:
                if existing.status == 'pending':
                    return Response({'detail': 'Your registration is waiting for LYDO to approve it.'}, status=status.HTTP_400_BAD_REQUEST)
                if existing.status != 'declined':
                    return Response({'detail': 'You are already registered for this event.'}, status=status.HTTP_400_BAD_REQUEST)
            # a pending request holds a seat too, so the event cannot be overbooked
            if locked_event.capacity and locked_event.registrations.exclude(status='declined').count() >= locked_event.capacity:
                return Response({'detail': f'Sorry, this event is already full ({locked_event.capacity}/{count_of(locked_event.capacity, "slot")} taken). '
                                           'Please check other events, or try again later in case someone cancels.', 'code': 'event_full'},
                                status=status.HTTP_400_BAD_REQUEST)
            new_status = 'pending' if locked_event.requires_approval else 'approved'
            if existing:      # LYDO did not approve the first try: the person may try again while there are slots, with updated details
                for k, v in details.items():
                    setattr(existing, k, v)
                existing.status, existing.reviewed_at = new_status, None
                existing.save()
                registration = existing
            else:
                registration = EventRegistration.objects.create(event=locked_event, user=request.user, status=new_status, **details)
        self._tell_about_registration(request.user, locked_event, registered=True, pending=registration.status == 'pending')
        serializer = EventRegistrationSerializer(registration, context={'request': request})
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    def _tell_about_registration(self, user, event, registered, pending=False):
        """The person is told what happened, and LYDO is told who registered (or cancelled), with a link to that event's list. Never blocks the registration.
        A person is only told "you are registered" when the registration is really confirmed: while a request is still waiting for approval
        (or is cancelled before it was approved) the person gets no notice, because the page already shows it. LYDO is told about a new request."""
        who = user.full_name or user.email
        count = event.registrations.exclude(status='declined').count()
        seats = f'{count}/{event.capacity}' if event.capacity else str(count)
        when = timezone.localtime(event.start_datetime).strftime('%b %d, %Y %I:%M %p') if event.start_datetime else ''
        try:
            if pending:
                pass
            elif registered:
                create_notification(user, 'Event registration confirmed', f'You are registered for "{event.title}"' + (f' on {when}.' if when else '.'), 'system', link='/events')
            else:
                create_notification(user, 'Event registration cancelled', f'You are no longer registered for "{event.title}".', 'system', link='/events')
        except Exception:
            pass
        try:
            from django.contrib.auth import get_user_model
            if pending and not registered:
                return  # a request that was never approved is simply withdrawn: nobody needs a notice
            if registered and pending:
                title = 'Event registration to approve'
                text = f'{who} asked to join "{event.title}" ({seats} requested). It needs your approval.'
            elif registered:
                title = 'New event registration'
                text = f'{who} registered for "{event.title}" ({seats} registered).'
            else:
                title = 'Event registration cancelled'
                text = f'{who} cancelled their registration for "{event.title}" ({seats} registered).'
            for admin in get_user_model().objects.filter(role__in=['lgu_admin', 'super_admin'], is_active=True):
                create_notification(admin, title, text, 'system', link=f'/admin/calendar?event={event.pk}')
        except Exception:
            pass

    @action(detail=True, methods=['post'], url_path='unregister', permission_classes=[IsAuthenticated])
    def unregister(self, request, pk=None):
        event = self.get_object()
        registration = EventRegistration.objects.filter(event=event, user=request.user).first()
        if not registration:
            return Response(
                {'detail': 'You are not registered for this event.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        was_pending = registration.status == 'pending'
        registration.delete()
        self._tell_about_registration(request.user, event, registered=False, pending=was_pending)
        if was_pending:
            return Response({'detail': 'Your registration request was cancelled.'}, status=status.HTTP_200_OK)
        return Response({'detail': 'Unregistered successfully.'}, status=status.HTTP_200_OK)

    @action(
        detail=True,
        methods=['get'],
        url_path='attendance',
        permission_classes=[IsAuthenticated, IsAdminRole],
    )
    def attendance(self, request, pk=None):
        event = self.get_object()
        registrations = event.registrations.select_related('user').all()
        serializer = AttendanceSerializer(registrations, many=True)
        return Response(serializer.data)

    @action(
        detail=True,
        methods=['patch'],
        url_path=r'attendance/(?P<reg_pk>\d+)',
        permission_classes=[IsAuthenticated, IsAdminRole],
    )
    def attendance_update(self, request, pk=None, reg_pk=None):
        event = self.get_object()
        registration = get_object_or_404(EventRegistration, pk=reg_pk, event=event)
        attended = request.data.get('attended')
        if attended is not None:
            registration.attended = bool(attended)
            registration.save(update_fields=['attended'])
            from apps.compliance.auto import record_participation, remove_participation
            if registration.attended:
                record_participation(registration.user, 'event_attendance', event.pk, f'Attended "{event.title}"')
            else:
                remove_participation(registration.user, 'event_attendance', event.pk)
        return Response(AttendanceSerializer(registration).data)

    @action(
        detail=True,
        methods=['post'],
        url_path=r'registrations/(?P<reg_pk>\d+)/review',
        permission_classes=[IsAuthenticated, IsAdminRole],
    )
    def review_registration(self, request, pk=None, reg_pk=None):
        # LYDO approves or declines a registration that was waiting for approval
        event = self.get_object()
        registration = get_object_or_404(EventRegistration.objects.select_related('user'), pk=reg_pk, event=event)
        decision = str(request.data.get('decision', '')).lower()
        if decision not in ('approve', 'decline'):
            return Response({'detail': "decision must be 'approve' or 'decline'."}, status=status.HTTP_400_BAD_REQUEST)
        if registration.status != 'pending':
            return Response({'detail': 'This registration was already reviewed.'}, status=status.HTTP_400_BAD_REQUEST)
        registration.status = 'approved' if decision == 'approve' else 'declined'
        registration.reviewed_at = timezone.now()
        registration.save(update_fields=['status', 'reviewed_at'])
        try:
            if decision == 'approve':
                when = timezone.localtime(event.start_datetime).strftime('%b %d, %Y %I:%M %p') if event.start_datetime else ''
                create_notification(registration.user, 'Event registration approved', f'LYDO approved your registration for "{event.title}"' + (f' on {when}.' if when else '.'), 'system', link='/events')
            else:
                create_notification(registration.user, 'Event registration declined', f'LYDO could not approve your registration for "{event.title}".', 'system', link='/events')
        except Exception:
            pass
        return Response(AttendanceSerializer(registration).data)

    @action(
        detail=True,
        methods=['post'],
        url_path='start-checkin',
        permission_classes=[IsAuthenticated, IsAdminRole],
    )
    def start_checkin(self, request, pk=None):
        event = self.get_object()
        code = ''.join(secrets.choice(string.digits) for _ in range(6))
        event.check_in_code = code
        event.check_in_active = True
        event.save(update_fields=['check_in_code', 'check_in_active'])
        return Response({'check_in_code': code, 'check_in_active': True})

    @action(
        detail=True,
        methods=['post'],
        url_path='end-checkin',
        permission_classes=[IsAuthenticated, IsAdminRole],
    )
    def end_checkin(self, request, pk=None):
        event = self.get_object()
        event.check_in_active = False
        event.check_in_code = ''
        event.save(update_fields=['check_in_active', 'check_in_code'])
        return Response({'check_in_active': False})

    @action(
        detail=True,
        methods=['post'],
        url_path='checkin',
        permission_classes=[IsAuthenticated],
        throttle_classes=[CheckinThrottle],
    )
    def checkin(self, request, pk=None):
        event = self.get_object()
        if not event.check_in_active:
            return Response(
                {'detail': 'Check-in is not currently open for this event.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        code = str(request.data.get('code', '')).strip()
        if not code or not hmac.compare_digest(code.encode(), (event.check_in_code or '').encode()):
            return Response(
                {'detail': 'Incorrect check-in code. Please try again.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        registration = EventRegistration.objects.filter(event=event, user=request.user).first()
        if not registration:
            return Response(
                {'detail': 'You are not registered for this event.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if registration.status != 'approved':
            return Response(
                {'detail': 'Your registration is not approved yet, so you cannot check in.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if registration.attended:
            return Response({'detail': 'You have already checked in.', 'attended': True})
        registration.attended = True
        registration.save(update_fields=['attended'])
        from apps.compliance.auto import record_participation
        record_participation(request.user, 'event_attendance', event.pk, f'Attended "{event.title}"')
        return Response({'detail': 'Checked in successfully!', 'attended': True})


def delete_and_record(request, thing, action, link, details):
    """Delete a survey or poll for good: written in the audit log, and the notices that pointed to it go with it."""
    from apps.accounts.models import AuditLog
    from apps.accounts.views import get_client_ip
    from apps.notifications.models import Notification

    with transaction.atomic():
        AuditLog.objects.create(
            user=request.user, action=action, model_name=type(thing).__name__, object_id=thing.pk,
            ip_address=get_client_ip(request),
            details={'deleted_by': request.user.full_name or request.user.email, **details},
        )
        Notification.objects.filter(link=link).delete()   # a notice about it would only open an empty place
        thing.delete()


# ---------------------------------------------------------------------------
# PollViewSet
# ---------------------------------------------------------------------------

class PollViewSet(viewsets.ModelViewSet):
    """
    list/retrieve: authenticated users.
    create/update/destroy: admin only.
    vote: authenticated users.
    """

    serializer_class = PollSerializer

    @staticmethod
    def _with_counts():
        return Poll.objects.select_related('created_by').prefetch_related(
            Prefetch('options', queryset=PollOption.objects.annotate(vote_count=Count('responses', distinct=True)))
        )

    def get_queryset(self):
        qs = self._with_counts()
        event_pk = self.kwargs.get('event_pk')
        if event_pk:
            qs = qs.filter(event_id=event_pk)
        if not (self.request.user.is_authenticated and IsAdminRole().has_permission(self.request, self)):
            qs = qs.filter(is_active=True)
        return qs

    def get_permissions(self):
        if self.action in ('list', 'retrieve', 'vote'):
            return [IsAuthenticated()]
        return [IsAuthenticated(), IsAdminRole()]

    def perform_create(self, serializer):
        poll = serializer.save(created_by=self.request.user)
        serializer.instance = self._with_counts().get(pk=poll.pk)   # the answer carries the counts per choice

    def perform_update(self, serializer):
        poll = serializer.save()
        serializer.instance = self._with_counts().get(pk=poll.pk)

    def perform_destroy(self, poll):
        delete_and_record(self.request, poll, 'poll_deleted', f'/admin/polls?poll={poll.pk}',
                          {'question': poll.question, 'votes_removed': poll.responses.count()})

    @action(detail=True, methods=['post'], url_path='vote', permission_classes=[IsAuthenticated])
    def vote(self, request, pk=None, **kwargs):
        poll = self.get_object()
        data = {**request.data, 'poll': poll.id}
        serializer = PollResponseSerializer(data=data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        serializer.save()
        notify_admins_of_poll_vote(poll)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


# ---------------------------------------------------------------------------
# SurveyViewSet
# ---------------------------------------------------------------------------

def notify_admins_of_survey_response(survey):
    n = SurveyResponse.objects.filter(survey=survey).count()
    notify_admins_once(
        'New survey response', f'/admin/surveys?survey={survey.pk}',
        f'\u201c{survey.title}\u201d was answered. It now has {n} response{"" if n == 1 else "s"}.',
    )


def notify_admins_of_poll_vote(poll):
    n = PollResponse.objects.filter(poll=poll).count()
    notify_admins_once(
        'New poll vote', f'/admin/polls?poll={poll.pk}',
        f'\u201c{poll.question}\u201d received a vote. It now has {n} vote{"" if n == 1 else "s"}.',
    )


def notify_admins_once(title, link, message):
    """One unread notice per survey or poll for every active LYDO admin.

    More answers update it, so a busy one does not fill the bell. No name is given,
    because LYDO reads these results only as totals.
    """
    from django.contrib.auth import get_user_model
    from apps.notifications.models import Notification

    for admin in get_user_model().objects.filter(role__in=['lgu_admin', 'super_admin'], is_active=True):
        waiting = Notification.objects.filter(user=admin, title=title, link=link, is_read=False)
        if not waiting.update(message=message, created_at=timezone.now()):
            create_notification(admin, title, message, 'system', link)

class SurveyViewSet(viewsets.ModelViewSet):
    """
    list/retrieve: authenticated users see active surveys.
    create/update/destroy: admin only. Deleting removes the questions and answers too, and is written in the audit log.
    submit_response: authenticated users.
    """

    serializer_class = SurveySerializer

    def perform_destroy(self, survey):
        delete_and_record(self.request, survey, 'survey_deleted', f'/admin/surveys?survey={survey.pk}',
                          {'title': survey.title, 'responses_removed': survey.responses.count()})

    def get_queryset(self):
        qs = Survey.objects.select_related('created_by').prefetch_related('questions', 'responses')
        event_pk = self.kwargs.get('event_pk')
        if event_pk:
            qs = qs.filter(event_id=event_pk)
        if not (self.request.user.is_authenticated and IsAdminRole().has_permission(self.request, self)):
            qs = qs.filter(is_active=True)
        return qs

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [AllowAny()]
        if self.action == 'submit_response':
            return [IsAuthenticated()]
        return [IsAuthenticated(), IsAdminRole()]  # results (analytics) are for staff only

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)

    @action(
        detail=True,
        methods=['post'],
        url_path='submit',
        permission_classes=[IsAuthenticated],
    )
    def submit_response(self, request, pk=None, **kwargs):
        survey = self.get_object()
        data = {**request.data, 'survey': survey.id}
        serializer = SurveyResponseSerializer(data=data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        serializer.save()
        notify_admins_of_survey_response(survey)
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    @action(
        detail=True,
        methods=['post'],
        url_path='add-question',
        permission_classes=[IsAuthenticated, IsAdminRole],
    )
    def add_question(self, request, pk=None, **kwargs):
        """Admin adds a question with choices to a survey."""
        from .models import SurveyQuestion as SQ
        survey = self.get_object()
        q_text = request.data.get('question', '').strip()
        q_type = request.data.get('type', 'multiple_choice')
        choices = request.data.get('choices', [])
        if not q_text:
            return Response({'detail': 'Question text required.'}, status=status.HTTP_400_BAD_REQUEST)
        order = survey.questions.count()
        from .serializers import SurveyQuestionSerializer
        # validated: a multiple-choice question needs at least 2 choices, otherwise nobody could answer it
        ser = SurveyQuestionSerializer(data={
            'question': q_text, 'question_type': q_type,
            'choices': choices if isinstance(choices, list) else [], 'order': order,
        })
        ser.is_valid(raise_exception=True)
        q = ser.save(survey=survey)
        return Response(SurveyQuestionSerializer(q).data, status=status.HTTP_201_CREATED)

    @action(
        detail=True,
        methods=['get'],
        url_path='analytics',
        permission_classes=[IsAuthenticated, IsAdminRole],
    )
    def analytics(self, request, pk=None, **kwargs):
        """Returns aggregated response analytics per question."""
        from collections import Counter
        survey = self.get_object()
        responses = list(survey.responses.values_list('answers', flat=True))
        total_responses = len(responses)

        results = []
        for q in survey.questions.all():
            qid = str(q.id)
            raw_answers = [r.get(qid) for r in responses if r.get(qid) is not None]
            count = len(raw_answers)

            if q.question_type == 'multiple_choice' and q.choices:
                tally = Counter(str(a) for a in raw_answers)
                breakdown = [
                    {'choice': c, 'count': tally.get(c, 0),
                     'pct': round(tally.get(c, 0) / count * 100) if count else 0}
                    for c in q.choices
                ]
            elif q.question_type in ('rating', 'scale', 'number'):
                nums = [float(a) for a in raw_answers if a not in (None, '')]
                avg = round(sum(nums) / len(nums), 1) if nums else None
                tally = Counter(str(int(float(a))) for a in nums)
                if q.question_type == 'rating':
                    # Fixed 1-5 scale
                    breakdown = [
                        {'choice': str(i), 'count': tally.get(str(i), 0),
                         'pct': round(tally.get(str(i), 0) / count * 100) if count else 0}
                        for i in range(1, 6)
                    ]
                elif q.question_type == 'scale':
                    # Fixed 1-10 scale
                    breakdown = [
                        {'choice': str(i), 'count': tally.get(str(i), 0),
                         'pct': round(tally.get(str(i), 0) / count * 100) if count else 0}
                        for i in range(1, 11)
                    ]
                else:
                    # 'number' type: show distribution of actual values only
                    breakdown = [
                        {'choice': k, 'count': v,
                         'pct': round(v / count * 100) if count else 0}
                        for k, v in sorted(tally.items(), key=lambda x: float(x[0]))
                    ]
                results.append({
                    'question_id': q.id,
                    'question': q.question,
                    'question_type': q.question_type,
                    'response_count': count,
                    'average': avg,
                    'breakdown': breakdown,
                })
                continue
            elif q.question_type == 'yes_no':
                tally = Counter(str(a).lower() for a in raw_answers)
                breakdown = [
                    {'choice': 'Yes', 'count': tally.get('yes', 0),
                     'pct': round(tally.get('yes', 0) / count * 100) if count else 0},
                    {'choice': 'No', 'count': tally.get('no', 0),
                     'pct': round(tally.get('no', 0) / count * 100) if count else 0},
                ]
            else:  # text
                breakdown = [{'choice': str(a), 'count': 1, 'pct': 0} for a in raw_answers[:20]]

            results.append({
                'question_id': q.id,
                'question': q.question,
                'question_type': q.question_type,
                'response_count': count,
                'breakdown': breakdown,
            })

        return Response({
            'survey_id': survey.id,
            'title': survey.title,
            'total_responses': total_responses,
            'questions': results,
        })


# ---------------------------------------------------------------------------
# FeedbackViewSet
# ---------------------------------------------------------------------------

class FeedbackViewSet(viewsets.ModelViewSet):
    """
    create: authenticated users; every active LYDO admin is notified.
    list/retrieve: owners see own; admins see all, and can filter by ?rating=1..5 and ?event=<id>|general.
    destroy: the sender their own, an admin any (deleted for good, written in the audit log).
    summary/update: admin only.
    """

    serializer_class = FeedbackSerializer

    def get_queryset(self):
        user = self.request.user
        qs = Feedback.objects.select_related('user', 'user__profile', 'event').order_by('-submitted_at', '-id')
        if not IsAdminRole().has_permission(self.request, self):
            return qs.filter(user=user)
        if self.action == 'list':
            rating = self.request.query_params.get('rating', '')
            if rating in ('1', '2', '3', '4', '5'):
                qs = qs.filter(rating=int(rating))
            event = self.request.query_params.get('event', '')
            if event == 'general':
                qs = qs.filter(event__isnull=True)
            elif event.isdigit():
                qs = qs.filter(event_id=int(event))
        return qs

    def get_permissions(self):
        if self.action == 'create':
            return [IsAuthenticated()]
        if self.action in ('update', 'partial_update', 'summary'):
            return [IsAuthenticated(), IsAdminRole()]
        return [IsAuthenticated()]   # destroy: get_queryset already limits a member to their own

    def perform_destroy(self, instance):
        delete_and_record(self.request, instance, 'event_feedback_deleted', f'/admin/feedback?feedback={instance.pk}', {
            'sender': instance.user.full_name or instance.user.email, 'own': instance.user_id == self.request.user.pk,
            'rating': instance.rating, 'about': instance.event.title if instance.event else 'general',
        })

    def perform_create(self, serializer):
        notify_admins_of_feedback(serializer.save(user=self.request.user))

    @action(detail=False, methods=['get'])
    def summary(self, request):
        """GET /events/feedback/summary/ - totals for the LYDO feedback page."""
        everything = Feedback.objects.all()
        totals = everything.aggregate(total=Count('id'), average=Avg('rating'))
        by_rating = dict(everything.values_list('rating').annotate(n=Count('id')).order_by())
        events = everything.filter(event__isnull=False).values('event_id', 'event__title').annotate(n=Count('id')).order_by('event__title')
        return Response({
            'total': totals['total'],
            'average': round(totals['average'], 1) if totals['average'] else None,
            'by_rating': {str(r): by_rating.get(r, 0) for r in range(1, 6)},
            'events': [{'id': e['event_id'], 'title': e['event__title'], 'count': e['n']} for e in events],
            'general': everything.filter(event__isnull=True).count(),
        })


def notify_admins_of_feedback(feedback):
    """Tell every active LYDO admin that somebody sent feedback. The link opens that very message."""
    from django.contrib.auth import get_user_model

    about = feedback.event.title if feedback.event else 'the LYDO (general feedback)'
    comment = ' '.join(feedback.comment.split())
    if len(comment) > 140:
        comment = comment[:139].rstrip() + '\u2026'
    message = f'{feedback.user.full_name or "A member"} rated {about} {feedback.rating}/5.'
    if comment:
        message += f' \u201c{comment}\u201d'
    for admin in get_user_model().objects.filter(role__in=['lgu_admin', 'super_admin'], is_active=True):
        create_notification(admin, 'New youth feedback', message, 'system', f'/admin/feedback?feedback={feedback.pk}')


# ---------------------------------------------------------------------------
# FeaturedPostViewSet
# ---------------------------------------------------------------------------

class FeaturedPostViewSet(viewsets.ModelViewSet):
    serializer_class = FeaturedPostSerializer

    def get_queryset(self):
        qs = FeaturedPost.objects.all()
        if not (self.request.user.is_authenticated and IsAdminRole().has_permission(self.request, self)):
            qs = qs.filter(is_published=True)
        return qs

    def get_permissions(self):
        if self.action in ('list', 'retrieve', 'home'):
            from rest_framework.permissions import AllowAny
            return [AllowAny()]
        return [IsAuthenticated(), IsAdminRole()]

    @action(detail=False, methods=['get'])
    def home(self, request):
        """GET /events/featured-posts/home/ - what the homepage highlights, for visitors and every account type."""
        from apps.community.featured import homepage_items

        return Response(homepage_items(request))

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)
