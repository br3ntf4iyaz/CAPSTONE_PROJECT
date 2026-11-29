"""When something a badge depends on is saved, the person's badges are checked right away."""
from django.db.models.signals import post_save

from .awards import award_all

# model -> the field that holds the person
WATCHED = {
    'accounts.Profile': 'user',
    'verification.IDVerification': 'user',
    'events.EventRegistration': 'user',
    'events.SurveyResponse': 'user',
    'events.PollResponse': 'user',
    'community.CommunityPost': 'author',
    'applications.OpportunityApplication': 'applicant',
    'applications.ScholarshipApplication': 'applicant',
    'youth_orgs.YouthOrganization': 'submitted_by',
    'youth_orgs.OrgMembershipApplication': 'applicant',
    'compliance.ComplianceRecord': 'user',
    'compliance.SKComplianceRecord': 'submitted_by',
}


def _make(field):
    def handler(sender, instance, **kwargs):
        try:
            award_all(getattr(instance, field, None))
        except Exception:
            pass  # a badge must never stop the thing the person was doing
    return handler


for label, field in WATCHED.items():
    post_save.connect(_make(field), sender=label, weak=False, dispatch_uid=f'badges-{label}')
