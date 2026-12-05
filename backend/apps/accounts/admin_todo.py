"""A short list of things that still need a person at LYDO, shown on the admin dashboard."""
import re

from django.db.models import Exists, OuterRef
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.words import plural
from .permissions import IsAdminRole


class AdminTodoView(APIView):
    """GET /api/auth/admin/todo/ - only counts and where to go, never personal data."""
    permission_classes = [IsAuthenticated, IsAdminRole]

    def get(self, request):
        from apps.policies.models import PolicyDocument
        from apps.schools.models import School, SchoolProgram
        from apps.sk_requirements.models import SKBarangay, SKFeedback
        from apps.verification.models import IDVerification

        verified_courses = SchoolProgram.objects.filter(school=OuterRef('pk'), verification_status='verified', is_active=True)
        schools = School.objects.filter(is_active=True).annotate(has=Exists(verified_courses)).filter(has=False).count()
        blank = re.compile(r'\[[^\]\n]{1,80}\]')
        policies = sum(1 for p in PolicyDocument.objects.all() if p.needs_review or blank.search(p.content or ''))
        councils = SKBarangay.objects.filter(is_active=True, chairperson_photo='').count() + \
            SKBarangay.objects.filter(is_active=True, chairperson_photo__isnull=True).count()
        from apps.community.models import ContentReport
        reports = ContentReport.objects.filter(status='open').count()
        ids = IDVerification.objects.filter(status__in=['pending', 'reviewing']).count()

        sk_feedback = SKFeedback.objects.filter(status='received').count()

        from apps.accounts.moderation import in_force
        from apps.sk_requirements.models import FeedbackReport
        feedback_reports = FeedbackReport.objects.filter(status__in=FeedbackReport.OPEN).count()
        reviews = in_force().filter(review_requested_at__isnull=False, review_answered_at__isnull=True).count()

        items = [
            {'key': 'feedback_reports', 'count': feedback_reports, 'label': plural(feedback_reports, 'Reported feedback waiting for review', 'Reported feedback messages waiting for review'), 'to': '/admin/user-feedback?tab=reports'},
            {'key': 'account_reviews', 'count': reviews, 'label': plural(reviews, 'Account asking for a review', 'Accounts asking for a review'), 'to': '/admin/user-feedback?tab=accounts'},
            {'key': 'sk_feedback', 'count': sk_feedback, 'label': plural(sk_feedback, 'User feedback message not yet acknowledged', 'User feedback messages not yet acknowledged'), 'to': '/admin/user-feedback'},
            {'key': 'reports', 'count': reports, 'label': plural(reports, 'Community post or comment reported by members', 'Community posts or comments reported by members'), 'to': '/admin/community-reports'},
            {'key': 'ids', 'count': ids, 'label': plural(ids, 'ID verification waiting for review', 'ID verifications waiting for review'), 'to': '/admin/verification'},
            {'key': 'schools', 'count': schools, 'label': plural(schools, 'School with no published courses yet', 'Schools with no published courses yet'), 'to': '/admin/jobs-schools'},
            {'key': 'policies', 'count': policies, 'label': plural(policies, 'Policy page that still needs review or has blanks to fill', 'Policy pages that still need review or have blanks to fill'), 'to': '/admin/policies'},
            {'key': 'councils', 'count': councils, 'label': plural(councils, 'SK council without a chairperson photo', 'SK councils without a chairperson photo'), 'to': '/admin/sk-officials'},
        ]
        return Response({'items': [i for i in items if i['count'] > 0]})
