"""Blocking: two people who blocked each other (whoever did it) do not see each other's posts and comments in the Community Feed,
and so cannot comment, react, share or tag each other there. LYDO admin accounts are official: they cannot be blocked and do not block
(they have their own moderation tools). Nothing outside the Community Feed changes.
"""
from django.db.models import Q
from rest_framework import permissions, status, viewsets
from rest_framework.response import Response

from apps.notifications.models import Notification

from . import notify
from .models import UserBlock

BLOCK_REFUSED = 'You cannot block yourself or a LYDO admin account.'


def blocked_ids(user) -> set:
    """The ids of everybody this person blocked, and of everybody who blocked this person."""
    if not user or not user.is_authenticated or notify.is_admin(user):
        return set()
    pairs = UserBlock.objects.filter(Q(blocker=user) | Q(blocked=user)).values_list('blocker_id', 'blocked_id')
    return {b if a == user.pk else a for a, b in pairs}


def block(user, other) -> bool:
    if user.pk == other.pk or notify.is_admin(user) or notify.is_admin(other):
        return False
    UserBlock.objects.get_or_create(blocker=user, blocked=other)
    # Community notifications between the two would open something neither can see any more
    Notification.objects.filter(
        Q(user=user, actor=other) | Q(user=other, actor=user),
        notification_type__in=[notify.COMMENT, notify.REPLY, notify.SHARE, notify.TAG],
    ).delete()
    return True


class BlockViewSet(viewsets.ViewSet):
    """My own list of blocked people, and unblocking. Nobody else's list can be read or changed."""
    permission_classes = [permissions.IsAuthenticated]

    def list(self, request):
        rows = UserBlock.objects.filter(blocker=request.user).select_related('blocked').order_by('-created_at')
        return Response([{
            'id': row.id, 'name': notify.name_of(row.blocked) if row.blocked.get_full_name() else 'Member',
            'avatar': request.build_absolute_uri(row.blocked.avatar.url) if row.blocked.avatar else None,
            'account_type': notify.account_type(row.blocked), 'blocked_at': row.created_at,
        } for row in rows])

    def destroy(self, request, pk=None):
        row = UserBlock.objects.filter(blocker=request.user, pk=pk).first() if str(pk).isdigit() else None
        if row is None:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        row.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
