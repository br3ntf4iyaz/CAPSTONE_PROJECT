"""Who may send feedback, and who may read feedback that is addressed to them."""
from django.db.models import Q

from apps.accounts.verification import id_status
from apps.youth_orgs.models import YouthOrganization


def is_admin(user):
    return getattr(user, 'role', '') in ('lgu_admin', 'super_admin')


def sender_problem(user):
    """Why this account may not send feedback, as (code, words), or None. Only a verified, active member may.
    (Restrictions and suspensions are checked separately, by accounts.moderation.)"""
    if is_admin(user):
        return ('staff', 'LYDO staff accounts manage feedback; they do not send it.')
    if not user.is_active:
        return ('inactive', 'This account is not active.')
    if not user.is_email_verified:
        return ('verify_email', 'Verify your email address before sending feedback.')
    state = id_status(user)
    if state != 'approved':
        return ('verify_first', {
            'pending': 'Your identity verification is still waiting for review. You can send feedback once LYDO approves it.',
            'reviewing': 'Your identity is being reviewed. You can send feedback once LYDO approves it.',
        }.get(state, 'Only verified accounts can send feedback. Verify your identity (Verify ID) first.'))
    return None


def _verified_member(user):
    return getattr(user, 'role', '') == 'youth' and id_status(user) == 'approved'


def sk_barangay_of(user):
    """The barangay whose SK feedback this person may read: a verified SK official, their own barangay."""
    if not _verified_member(user) or user.youth_type != 'sk':
        return ''
    return (getattr(getattr(user, 'profile', None), 'barangay', '') or '').strip()


def organizations_led_by(user):
    """The youth organizations whose feedback this person may read: a verified member who registered it or is its president."""
    if not _verified_member(user):
        return YouthOrganization.objects.none()
    return YouthOrganization.objects.filter(
        Q(submitted_by=user) | Q(officers__user=user, officers__position='president'), status='approved', is_active=True).distinct()


def leaders_of(organization):
    """The accounts that read the feedback about this organization."""
    from django.contrib.auth import get_user_model

    refs = set(organization.officers.filter(position='president', user__isnull=False).values_list('user_id', flat=True))
    if organization.submitted_by_id:
        refs.add(organization.submitted_by_id)
    return [u for u in get_user_model().objects.filter(pk__in=refs, role='youth', is_active=True) if id_status(u) == 'approved']


def sk_officials_of(barangay_name):
    from django.contrib.auth import get_user_model

    found = get_user_model().objects.filter(role='youth', youth_type='sk', is_active=True, profile__barangay__iexact=barangay_name)
    return [u for u in found if id_status(u) == 'approved']


def addressed_to(user):
    """The condition for the feedback addressed to this person, or None when nothing can be."""
    condition = None
    barangay = sk_barangay_of(user)
    if barangay:
        condition = Q(recipient='sk', barangay__barangay_name__iexact=barangay)
    organizations = list(organizations_led_by(user).values_list('pk', flat=True))
    if organizations:
        about_mine = Q(recipient='org_leader', organization_id__in=organizations)
        condition = about_mine if condition is None else condition | about_mine
    return condition
