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


class AdminOverviewView(APIView):
    """GET /api/auth/admin/overview/ - LYDO only."""
    permission_classes = [IsAuthenticated, IsAdminRole]

    def get(self, request):
        from apps.applications.models import OpportunityApplication, ScholarshipApplication
        from apps.events.models import Event
        from apps.programs.models import ProgramSubmission, YouthProgram

        by_role = _tally(User.objects.all(), 'role')
        by_status = _tally(YouthProgram.objects.all(), 'status')
        waiting = ProgramSubmission.objects.filter(
            Q(status__in=('pending', 'resubmitted', 'completion_submitted'))
            | Q(implementation_status__in=('completion_submitted', 'awaiting_verification'))
        )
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
                'recent': list(waiting.order_by('-submitted_at', '-pk').values('id', 'title', 'submitter_type', 'submitted_at', 'status')[:6]),
            },
            'applications': {
                'jobs_waiting': OpportunityApplication.objects.filter(status__in=('submitted', 'under_review')).count(),
                'scholarships_waiting': ScholarshipApplication.objects.filter(status='submitted').count(),
            },
        })
