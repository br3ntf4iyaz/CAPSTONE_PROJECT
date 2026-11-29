"""Badges the system gives by itself."""

INTERNSHIP_READY = 'Internship Ready'


def award_internship_ready(user):
    """Internship Ready: the profile is 100% complete and the identity is verified (the required document).

    Safe to call as often as you like: the badge is given once, and the person is told once."""
    from .models import Badge, UserBadge

    if not user or getattr(user, 'role', None) != 'youth':
        return None
    profile = getattr(user, 'profile', None)
    if profile is None or profile.completeness_percent < 100:
        return None
    try:
        verified = user.id_verification.status == 'approved'
    except Exception:
        verified = False
    if not verified:
        return None

    badge, _ = Badge.objects.get_or_create(
        name=INTERNSHIP_READY,
        defaults={
            'description': 'Completed your profile and uploaded all required documents.',
            'category': 'internship',
            'criteria': 'Complete profile to 100% and upload documents.',
            'is_active': True,
        },
    )
    if not badge.is_active:
        return None
    user_badge, created = UserBadge.objects.get_or_create(user=user, badge=badge)
    if created:
        try:
            from apps.notifications.views import create_notification
            create_notification(user, 'You earned a badge', f'You earned the "{INTERNSHIP_READY}" badge. Your profile is complete and your ID is verified.', 'badge', link='/badges')
        except Exception:
            pass
        return user_badge
    return None
