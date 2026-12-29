import bleach
from rest_framework import serializers
from apps.accounts.uploads import IMAGE_EXTS, DOC_EXTS, check_upload
from apps.accounts.video import check_video

from .models import FeaturedSlide, ProgramSubmission, SubmissionAttachment, SubmissionReviewLog, YouthProgram

BLEACH_ALLOWED_TAGS = ['b', 'i', 'u', 'em', 'strong', 'p', 'br', 'ul', 'ol', 'li', 'a']
BLEACH_ALLOWED_ATTRS = {'a': ['href', 'title', 'rel']}

MAX_FILE_SIZE = 10 * 1024 * 1024  # 10 MB


def sanitize(value):
    if isinstance(value, str):
        return bleach.clean(
            value,
            tags=BLEACH_ALLOWED_TAGS,
            attributes=BLEACH_ALLOWED_ATTRS,
            strip=True,
        )
    return value


def validate_pdf(file):
    """Validate that an uploaded file is a PDF and does not exceed 10 MB."""
    if file:
        if not file.name.lower().endswith('.pdf'):
            raise serializers.ValidationError('Only PDF files are accepted.')
        check_upload(file, {'.pdf'}, MAX_FILE_SIZE, field=None)
    return file


# ---------------------------------------------------------------------------
# YouthProgram — List
# ---------------------------------------------------------------------------

class _Video(serializers.Serializer):
    """The optional video of a program or slide."""
    video_url = serializers.SerializerMethodField()

    def get_video_url(self, obj):
        if not obj.video:
            return None
        request = self.context.get('request')
        return request.build_absolute_uri(obj.video.url) if request else obj.video.url

    def validate_video(self, value):
        if value:
            check_video(value, replacing=getattr(self.instance, 'video', None), field=None)
        return value


# ---------------------------------------------------------------------------
# FeaturedSlide
# ---------------------------------------------------------------------------

class FeaturedSlideSerializer(_Video, serializers.ModelSerializer):
    tag_label = serializers.ReadOnlyField()
    tag_color = serializers.ReadOnlyField()
    image_url = serializers.SerializerMethodField()

    class Meta:
        model = FeaturedSlide
        fields = [
            'id', 'title', 'description', 'body', 'organizer',
            'tag_type', 'tag_label', 'tag_color',
            'image', 'image_url', 'video', 'video_url',
            'order', 'is_active',
            'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'tag_label', 'tag_color', 'image_url', 'created_at', 'updated_at']

    def get_image_url(self, obj):
        if not obj.image:
            return None
        request = self.context.get('request')
        if request:
            return request.build_absolute_uri(obj.image.url)
        return obj.image.url


class _FromProposal(serializers.Serializer):
    source_display = serializers.CharField(source='get_source_display', read_only=True)
    proposal_id = serializers.SerializerMethodField()

    def get_proposal_id(self, obj):
        user = getattr(self.context.get('request'), 'user', None)
        if not (user and user.is_authenticated and getattr(user, 'role', '') in ('lgu_admin', 'super_admin')):
            return None
        proposal = getattr(obj, 'proposal', None)
        return proposal.pk if proposal else None


class _Categories(serializers.Serializer):
    """Both categories of a program, ready to show."""
    categories = serializers.SerializerMethodField()

    def get_categories(self, obj):
        return [{'key': key, 'label': label} for key, label in zip(obj.category_keys, obj.category_labels)]


class ProgramListSerializer(_Video, _Categories, _FromProposal, serializers.ModelSerializer):
    category_display = serializers.CharField(source='get_category_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    submitter_type_display = serializers.CharField(source='get_submitter_type_display', read_only=True)
    total_participants = serializers.IntegerField(read_only=True)
    organization_name = serializers.CharField(source='organization.name', read_only=True, default=None)
    thumbnail_url = serializers.SerializerMethodField()

    class Meta:
        model = YouthProgram
        fields = [
            'id',
            'title',
            'description',
            'category',
            'category_display',
            'second_category',
            'categories',
            'status',
            'status_display',
            'submitter_type',
            'submitter_type_display',
            'source',
            'source_display',
            'proposal_id',
            'organization',
            'organization_name',
            'barangay',
            'start_date',
            'end_date',
            'location',
            'is_featured',
            'is_published',
            'total_participants',
            'thumbnail_url',
            'video_url',
            'contact_person',
            'contact_email',
            'contact_phone',
            'created_at',
        ]

    def get_thumbnail_url(self, obj):
        request = self.context.get('request')
        if obj.thumbnail and request:
            return request.build_absolute_uri(obj.thumbnail.url)
        return None


# ---------------------------------------------------------------------------
# YouthProgram — Detail
# ---------------------------------------------------------------------------

class ProgramDetailSerializer(_Video, _Categories, _FromProposal, serializers.ModelSerializer):
    category_display = serializers.CharField(source='get_category_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    submitter_type_display = serializers.CharField(source='get_submitter_type_display', read_only=True)
    total_participants = serializers.IntegerField(read_only=True)
    organization_name = serializers.CharField(source='organization.name', read_only=True, default=None)
    submitted_by_email = serializers.EmailField(
        source='submitted_by.email', read_only=True, default=None
    )
    thumbnail_url = serializers.SerializerMethodField()
    photos = serializers.SerializerMethodField()

    class Meta:
        model = YouthProgram
        fields = [
            'id',
            'title',
            'category',
            'category_display',
            'second_category',
            'categories',
            'status',
            'status_display',
            'submitter_type',
            'submitter_type_display',
            'source',
            'source_display',
            'proposal_id',
            'organization',
            'organization_name',
            'barangay',
            'description',
            'objectives',
            'target_beneficiaries',
            'male_participants',
            'female_participants',
            'total_participants',
            'start_date',
            'end_date',
            'location',
            'submitted_by',
            'submitted_by_email',
            'is_featured',
            'is_published',
            'thumbnail',
            'thumbnail_url',
            'photos',
            'video',
            'video_url',
            'contact_person',
            'contact_email',
            'contact_phone',
            'created_at',
            'updated_at',
        ]
        # the photos have their own endpoints, so saving the words of a program can never change them
        read_only_fields = ['submitted_by', 'source', 'created_at', 'updated_at']

    def get_photos(self, obj):
        """The Additional Photos, in the order the administrator set. (The cover is `thumbnail_url`.)"""
        request = self.context.get('request')
        return [
            {'id': p.pk, 'url': request.build_absolute_uri(p.image.url) if request else p.image.url, 'order': p.order}
            for p in sorted(obj.photos.all(), key=lambda p: (p.order, p.pk)) if p.image
        ]

    def to_representation(self, obj):
        """Anyone may read a published program, but who submitted it (and their email) is for LYDO only."""
        data = super().to_representation(obj)
        user = getattr(self.context.get('request'), 'user', None)
        if not (user and user.is_authenticated and getattr(user, 'role', '') in ('lgu_admin', 'super_admin')):
            data.pop('submitted_by', None)
            data.pop('submitted_by_email', None)
        return data

    def get_thumbnail_url(self, obj):
        request = self.context.get('request')
        if obj.thumbnail and request:
            return request.build_absolute_uri(obj.thumbnail.url)
        return None

    def validate_thumbnail(self, value):
        if value:
            check_upload(value, IMAGE_EXTS, 5 * 1024 * 1024, field=None)
        return value

    def validate_description(self, value):
        return sanitize(value)

    def validate_objectives(self, value):
        return sanitize(value)

    def validate_target_beneficiaries(self, value):
        return sanitize(value)

    def validate(self, attrs):
        # saving the words of a program never removes its cover: that is done on purpose, by the cover endpoint of its own
        if not attrs.get('thumbnail'):
            attrs.pop('thumbnail', None)
        first = attrs.get('category', getattr(self.instance, 'category', ''))
        second = attrs.get('second_category', getattr(self.instance, 'second_category', ''))
        if second and second == first:
            raise serializers.ValidationError({'second_category': 'Choose two different categories.'})
        start = attrs.get('start_date')
        end = attrs.get('end_date')
        if start and end and end < start:
            raise serializers.ValidationError('end_date must be on or after start_date.')
        return attrs


# ---------------------------------------------------------------------------
# SubmissionAttachment
# ---------------------------------------------------------------------------

class SubmissionAttachmentSerializer(serializers.ModelSerializer):
    submission = serializers.PrimaryKeyRelatedField(
        queryset=ProgramSubmission.objects.all(), write_only=True, required=False
    )
    uploaded_by = serializers.HiddenField(default=serializers.CurrentUserDefault())
    file = serializers.FileField(write_only=True, required=False)
    file_url = serializers.SerializerMethodField()
    is_private = serializers.SerializerMethodField()
    kind_display = serializers.CharField(source='get_kind_display', read_only=True)

    class Meta:
        model = SubmissionAttachment
        fields = ['id', 'submission', 'kind', 'kind_display', 'file', 'file_url', 'is_private', 'label', 'uploaded_by', 'uploaded_at']
        read_only_fields = ['uploaded_at']

    def get_is_private(self, obj):
        return bool(obj.private_file)

    def get_file_url(self, obj):
        request = self.context.get('request')
        if not request:
            return None
        if obj.private_file:
            return request.build_absolute_uri(f'/api/programs/submissions/{obj.submission_id}/attachments/{obj.pk}/download/')
        return request.build_absolute_uri(obj.file.url) if obj.file else None


# ---------------------------------------------------------------------------
# SubmissionReviewLog
# ---------------------------------------------------------------------------

class SubmissionReviewLogSerializer(serializers.ModelSerializer):
    action_display = serializers.CharField(source='get_action_display', read_only=True)
    actor_name = serializers.SerializerMethodField()

    class Meta:
        model = SubmissionReviewLog
        fields = ['id', 'action', 'action_display', 'notes', 'actor_name', 'created_at']
        read_only_fields = ['id', 'action', 'action_display', 'notes', 'actor_name', 'created_at']

    def get_actor_name(self, obj):
        if obj.actor:
            return obj.actor.get_full_name() or obj.actor.email
        return None


class _Statuses(serializers.Serializer):
    """One wording for each state. For a report (not a proposal) 'approved' means LYDO acknowledged it."""
    status_display = serializers.SerializerMethodField()
    implementation_display = serializers.CharField(source='get_implementation_status_display', read_only=True)
    organization_name = serializers.CharField(source='organization.name', read_only=True, default=None)
    submitted_by_name = serializers.SerializerMethodField()
    submitted_by_email = serializers.SerializerMethodField()
    can_delete = serializers.SerializerMethodField()

    def get_can_delete(self, obj):
        from . import ppa
        return ppa.may_delete(getattr(self.context.get('request'), 'user', None), obj)

    def get_status_display(self, obj):
        if obj.submission_type != 'proposal':
            if obj.status == 'approved':
                return 'Acknowledged'
            if obj.status == 'completed':
                return 'Completed'
        return obj.get_status_display()

    def get_submitted_by_email(self, obj):
        return obj.submitted_by.email if obj.submitted_by_id else None

    def get_submitted_by_name(self, obj):
        if obj.submitted_by_id:
            return obj.submitted_by.get_full_name() or obj.submitted_by.email
        return None


# ---------------------------------------------------------------------------
# ProgramSubmission — List (compact)
# ---------------------------------------------------------------------------

class SubmissionListSerializer(_Statuses, serializers.ModelSerializer):
    category_display = serializers.CharField(source='get_category_display', read_only=True)
    thumbnail_url = serializers.SerializerMethodField()

    class Meta:
        model = ProgramSubmission
        fields = [
            'id',
            'title',
            'category',
            'category_display',
            'submitter_type',
            'status',
            'status_display',
            'submitted_at',
            'updated_at',
            'thumbnail_url',
            'expected_participants',
            'submission_type',
            'submitted_by',
            'submitted_by_name',
            'submitted_by_email',
            'organization',
            'organization_name',
            'barangay',
            'start_date',
            'end_date',
            'estimated_budget',
            'responsible',
            'approved_at',
            'completed_at',
            'implementation_status',
            'implementation_display',
            'progress_percent',
            'actual_participants',
            'actual_disbursement',
            'registry_program',
            'can_delete',
            'policy_type',
            'policy_date_passed',
        ]

    def get_thumbnail_url(self, obj):
        request = self.context.get('request')
        if obj.thumbnail and request:
            return request.build_absolute_uri(obj.thumbnail.url)
        return None


# ---------------------------------------------------------------------------
# ProgramSubmission — Detail (full)
# ---------------------------------------------------------------------------

class SubmissionDetailSerializer(_Statuses, serializers.ModelSerializer):
    category_display = serializers.CharField(source='get_category_display', read_only=True)
    program_published = serializers.BooleanField(source='registry_program.is_published', read_only=True, default=None)
    can_work_on = serializers.SerializerMethodField()
    thumbnail_url = serializers.SerializerMethodField()
    file_url = serializers.SerializerMethodField()
    completion_report_url = serializers.SerializerMethodField()
    review_logs = SubmissionReviewLogSerializer(many=True, read_only=True)
    attachments = SubmissionAttachmentSerializer(many=True, read_only=True)
    reviewed_by_email = serializers.SerializerMethodField()

    def get_can_work_on(self, obj):
        from . import ppa
        user = getattr(self.context.get('request'), 'user', None)
        return bool(user and user.is_authenticated and not ppa.is_admin(user) and ppa.may_work_on(user, obj))

    class Meta:
        model = ProgramSubmission
        fields = [
            'id',
            'program',
            'submitter_type',
            'submitted_by',
            'submitted_by_email',
            'submitted_by_name',
            'organization',
            'title',
            'category',
            'category_display',
            'submission_type',
            'policy_type',
            'policy_date_passed',
            'abyip_reference_code',
            'expected_result',
            'performance_indicator',
            'period_of_implementation',
            'actual_disbursement',
            'description',
            'objectives',
            'target_beneficiaries',
            'start_date',
            'end_date',
            'location',
            'barangay',
            'expected_participants',
            'male_participants',
            'female_participants',
            'lgbtq_participants',
            'prefer_not_say_participants',
            'estimated_budget',
            'thumbnail',
            'thumbnail_url',
            'file',
            'file_url',
            'submitted_at',
            'updated_at',
            'status',
            'status_display',
            'admin_notes',
            'approval_conditions',
            'revision_notes',
            'actual_participants',
            'outcomes_narrative',
            'completion_report_file',
            'completion_report_url',
            'reviewed_by',
            'reviewed_by_email',
            'reviewed_at',
            'approved_at',
            'completed_at',
            'review_logs',
            'attachments',
            'organization_name',
            'responsible',
            'registry_program',
            'program_published',
            'implementation_status',
            'implementation_display',
            'progress_percent',
            'progress_notes',
            'progress_updated_at',
            'received_at',
            'actual_start_date',
            'actual_end_date',
            'actual_activities',
            'actual_beneficiaries',
            'submitter_note',
            'report_note',
            'completion_submitted_at',
            'completion_notes',
            'can_work_on',
            'can_delete',
        ]
        read_only_fields = ['submitted_at', 'updated_at', 'status', 'reviewed_by', 'reviewed_at', 'approved_at', 'completed_at', 'approval_conditions']

    def get_thumbnail_url(self, obj):
        request = self.context.get('request')
        if obj.thumbnail and request:
            return request.build_absolute_uri(obj.thumbnail.url)
        return None

    def get_file_url(self, obj):
        request = self.context.get('request')
        if obj.file and request:
            return request.build_absolute_uri(obj.file.url)
        return None

    def get_completion_report_url(self, obj):
        request = self.context.get('request')
        if obj.completion_report_file and request:
            return request.build_absolute_uri(obj.completion_report_file.url)
        return None

    def get_reviewed_by_email(self, obj):
        return obj.reviewed_by.email if obj.reviewed_by_id else None


# ---------------------------------------------------------------------------
# ProgramSubmission — Create/Update (submitter)
# ---------------------------------------------------------------------------

class SubmissionCreateSerializer(serializers.ModelSerializer):
    submitted_by = serializers.HiddenField(default=serializers.CurrentUserDefault())

    class Meta:
        model = ProgramSubmission
        fields = [
            'id',
            'title',
            'category',
            'submission_type',
            'policy_type',
            'policy_date_passed',
            'abyip_reference_code',
            'expected_result',
            'performance_indicator',
            'period_of_implementation',
            'actual_disbursement',
            'submitter_type',
            'description',
            'objectives',
            'target_beneficiaries',
            'start_date',
            'end_date',
            'location',
            'barangay',
            'expected_participants',
            'male_participants',
            'female_participants',
            'lgbtq_participants',
            'prefer_not_say_participants',
            'estimated_budget',
            'thumbnail',
            'file',
            'submitted_by',
            'status',
            'organization',
            'responsible',
            # what actually happened, for a report of an activity done without an approved proposal
            'actual_start_date',
            'actual_end_date',
            'actual_activities',
            'actual_beneficiaries',
            'submitter_note',
            'report_note',
            'outcomes_narrative',
        ]
        read_only_fields = ['status']
        extra_kwargs = {'submitter_type': {'required': False}}

    def validate_description(self, value):
        return sanitize(value)

    def validate_objectives(self, value):
        return sanitize(value)

    def validate_target_beneficiaries(self, value):
        return sanitize(value)

    def validate_file(self, value):
        if value:
            return validate_pdf(value)
        return value

    def validate_thumbnail(self, value):
        if value:
            check_upload(value, IMAGE_EXTS, MAX_FILE_SIZE, field=None)
        return value

    def validate_estimated_budget(self, value):
        if value is not None and value < 0:
            raise serializers.ValidationError('The budget cannot be negative.')
        return value

    def validate_responsible(self, value):
        return sanitize(value)

    def validate_actual_activities(self, value):
        return sanitize(value)

    def validate_actual_beneficiaries(self, value):
        return sanitize(value)

    def validate_submitter_note(self, value):
        return sanitize(value)[:500]

    def validate_report_note(self, value):
        return sanitize(value)[:500]

    def validate_outcomes_narrative(self, value):
        return sanitize(value)

    def validate_actual_disbursement(self, value):
        if value is not None and value < 0:
            raise serializers.ValidationError('The amount spent cannot be negative.')
        return value

    def validate_expected_result(self, value):
        return sanitize(value)

    def validate(self, attrs):
        start = attrs.get('start_date')
        end = attrs.get('end_date')
        if start and end and end < start:
            raise serializers.ValidationError('end_date must be on or after start_date.')
        return attrs


# ---------------------------------------------------------------------------
# ProgramSubmission — Review (admin)
# ---------------------------------------------------------------------------

class SubmissionReviewSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProgramSubmission
        fields = ['status', 'admin_notes', 'revision_notes']


# ---------------------------------------------------------------------------
# ProgramSubmission — Completion Report
# ---------------------------------------------------------------------------

class CompletionReportSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProgramSubmission
        fields = ['actual_participants', 'actual_disbursement', 'outcomes_narrative', 'completion_report_file']

    def validate_actual_disbursement(self, value):
        if value is not None and value < 0:
            raise serializers.ValidationError('Amount spent cannot be negative.')
        return value

    def validate(self, attrs):
        # A PPA's accomplishment report must say how much was actually spent.
        sub = self.instance
        if sub is not None and sub.submission_type == 'ppa':
            spent = attrs.get('actual_disbursement', sub.actual_disbursement)
            if spent is None:
                raise serializers.ValidationError({'actual_disbursement': ['Amount spent is required.']})
        return attrs

    def validate_completion_report_file(self, value):
        if not value:
            raise serializers.ValidationError('Completion report file is required.')
        if not value.name.lower().endswith('.pdf'):
            raise serializers.ValidationError('Only PDF files are accepted.')
        check_upload(value, {'.pdf'}, MAX_FILE_SIZE, field=None)
        return value

    def validate_outcomes_narrative(self, value):
        return sanitize(value or '')

    def validate_actual_participants(self, value):
        if value is None:
            raise serializers.ValidationError('Actual participants count is required.')
        return value


# ---------------------------------------------------------------------------
# Backward-compatibility alias
# ---------------------------------------------------------------------------

# AdminDashPage.tsx and any other code that imports ProgramSubmissionSerializer
# expects the list-style compact representation.
ProgramSubmissionSerializer = SubmissionListSerializer


class ProgramHomeSerializer(_Video, _Categories, serializers.ModelSerializer):
    """What a visitor sees on the public homepage. Only fields meant for the public: no submitter account details."""
    category_display = serializers.CharField(source='get_category_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    organization_name = serializers.CharField(source='organization.name', read_only=True, default=None)
    thumbnail_url = serializers.SerializerMethodField()

    class Meta:
        model = YouthProgram
        fields = [
            'id', 'title', 'category', 'category_display', 'categories', 'status', 'status_display', 'organization_name', 'barangay',
            'description', 'objectives', 'target_beneficiaries', 'start_date', 'end_date', 'location',
            'contact_person', 'contact_email', 'contact_phone', 'thumbnail_url', 'video_url',
        ]

    def get_thumbnail_url(self, obj):
        request = self.context.get('request')
        if obj.thumbnail and request:
            return request.build_absolute_uri(obj.thumbnail.url)
        return obj.thumbnail.url if obj.thumbnail else None
