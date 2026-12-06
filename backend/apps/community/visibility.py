"""Who may see a post of the Community Feed.

A post is Public (everybody, including a visitor who is not signed in), or limited to SK officials, or limited to youth organization leaders.
The writer and the LYDO admins always see it. Every list, every single post, every comment, reaction and share goes through these two
functions, so a post that a person may not see is simply "not found" for them. Blocking (blocks.py) is applied here too.
"""
from django.db.models import Q

VISIBILITY_CHOICES = [
    ('public', 'Everyone'),
    ('sk', 'SK officials only'),
    ('org_leaders', 'Youth organization leaders only'),
]
VISIBILITY_LABELS = dict(VISIBILITY_CHOICES)
ADMIN_ROLES = ('lgu_admin', 'super_admin')


def _is_admin(user) -> bool:
    return bool(user and user.is_authenticated and getattr(user, 'role', '') in ADMIN_ROLES)


def visible_filter(user) -> Q:
    """A Q for CommunityPost.objects.filter(...): the posts this person may see."""
    if not user or not user.is_authenticated:
        return Q(visibility='public')
    if _is_admin(user):
        return Q()
    q = Q(visibility='public') | Q(author=user)
    youth_type = getattr(user, 'youth_type', '')
    if youth_type == 'sk':
        q |= Q(visibility='sk')
    if youth_type == 'youth_org_leader':
        q |= Q(visibility='org_leaders')
    from .blocks import blocked_ids
    blocked = blocked_ids(user)
    return q & ~Q(author_id__in=blocked) if blocked else q


def can_view(user, post) -> bool:
    from .blocks import blocked_ids
    if post.author_id in blocked_ids(user):
        return False
    if post.visibility == 'public':
        return True
    if not user or not user.is_authenticated:
        return False
    if _is_admin(user) or post.author_id == user.id:
        return True
    youth_type = getattr(user, 'youth_type', '')
    return (post.visibility == 'sk' and youth_type == 'sk') or (post.visibility == 'org_leaders' and youth_type == 'youth_org_leader')
