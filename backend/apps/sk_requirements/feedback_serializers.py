"""What each reader of a feedback gets. Three views of the same record:

  the sender          what they wrote, its status and LYDO's answer
  the people it is    the sender's name, account type, position, barangay and organization, unless the sender hid them.
  addressed to        Never the email address, account reference or anything about the identity verification
  LYDO                the whole record, including the copy of the sender made when it was sent
"""
from rest_framework import serializers

from apps.accounts.moderation import account_card, active_of, as_record
from apps.accounts.verification import id_status

from .identity import ACCOUNT_TYPES
from .models import FeedbackReport, SKFeedback

REPORT_STATES = ('pending', 'investigating', 'action_taken', 'dismissed')
HIDDEN = 'Name hidden'


class _Base(serializers.ModelSerializer):
    recipient_display = serializers.CharField(source='get_recipient_display', read_only=True)
    category_display = serializers.CharField(source='get_category_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    barangay_name = serializers.SerializerMethodField()
    organization_name = serializers.CharField(source='organization.name', read_only=True, default='')
    image_url = serializers.SerializerMethodField()
    responder = serializers.SerializerMethodField()   # who wrote the response: LYDO or the SK

    BASE = ['id', 'recipient', 'recipient_display', 'category', 'category_display', 'subject', 'message', 'rating', 'image_url',
            'status', 'status_display', 'barangay', 'barangay_name', 'target_official', 'target_official_position',
            'organization', 'organization_name', 'is_anonymous', 'response', 'responder', 'responded_at', 'created_at']

    def get_responder(self, obj):
        if not obj.response or not obj.responded_by_id:
            return ''
        return 'LYDO' if obj.responded_by.role in ('lgu_admin', 'super_admin') else 'SK'

    def get_barangay_name(self, obj):
        # the barangay it is about; for the other recipients it is only the sender's, which is shown with the sender
        return obj.barangay.barangay_name if obj.barangay and obj.recipient == 'sk' else ''

    def get_image_url(self, obj):
        if not obj.image:
            return None
        request = self.context.get('request')
        return request.build_absolute_uri(obj.image.url) if request else obj.image.url


class OwnFeedbackSerializer(_Base):
    class Meta:
        model = SKFeedback
        fields = _Base.BASE


class RecipientFeedbackSerializer(_Base):
    submitter_name = serializers.SerializerMethodField()
    submitter_type = serializers.SerializerMethodField()
    sender_type_display = serializers.SerializerMethodField()
    sender_position = serializers.SerializerMethodField()
    sender_barangay = serializers.SerializerMethodField()
    sender_organization = serializers.SerializerMethodField()
    reported_by_me = serializers.SerializerMethodField()
    is_own = serializers.SerializerMethodField()

    class Meta:
        model = SKFeedback
        fields = _Base.BASE + ['submitter_name', 'submitter_type', 'sender_type_display', 'sender_position', 'sender_barangay',
                               'sender_organization', 'reported_by_me', 'is_own']

    def _shown(self, obj, value, hidden=''):
        return hidden if obj.is_anonymous else value

    def get_submitter_name(self, obj):
        return self._shown(obj, obj.sender_name or 'Former member', HIDDEN)

    def get_submitter_type(self, obj):
        return self._shown(obj, obj.sender_type)

    def get_sender_type_display(self, obj):
        return self._shown(obj, ACCOUNT_TYPES.get(obj.sender_type, ''))

    def get_sender_position(self, obj):
        # only a position that the official records confirm is shown to others
        return self._shown(obj, obj.sender_position if obj.sender_position_source == 'records' else '')

    def get_sender_barangay(self, obj):
        return self._shown(obj, obj.sender_barangay)

    def get_sender_organization(self, obj):
        return self._shown(obj, obj.sender_organization)

    def get_reported_by_me(self, obj):
        user = self.context['request'].user
        return any(r.reporter_id == user.pk and r.status in FeedbackReport.OPEN for r in obj.reports.all())

    def get_is_own(self, obj):
        return obj.submitted_by_id == self.context['request'].user.pk


class ReportSerializer(serializers.ModelSerializer):
    """LYDO only. Three different things: the reported feedback, the reported user (its sender) and the reporter."""
    reason_label = serializers.CharField(source='get_reason_display', read_only=True)
    status_label = serializers.CharField(source='get_status_display', read_only=True)
    handled_by_name = serializers.SerializerMethodField()
    feedback_subject = serializers.CharField(source='feedback.subject', read_only=True)
    reported_user_name = serializers.CharField(source='feedback.sender_name', read_only=True)
    reported_user_ref = serializers.IntegerField(source='feedback.sender_ref', read_only=True)
    reported_user_email = serializers.CharField(source='feedback.sender_email', read_only=True)
    reporter_ref = serializers.IntegerField(source='reporter_id', read_only=True)

    class Meta:
        model = FeedbackReport
        fields = ['id', 'feedback', 'feedback_subject', 'reported_user_name', 'reported_user_ref', 'reported_user_email',
                  'reporter_name', 'reporter_email', 'reporter_ref', 'reason', 'reason_label', 'description', 'status',
                  'status_label', 'admin_note', 'handled_by_name', 'handled_at', 'created_at']

    def get_handled_by_name(self, obj):
        return (obj.handled_by.get_full_name() or obj.handled_by.email) if obj.handled_by else ''


class AdminFeedbackSerializer(_Base):
    submitter_name = serializers.SerializerMethodField()
    sender_type_display = serializers.SerializerMethodField()
    report_count = serializers.SerializerMethodField()
    report_state = serializers.SerializerMethodField()

    class Meta:
        model = SKFeedback
        fields = _Base.BASE + ['submitter_name', 'sender_type', 'sender_type_display', 'sender_ref', 'sender_name', 'sender_email',
                               'sender_username', 'sender_barangay', 'sender_position', 'sender_position_source', 'sender_organization',
                               'sender_details', 'deleted_by_sender_at', 'report_count', 'report_state']

    def get_submitter_name(self, obj):
        return obj.sender_name or 'Not recorded'

    def get_sender_type_display(self, obj):
        return ACCOUNT_TYPES.get(obj.sender_type, 'Not recorded')

    def get_report_count(self, obj):
        return len(obj.reports.all())

    def get_report_state(self, obj):
        """The most pressing state among its reports; '' when never reported."""
        states = {r.status for r in obj.reports.all()}
        return next((s for s in REPORT_STATES if s in states), '')


class AdminFeedbackDetailSerializer(AdminFeedbackSerializer):
    """The complete picture before a decision."""
    reports = serializers.SerializerMethodField()
    sender_account = serializers.SerializerMethodField()
    sender_history = serializers.SerializerMethodField()

    class Meta(AdminFeedbackSerializer.Meta):
        fields = AdminFeedbackSerializer.Meta.fields + ['reports', 'sender_account', 'sender_history']

    def get_reports(self, obj):
        return ReportSerializer(obj.reports.select_related('handled_by', 'feedback'), many=True).data

    def get_sender_account(self, obj):
        """The account as it is today (it may have changed since the feedback was sent); None when it was deleted."""
        user = obj.submitted_by
        if not user:
            return None
        return {**account_card(user), 'identity_verification': id_status(user), 'sanctions_in_force': [as_record(s) for s in active_of(user)]}

    def get_sender_history(self, obj):
        if not obj.sender_ref:
            return None
        reports = FeedbackReport.objects.filter(feedback__sender_ref=obj.sender_ref).select_related('feedback', 'handled_by')
        user = obj.submitted_by
        return {
            'feedback_sent': SKFeedback.objects.filter(sender_ref=obj.sender_ref).count(),
            'reports_total': reports.count(),
            'reports': ReportSerializer(reports.exclude(feedback=obj)[:20], many=True).data,
            'moderation': [as_record(s) for s in user.sanctions.select_related('created_by', 'lifted_by')[:20]] if user else [],
        }
