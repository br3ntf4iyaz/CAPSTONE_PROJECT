"""Who may see, answer and create polls and surveys.

LYDO creates any, and sets who it is for. The SK representative of a barangay creates ones for the youth of THEIR barangay only.
Whoever is outside the audience does not see it at all.
"""
from django.db.models import Q
from rest_framework.permissions import BasePermission


def is_admin(user):
    return bool(user and user.is_authenticated and user.role in ('lgu_admin', 'super_admin'))


def barangay_of(user):
    return (getattr(getattr(user, 'profile', None), 'barangay', '') or '').strip()


def represented_barangay(user):
    """The SK barangay this account is the representative of, or None."""
    from apps.sk_requirements import representative
    own = representative.own_barangay(user) if user and user.is_authenticated else None
    return own if own is not None and representative.is_representative(user, own) else None


def visible_q(user):
    """The polls or surveys this person may see (besides the ones they made themselves)."""
    q = Q(audience='all')
    if user is None or not user.is_authenticated:
        return q
    name = barangay_of(user)
    if name:
        q |= Q(audience='barangay', audience_barangay__iexact=name)
    if getattr(user, 'youth_type', '') == 'sk':
        q |= Q(audience='sk')
    return q | Q(created_by=user)


class CanMakePollsAndSurveys(BasePermission):
    """LYDO, or the SK representative of a barangay (and then only for what that representative made)."""

    def has_permission(self, request, view):
        user = request.user
        return bool(user and user.is_authenticated and (is_admin(user) or represented_barangay(user) is not None))

    def has_object_permission(self, request, view, obj):
        user = request.user
        return is_admin(user) or (obj.created_by_id == user.pk and represented_barangay(user) is not None)
