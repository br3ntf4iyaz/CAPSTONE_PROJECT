"""The consolidated PPA figures for LYDO, counted from the records each time."""
from collections import Counter

from django.utils import timezone

from .models import CATEGORY_CHOICES, ProgramSubmission

CATEGORY = dict(CATEGORY_CHOICES)
MONTHS = ('Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec')


def _when(sub):
    return sub.start_date or timezone.localtime(sub.submitted_at).date()


def card_counts(proposals):
    """The PPA figures of a list of proposals. The one definition, used by Project Monitoring and by Reports.

    A proposal is not an approved PPA until LYDO approves it, and it is not completed until LYDO verifies its
    accomplishment report: each figure below counts only its own stage.
    """
    approved = [s for s in proposals if s.status == 'approved']
    return {
        'total_proposals': len(proposals),
        'pending_reviews': sum(s.status in ('pending', 'resubmitted') for s in proposals),
        'approved': len(approved),
        'ongoing': sum(s.implementation_status == 'ongoing' for s in approved),
        'pending_accomplishments': sum(s.implementation_status in ('completion_submitted', 'awaiting_verification') for s in approved),
        'completed': sum(s.implementation_status == 'completed' for s in approved),
        'revision_requests': sum(s.status == 'revision_requested' for s in proposals) + sum(s.implementation_status == 'revision_requested' for s in approved),
        'rejected': sum(s.status == 'rejected' for s in proposals),
        'cancelled': sum(s.status == 'cancelled' for s in proposals),
    }


def summary(year=None, barangay='', category=''):
    proposals = ProgramSubmission.objects.filter(submission_type='proposal').exclude(status='draft').select_related('organization')
    reports = ProgramSubmission.objects.filter(submission_type='ppa').exclude(status='draft').select_related('organization')
    if barangay:
        proposals, reports = proposals.filter(barangay__iexact=barangay), reports.filter(barangay__iexact=barangay)
    if category:
        proposals, reports = proposals.filter(category=category), reports.filter(category=category)
    proposals, reports = list(proposals), list(reports)
    years = sorted({_when(s).year for s in proposals + reports}, reverse=True)
    if year:
        proposals = [s for s in proposals if _when(s).year == year]
        reports = [s for s in reports if _when(s).year == year]
    approved = [s for s in proposals if s.status == 'approved']
    done = [s for s in approved if s.implementation_status == 'completed']
    cards = {**card_counts(proposals), 'unplanned_reports': len(reports)}

    def ranked(counter):
        return [{'name': name, 'count': n} for name, n in counter.most_common()]

    monthly = Counter((_when(s).year, _when(s).month) for s in proposals)
    yearly = Counter(_when(s).year for s in proposals)
    return {
        'cards': cards,
        'years': years,
        'by_barangay': ranked(Counter(s.barangay for s in proposals if s.submitter_type == 'sk' and s.barangay)),
        'by_organization': ranked(Counter(s.organization.name for s in proposals if s.organization)),
        'by_category': ranked(Counter(CATEGORY.get(s.category, 'Not set') for s in proposals)),
        'monthly': [{'name': f'{MONTHS[m - 1]} {y}', 'count': n} for (y, m), n in sorted(monthly.items())],
        'yearly': [{'name': str(y), 'count': n} for y, n in sorted(yearly.items())],
        'accomplishment': {   # proposed against actual, for verified PPAs only
            'completed': len(done),
            'expected_participants': sum(s.expected_participants or 0 for s in done),
            'actual_participants': sum(s.actual_participants or 0 for s in done),
            'proposed_budget': float(sum(s.estimated_budget or 0 for s in done)),
            'actual_spent': float(sum(s.actual_disbursement or 0 for s in done)),
            'rows': [{'id': s.pk, 'title': s.title, 'expected_participants': s.expected_participants or 0, 'actual_participants': s.actual_participants or 0,
                      'proposed_budget': float(s.estimated_budget or 0), 'actual_spent': float(s.actual_disbursement or 0)} for s in done][:100],
        },
    }
