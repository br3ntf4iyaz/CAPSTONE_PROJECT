import bleach
from django.db import transaction
from django.utils import timezone
from rest_framework import serializers

from .models import (
    Event,
    EventRegistration,
    Poll,
    PollOption,
    PollResponse,
    Survey,
    SurveyQuestion,
    SurveyResponse,
    Feedback,
    FeaturedPost,
)

BLEACH_ALLOWED_TAGS = ['b', 'i', 'u', 'em', 'strong', 'p', 'br', 'ul', 'ol', 'li', 'a']
BLEACH_ALLOWED_ATTRS = {'a': ['href', 'title', 'rel']}


def sanitize(value):
    if isinstance(value, str):
        return bleach.clean(
            value,
            tags=BLEACH_ALLOWED_TAGS,
            attributes=BLEACH_ALLOWED_ATTRS,
            strip=True,
        )
    return value


# ---------------------------------------------------------------------------
# Event
# ---------------------------------------------------------------------------

def _my_registration(request, event):
    """The signed-in person's registration for this event, or None. All of their registrations are read once per request,
    so a list of events does not ask the database three questions for every event."""
    if not (request and request.user.is_authenticated):
        return None
    mine = getattr(request, '_my_event_registrations', None)
    if mine is None:
        mine = {}
        for reg in EventRegistration.objects.filter(user=request.user).order_by('-pk'):
            mine[reg.event_id] = reg   # ascending pk wins at the end, as .first() did
        request._my_event_registrations = mine
    return mine.get(event.pk)


def _my_registration_status(request, event):
    """'pending', 'approved' or 'declined' for the signed-in person, or None when they have not registered."""
    reg = _my_registration(request, event)
    return reg.status if reg else None


class EventListSerializer(serializers.ModelSerializer):
    registration_count = serializers.IntegerField(read_only=True)
    pending_count = serializers.IntegerField(read_only=True)
    is_registered = serializers.SerializerMethodField()
    is_attended = serializers.SerializerMethodField()
    registration_status = serializers.SerializerMethodField()
    photos = serializers.SerializerMethodField()

    class Meta:
        model = Event
        fields = [
            'id',
            'title',
            'description',
            'event_type',
            'start_datetime',
            'end_datetime',
            'location',
            'meeting_link',
            'thumbnail',
            'photos',
            'capacity',
            'is_published',
            'is_featured',
            'check_in_active',
            'requires_approval',
            'created_at',
            'registration_count',
            'pending_count',
            'is_registered',
            'is_attended',
            'registration_status',
        ]

    def get_registration_status(self, obj):
        return _my_registration_status(self.context.get('request'), obj)

    def get_photos(self, obj):
        """The Additional Photos, in the order set by LYDO. (The cover is `thumbnail`.)"""
        request = self.context.get('request')
        return [
            {'id': p.pk, 'url': request.build_absolute_uri(p.image.url) if request else p.image.url, 'order': p.order}
            for p in sorted(obj.photos.all(), key=lambda p: (p.order, p.pk)) if p.image
        ]

    def get_is_registered(self, obj):
        request = self.context.get('request')
        if request and request.user.is_authenticated:
            reg = _my_registration(request, obj)
            return bool(reg and reg.status == 'approved')
        return False

    def get_is_attended(self, obj):
        request = self.context.get('request')
        if request and request.user.is_authenticated:
            reg = _my_registration(request, obj)
            return reg.attended if reg else False
        return False


class EventDetailSerializer(serializers.ModelSerializer):
    registration_count = serializers.IntegerField(read_only=True)
    pending_count = serializers.IntegerField(read_only=True)
    is_registered = serializers.SerializerMethodField()
    is_attended = serializers.SerializerMethodField()
    registration_status = serializers.SerializerMethodField()
    photos = serializers.SerializerMethodField()

    class Meta:
        model = Event
        fields = [
            'id',
            'title',
            'description',
            'event_type',
            'organizer',
            'location',
            'meeting_link',
            'thumbnail',
            'photos',
            'start_datetime',
            'end_datetime',
            'capacity',
            'is_published',
            'is_featured',
            'is_active',
            'check_in_active',
            'check_in_code',
            'requires_approval',
            'created_at',
            'updated_at',
            'registration_count',
            'pending_count',
            'is_registered',
            'is_attended',
            'registration_status',
        ]
        read_only_fields = ['created_at', 'updated_at', 'organizer', 'check_in_active', 'check_in_code']

    def get_is_registered(self, obj):
        request = self.context.get('request')
        if request and request.user.is_authenticated:
            reg = _my_registration(request, obj)
            return bool(reg and reg.status == 'approved')
        return False

    def get_is_attended(self, obj):
        request = self.context.get('request')
        if request and request.user.is_authenticated:
            reg = _my_registration(request, obj)
            return reg.attended if reg else False
        return False

    def get_registration_status(self, obj):
        return _my_registration_status(self.context.get('request'), obj)

    def get_photos(self, obj):
        """The Additional Photos, in the order set by LYDO. (The cover is `thumbnail`.)"""
        request = self.context.get('request')
        return [
            {'id': p.pk, 'url': request.build_absolute_uri(p.image.url) if request else p.image.url, 'order': p.order}
            for p in sorted(obj.photos.all(), key=lambda p: (p.order, p.pk)) if p.image
        ]

    def validate_title(self, value):
        return sanitize(value)

    def validate_description(self, value):
        return sanitize(value)

    def validate_location(self, value):
        return sanitize(value)

    def validate(self, attrs):
        # saving the words of an event never removes its cover: that is done on purpose, by the cover endpoint of its own
        if not attrs.get('thumbnail'):
            attrs.pop('thumbnail', None)
        start = attrs.get('start_datetime')
        end = attrs.get('end_datetime')
        if start and end and end <= start:
            raise serializers.ValidationError('end_datetime must be after start_datetime.')
        return attrs


# ---------------------------------------------------------------------------
# EventRegistration
# ---------------------------------------------------------------------------

class EventRegistrationSerializer(serializers.ModelSerializer):
    user = serializers.HiddenField(default=serializers.CurrentUserDefault())

    class Meta:
        model = EventRegistration
        fields = ['id', 'event', 'user', 'registered_at', 'attended', 'status']
        read_only_fields = ['registered_at', 'attended', 'status']

    def validate(self, attrs):
        event = attrs.get('event')
        user = attrs.get('user')
        if EventRegistration.objects.filter(event=event, user=user).exists():
            raise serializers.ValidationError('You are already registered for this event.')
        if event.capacity and event.registrations.exclude(status='declined').count() >= event.capacity:
            raise serializers.ValidationError('This event has reached its capacity.')
        return attrs


class AttendanceSerializer(serializers.ModelSerializer):
    """Admin-facing attendance record."""
    user_email = serializers.EmailField(source='user.email', read_only=True)
    user_full_name = serializers.CharField(source='user.get_full_name', read_only=True)

    class Meta:
        model = EventRegistration
        fields = ['id', 'user', 'user_email', 'user_full_name', 'registered_at', 'attended', 'status', 'reg_full_name', 'reg_age', 'reg_barangay', 'reg_gender']


# ---------------------------------------------------------------------------
# Poll
# ---------------------------------------------------------------------------

def check_audience(serializer, attrs):
    """Who a poll or survey is for. The SK representative's are always for their own barangay; LYDO chooses."""
    from apps.sk_requirements.models import SKBarangay
    from .audience import is_admin, represented_barangay
    request = serializer.context.get('request')
    user = request.user if request else None
    if user is not None and not is_admin(user):
        own = represented_barangay(user)
        if own is None:
            raise serializers.ValidationError('Only LYDO or an SK representative can do this.')
        attrs['audience'], attrs['audience_barangay'] = 'barangay', own.barangay_name
        return attrs
    instance = serializer.instance
    audience = attrs.get('audience', getattr(instance, 'audience', 'all'))
    name = (attrs.get('audience_barangay', getattr(instance, 'audience_barangay', '')) or '').strip()
    if audience == 'barangay':
        found = SKBarangay.objects.filter(barangay_name__iexact=name).first()
        if not found:
            raise serializers.ValidationError({'audience_barangay': 'Choose the barangay this is for.'})
        attrs['audience_barangay'] = found.barangay_name
    else:
        attrs['audience_barangay'] = ''
    return attrs


class PollOptionSerializer(serializers.ModelSerializer):
    vote_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = PollOption
        fields = ['id', 'text', 'order', 'vote_count']

    def validate_text(self, value):
        return sanitize(value)


class PollSerializer(serializers.ModelSerializer):
    options = PollOptionSerializer(many=True, read_only=True)
    created_by = serializers.HiddenField(default=serializers.CurrentUserDefault())
    # the texts of the choices, given once when the poll is made
    choices = serializers.ListField(child=serializers.CharField(max_length=200), write_only=True, required=False)
    # editing a closed poll: every choice it should have, as {id, text}; a new choice has no id
    edited_options = serializers.ListField(child=serializers.DictField(), write_only=True, required=False)
    user_vote = serializers.SerializerMethodField()
    total_votes = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = Poll
        fields = [
            'id',
            'event',
            'question',
            'created_by',
            'is_active',
            'created_at',
            'ends_at',
            'audience',
            'audience_barangay',
            'created_by_name',
            'options',
            'choices',
            'edited_options',
            'user_vote',
            'total_votes',
        ]
        read_only_fields = ['created_at']

    def get_user_vote(self, obj):
        request = self.context.get('request')
        if not request or not request.user.is_authenticated:
            return None
        vote = PollResponse.objects.filter(poll=obj, user=request.user).first()
        return vote.option_id if vote else None

    def get_created_by_name(self, obj):
        return (obj.created_by.full_name or obj.created_by.email) if obj.created_by_id else ''

    def get_total_votes(self, obj):
        return sum(opt.vote_count for opt in obj.options.all())

    def validate_question(self, value):
        value = sanitize(value).strip()
        if not value:
            raise serializers.ValidationError('Write the question.')
        return value

    @staticmethod
    def _checked(texts):
        if not 2 <= len(texts) <= 10:
            raise serializers.ValidationError('A poll needs 2 to 10 choices.')
        if len({t.casefold() for t in texts}) != len(texts):
            raise serializers.ValidationError('Two choices are the same.')
        return texts

    def validate_choices(self, value):
        return self._checked([t for t in (sanitize(v).strip() for v in value) if t])

    def validate_edited_options(self, value):
        rows = []
        for item in value:
            text = sanitize(str(item.get('text') or '')).strip()
            pk = item.get('id')
            if pk is not None and (isinstance(pk, bool) or not isinstance(pk, int)):
                raise serializers.ValidationError('A choice has a wrong id.')
            if not text:
                raise serializers.ValidationError('A choice is empty.')
            if len(text) > 200:
                raise serializers.ValidationError('A choice is longer than 200 characters.')
            rows.append((pk, text))
        self._checked([text for _, text in rows])
        return rows

    def validate_ends_at(self, value):
        if value and value <= timezone.now():
            raise serializers.ValidationError('The closing date must be in the future.')
        return value

    def validate(self, attrs):
        attrs = check_audience(self, attrs)
        if self.instance is None:
            if 'choices' not in attrs:
                raise serializers.ValidationError({'choices': 'A poll needs 2 to 10 choices.'})
            attrs.pop('edited_options', None)
            return attrs
        if 'choices' in attrs:
            raise serializers.ValidationError({'choices': 'Send edited_options to change the choices of a poll.'})
        if self.instance.is_active and {'question', 'ends_at', 'edited_options', 'event'} & set(attrs):
            raise serializers.ValidationError({'detail': 'Close the poll before editing it.'})
        if 'edited_options' in attrs:
            current = {o.pk: o for o in PollOption.objects.filter(poll=self.instance)}
            kept = [pk for pk, _ in attrs['edited_options'] if pk is not None]
            if len(set(kept)) != len(kept) or not set(kept) <= set(current):
                raise serializers.ValidationError({'edited_options': 'A choice does not belong to this poll.'})
            for pk, option in current.items():
                if pk not in kept and option.responses.exists():
                    raise serializers.ValidationError({'edited_options': f'"{option.text}" already has votes, so it cannot be removed.'})
        return attrs

    def create(self, validated_data):
        texts = validated_data.pop('choices')
        with transaction.atomic():
            poll = super().create(validated_data)
            PollOption.objects.bulk_create([PollOption(poll=poll, text=t, order=i) for i, t in enumerate(texts)])
        return poll

    def update(self, instance, validated_data):
        rows = validated_data.pop('edited_options', None)
        with transaction.atomic():
            poll = super().update(instance, validated_data)
            if rows is not None:
                PollOption.objects.filter(poll=poll).exclude(pk__in=[pk for pk, _ in rows if pk is not None]).delete()
                for order, (pk, text) in enumerate(rows):
                    if pk is None:
                        PollOption.objects.create(poll=poll, text=text, order=order)
                    else:
                        PollOption.objects.filter(poll=poll, pk=pk).update(text=text, order=order)
        return poll


# ---------------------------------------------------------------------------
# PollResponse
# ---------------------------------------------------------------------------

class PollResponseSerializer(serializers.ModelSerializer):
    user = serializers.HiddenField(default=serializers.CurrentUserDefault())

    class Meta:
        model = PollResponse
        fields = ['id', 'poll', 'option', 'user', 'responded_at']
        read_only_fields = ['responded_at']

    def validate(self, attrs):
        poll = attrs.get('poll')
        option = attrs.get('option')
        user = attrs.get('user')
        if not poll.is_active:
            raise serializers.ValidationError('This poll is no longer active.')
        if poll.ends_at and poll.ends_at < timezone.now():
            raise serializers.ValidationError('This poll has already ended.')
        if option.poll_id != poll.id:
            raise serializers.ValidationError('The selected option does not belong to this poll.')
        if PollResponse.objects.filter(poll=poll, user=user).exists():
            raise serializers.ValidationError('You have already responded to this poll.')
        return attrs


# ---------------------------------------------------------------------------
# Survey
# ---------------------------------------------------------------------------

class SurveyQuestionSerializer(serializers.ModelSerializer):
    class Meta:
        model = SurveyQuestion
        fields = ['id', 'question', 'question_type', 'choices', 'order']

    def validate_question(self, value):
        return sanitize(value)

    def validate(self, attrs):
        qtype = attrs.get('question_type', getattr(self.instance, 'question_type', 'multiple_choice'))
        if qtype == 'multiple_choice':
            raw = attrs.get('choices', getattr(self.instance, 'choices', [])) or []
            choices = [sanitize(str(c)).strip() for c in raw if str(c).strip()]
            if len(choices) < 2:
                raise serializers.ValidationError({'choices': 'A multiple-choice question needs at least 2 answer choices.'})
            attrs['choices'] = choices
        return attrs


class SurveySerializer(serializers.ModelSerializer):
    questions = SurveyQuestionSerializer(many=True, read_only=True)
    created_by = serializers.HiddenField(default=serializers.CurrentUserDefault())
    response_count = serializers.SerializerMethodField()
    has_responded = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = Survey
        fields = [
            'id',
            'title',
            'description',
            'event',
            'created_by',
            'is_active',
            'created_at',
            'ends_at',
            'audience',
            'audience_barangay',
            'created_by_name',
            'questions',
            'response_count',
            'has_responded',
        ]
        read_only_fields = ['created_at']

    def validate_title(self, value):
        return sanitize(value)

    def validate_description(self, value):
        return sanitize(value)

    def get_created_by_name(self, obj):
        return (obj.created_by.full_name or obj.created_by.email) if obj.created_by_id else ''

    def validate_ends_at(self, value):
        if value and value <= timezone.now():
            raise serializers.ValidationError('The closing date must be in the future.')
        return value

    def validate(self, attrs):
        return check_audience(self, attrs)

    def get_response_count(self, obj):
        return obj.responses.count()

    def get_has_responded(self, obj):
        request = self.context.get('request')
        if request and request.user.is_authenticated:
            return obj.responses.filter(user=request.user).exists()
        return False


# ---------------------------------------------------------------------------
# SurveyResponse
# ---------------------------------------------------------------------------

class SurveyResponseSerializer(serializers.ModelSerializer):
    user = serializers.HiddenField(default=serializers.CurrentUserDefault())

    class Meta:
        model = SurveyResponse
        fields = ['id', 'survey', 'user', 'answers', 'submitted_at']
        read_only_fields = ['submitted_at']

    def validate(self, attrs):
        survey = attrs.get('survey')
        user = attrs.get('user')
        if not survey.is_active:
            raise serializers.ValidationError('This survey is no longer active.')
        if survey.ends_at and survey.ends_at < timezone.now():
            raise serializers.ValidationError('This survey has already ended.')
        if SurveyResponse.objects.filter(survey=survey, user=user).exists():
            raise serializers.ValidationError('You have already submitted a response for this survey.')
        return attrs

    def validate_answers(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError(
                'Answers must be a JSON object mapping question IDs to responses.'
            )
        return value


# ---------------------------------------------------------------------------
# Feedback
# ---------------------------------------------------------------------------

class FeedbackSerializer(serializers.ModelSerializer):
    user = serializers.HiddenField(default=serializers.CurrentUserDefault())
    # Who sent it and about what. Only LYDO and the sender can ever read a row (see FeedbackViewSet).
    event_title = serializers.CharField(source='event.title', read_only=True, default='')
    sender_name = serializers.CharField(source='user.full_name', read_only=True)
    sender_type = serializers.CharField(source='user.youth_type', read_only=True)
    sender_barangay = serializers.SerializerMethodField()

    class Meta:
        model = Feedback
        fields = ['id', 'event', 'event_title', 'user', 'sender_name', 'sender_type', 'sender_barangay',
                  'rating', 'comment', 'submitted_at']
        read_only_fields = ['submitted_at']

    def get_sender_barangay(self, obj):
        profile = getattr(obj.user, 'profile', None)
        return profile.barangay if profile else ''

    def validate_comment(self, value):
        return sanitize(value)

    def validate_rating(self, value):
        if not (1 <= value <= 5):
            raise serializers.ValidationError('Rating must be between 1 and 5.')
        return value


# ---------------------------------------------------------------------------
# FeaturedPost
# ---------------------------------------------------------------------------

class FeaturedPostSerializer(serializers.ModelSerializer):
    class Meta:
        model = FeaturedPost
        fields = ['id', 'title', 'content', 'post_type', 'thumbnail', 'source',
                  'date_of_event', 'is_published', 'order', 'created_at']
        read_only_fields = ['created_at']
