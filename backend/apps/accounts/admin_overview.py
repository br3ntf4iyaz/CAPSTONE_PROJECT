"""The numbers of the admin Dashboard, counted in the database.

The screens used to count the rows of one page of a list (20), so every total stopped at 20.
"""
from django.db.models import Count, Q
from django.utils import timezone
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import User
from .permissions import IsAdminRole


def _tally(queryset, field):
    return {row[field]: row['n'] for row in queryset.values(field).annotate(n=Count('pk')).order_by(field)}


KIND_LABEL = {'proposal': 'PPA proposal', 'accomplishment': 'Accomplishment report', 'activity': 'Accomplishment report (no proposal)', 'policy': 'Policy'}
# the tab of Project Monitoring each kind is reviewed in
SECTION = {'proposal': 'review', 'accomplishment': 'accomplishment', 'activity': 'other', 'policy': 'policy'}


class AdminOverviewView(APIView):
    """GET /api/auth/admin/overview/ - LYDO only."""
    permission_classes = [IsAuthenticated, IsAdminRole]

    @staticmethod
    def _kind(sub):
        if sub.submission_type == 'policy':
            return 'policy'
        if sub.submission_type == 'ppa':
            return 'activity'
        # a proposal waits first for its review, and later (once approved) for the review of its accomplishment report
        return 'accomplishment' if sub.implementation_status in ('completion_submitted', 'awaiting_verification') else 'proposal'

    def _entry(self, sub):
        kind = self._kind(sub)
        who = sub.organization.name if sub.organization else (f'SK {sub.barangay}' if sub.submitter_type == 'sk' and sub.barangay else sub.get_submitter_type_display())
        return {
            'id': sub.pk, 'title': sub.title, 'kind': kind, 'kind_label': KIND_LABEL[kind], 'section': SECTION[kind], 'submitter': who,
            'submitter_type': sub.submitter_type, 'submitted_at': sub.submitted_at, 'status': sub.status,
        }

    def get(self, request):
        from apps.applications.models import OpportunityApplication, ScholarshipApplication
        from apps.events.models import Event
        from apps.programs.models import ProgramSubmission, YouthProgram

        by_role = _tally(User.objects.all(), 'role')
        by_status = _tally(YouthProgram.objects.all(), 'status')
        waiting = ProgramSubmission.objects.filter(
            Q(status__in=('pending', 'resubmitted', 'completion_submitted'))
            | Q(implementation_status__in=('completion_submitted', 'awaiting_verification'))
        ).select_related('organization')
        # What each waiting record is, and the part of Project Monitoring where LYDO reviews it
        queue = [self._entry(sub) for sub in waiting.order_by('-submitted_at', '-pk')[:6]]
        kinds = {'proposal': 0, 'accomplishment': 0, 'activity': 0, 'policy': 0}
        for kind, stage in waiting.values_list('submission_type', 'implementation_status'):
            kinds[self._kind(ProgramSubmission(submission_type=kind, implementation_status=stage))] += 1
        return Response({
            'users': {'total': sum(by_role.values()), 'by_role': by_role},
            'programs': {
                'total': sum(by_status.values()),
                'active': by_status.get('ongoing', 0),   # a program that is running now
                'by_status': by_status,
                # only what the Analytics page needs to chart by category and filter by date
                'rows': list(YouthProgram.objects.values('category', 'second_category', 'start_date')),
            },
            'upcoming_events': Event.objects.filter(start_datetime__gt=timezone.now()).count(),
            'submissions': {
                'needs_review': waiting.count(),
                'by_kind': kinds,
                'recent': queue,
            },
            'applications': {
                'jobs_waiting': OpportunityApplication.objects.filter(status__in=('submitted', 'under_review')).count(),
                'scholarships_waiting': ScholarshipApplication.objects.filter(status='submitted').count(),
            },
        })
