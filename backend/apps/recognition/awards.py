"""Badges the system gives by itself.

award_all(user) looks at what the person has really done and gives every badge they have earned
but do not hold yet. It is safe to call as often as you like: a badge is given once and the person
is told once. It runs when something relevant is saved (see signals.py) and when a person opens
their badges, so someone who already qualified gets the badge right away.

Course badges (Course Completer, Learning Streak and the "<course> Graduate" badges) are given by
apps.courses.progress when a course is finished. Every course gets its own "Graduate" badge by itself,
the moment the course exists (see sync_course_badge), and it is shown only to the accounts that may study it.
"""
from django.db.models import Sum

from .badge_defs import BADGES, RETIRED

INTERNSHIP_READY = 'Internship Ready'
CREDITS_NEEDED = 20


def _attended(user):
    from apps.events.models import EventRegistration
    return EventRegistration.objects.filter(user=user, attended=True, status='approved')


def _checks():
    """badge name -> function(user) -> bool"""
    from apps.applications.models import OpportunityApplication, ScholarshipApplication
    from apps.community.models import CommunityPost
    from apps.compliance.models import ComplianceRecord, SKComplianceRecord
    from apps.events.models import PollResponse, SurveyResponse
    from apps.youth_orgs.models import OrgMembershipApplication, YouthOrganization

    def internship_ready(u):
        # 100% already means a verified email and a verified ID as well as a full profile
        profile = getattr(u, 'profile', None)
        return profile is not None and profile.completeness_percent >= 100

    return {
        'Internship Ready': internship_ready,
        'Verified Youth': _id_verified,
        'First Steps': lambda u: bool(u.is_email_verified),
        'Event Goer': lambda u: _attended(u).exists(),
        'Community Builder': lambda u: _attended(u).values('event_id').distinct().count() >= 3,
        'Governance Star': lambda u: _attended(u).filter(event__event_type__in=['town_hall', 'consultation']).exists(),
        'SK Champion': lambda u: SKComplianceRecord.objects.filter(submitted_by=u, status__in=['verified', 'published']).exists(),
        'Career Starter': lambda u: OpportunityApplication.objects.filter(applicant=u).exists() or ScholarshipApplication.objects.filter(applicant=u).exists(),
        'Project Leader': lambda u: YouthOrganization.objects.filter(submitted_by=u, status='approved').exists(),
        'Team Player': lambda u: OrgMembershipApplication.objects.filter(applicant=u, status='accepted').exists(),
        'Voice of the Youth': lambda u: SurveyResponse.objects.filter(user=u).exists(),
        'Poll Voter': lambda u: PollResponse.objects.filter(user=u).exists(),
        'Community Voice': lambda u: CommunityPost.objects.filter(author=u).exists(),
        'Points Collector': lambda u: (ComplianceRecord.objects.filter(user=u).aggregate(t=Sum('value'))['t'] or 0) >= CREDITS_NEEDED,
    }


def _id_verified(user):
    try:
        return user.id_verification.status == 'approved'
    except Exception:
        return False


def sync_badges(model=None):
    """Make the badge rows match badge_defs (text, category, active). Also used by the migration."""
    from .models import Badge
    model = model or Badge
    for name, category, description, criteria, only_for in BADGES:
        row, created = model.objects.get_or_create(
            name=name, defaults={'category': category, 'description': description, 'criteria': criteria, 'is_active': True, 'only_for': only_for},
        )
        if not created:
            changed = (row.category, row.description, row.criteria, row.is_active, row.only_for) != (category, description, criteria, True, only_for)
            if changed:
                row.category, row.description, row.criteria, row.is_active, row.only_for = category, description, criteria, True, only_for
                row.save()
    model.objects.filter(name__in=RETIRED, is_active=True).update(is_active=False)


def sync_course_badge(course, model=None):
    """Every course has its own "<title> Graduate" badge. It is created when the course is, follows its title, and is hidden
    while the course is not published. It is given when the person finishes the course (every lesson and assessment passed)."""
    from .models import Badge
    model = model or Badge
    name = f'{course.title} Graduate'
    description = f'Completed every lesson and assessment of "{course.title}".'
    criteria = f'Finish every lesson and pass every assessment of "{course.title}" in Learn.'
    badge = model.objects.filter(course=course).first() or model.objects.filter(name=name, course__isnull=True, category='course').first()
    active = bool(course.is_published)
    if badge is None:
        return model.objects.create(name=name, category='course', description=description, criteria=criteria, is_active=active, course=course)
    wanted = (name, 'course', description, criteria, active, course.pk)
    if (badge.name, badge.category, badge.description, badge.criteria, badge.is_active, badge.course_id) != wanted:
        badge.name, badge.category, badge.description, badge.criteria, badge.is_active, badge.course = name, 'course', description, criteria, active, course
        badge.save()
    return badge


def applies_to(badge, user):
    """Badges that are only for some kinds of account (SK members, organization leaders...) apply to those accounts only."""
    if not badge.only_for:
        return True
    return (getattr(user, 'youth_type', '') or 'general_youth') in [t.strip() for t in badge.only_for.split(',')]


def award_all(user):
    """Give the person every badge they have earned. Returns the names of the badges given now."""
    from .models import Badge, UserBadge

    if not user or getattr(user, 'role', None) != 'youth':
        return []
    held = set(UserBadge.objects.filter(user=user).values_list('badge__name', flat=True))
    given = []
    for name, check in _checks().items():
        if name in held:
            continue
        try:
            if not check(user):
                continue
        except Exception:
            continue
        badge = Badge.objects.filter(name=name).first()
        if badge is None:
            sync_badges()
            badge = Badge.objects.filter(name=name).first()
        if badge is None or not badge.is_active or not applies_to(badge, user):
            continue
        _, created = UserBadge.objects.get_or_create(user=user, badge=badge)
        if created:
            given.append(name)
            _tell(user, name)
    return given


def _tell(user, name):
    try:
        from apps.notifications.views import create_notification
        create_notification(user, 'You earned a badge', f'You earned the "{name}" badge.', 'badge', link='/badges')
    except Exception:
        pass


def award_internship_ready(user):
    """Kept for the places that ask for this badge only."""
    return 'Internship Ready' in award_all(user)
