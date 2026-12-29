"""Participation that is recorded by the system itself (no one types it in).

A youth who is scanned in at an event, finishes a course, votes in a poll or answers a survey earns credits in Activity Credits.
Every automatic record has no "recorded_by" and points to what it came from (reference_id),
so the same event or course can never be counted twice for the same person.
"""
from apps.accounts.words import count_of
from .models import ComplianceRecord

# The credits for each kind of activity. Change them here.
CREDITS = {
    'event_attendance': 5,
    'course_completion': 10,
    'poll_vote': 2,
    'survey_response': 3,
}

# A youth who earns this many credits in one year can download a Certificate of Participation for that year.
CERTIFICATE_AT = 30


def record_participation(user, record_type, reference_id, description):
    """Add the credits once. Returns the new record, or None when it was already counted."""
    if not user or record_type not in CREDITS:
        return None
    rec, created = ComplianceRecord.objects.get_or_create(
        user=user, record_type=record_type, reference_id=reference_id, recorded_by=None,
        defaults={'value': CREDITS[record_type], 'description': description[:500]},
    )
    if not created:
        return None
    _tell_lydo(rec)
    tell_youth(rec)
    return rec


def remove_participation(user, record_type, reference_id):
    """Take the automatic credits back (for example when LYDO un-marks an attendance)."""
    ComplianceRecord.objects.filter(user=user, record_type=record_type, reference_id=reference_id, recorded_by=None).delete()


def tell_youth(rec):
    """The person is told about credits they got, typed by LYDO or automatic. Never blocks the activity."""
    try:
        from apps.notifications.views import create_notification
        credits = f'+{count_of(rec.value, "credit")}'
        create_notification(rec.user, 'Activity credits added', f'{credits}: {rec.description or rec.get_record_type_display()}', 'system', link='/my-participation')
    except Exception:
        pass


def _tell_lydo(rec):
    """LYDO sees who earned credits, with a link to the Activity Credits page. Never blocks the activity."""
    try:
        from django.contrib.auth import get_user_model
        from apps.notifications.views import create_notification
        who = rec.user.full_name or rec.user.email
        text = f'{who}: {rec.description} (+{count_of(rec.value, "credit")}).'
        for admin in get_user_model().objects.filter(role__in=['lgu_admin', 'super_admin'], is_active=True):
            create_notification(admin, 'New activity credits recorded', text, 'system', link='/admin/participation')
    except Exception:
        pass
