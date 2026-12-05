"""
Notifications for Community Feed activity (comments and reactions on someone's post).

Everything runs on the server, right after the comment or reaction is saved, and uses the
existing Notification table, so nothing depends on the browser. The post owner never gets a
notification for their own activity.
"""
from datetime import timedelta

from django.utils import timezone

from apps.notifications.models import Notification

COMMENT = 'community_comment'
REACTION = 'community_reaction'
REPLY = 'community_reply'
SHARE = 'community_share'
TAG = 'community_tag'

# how a single reaction reads in a notification: '<name> <verb> your photo.'
REACTION_VERBS = {
    'like': 'liked', 'love': 'loved', 'care': 'cared about',
    'haha': 'laughed at', 'wow': 'reacted with Wow to',
    'sad': 'reacted with Sad to', 'angry': 'reacted with Angry to',
}

ACCOUNT_TYPES = {
    'general_youth': 'General Youth',
    'sk': 'SK Official',
    'youth_org_leader': 'Youth Organization Leader',
}
ADMIN_ROLES = {'lgu_admin': 'LYDO Admin', 'super_admin': 'LYDO Admin'}


def account_type(user) -> str:
    role = getattr(user, 'role', '')
    if role in ADMIN_ROLES:
        return ADMIN_ROLES[role]
    return ACCOUNT_TYPES.get(getattr(user, 'youth_type', '') or 'general_youth', 'Youth')


def name_of(user) -> str:
    return user.get_full_name() or user.email


def _noun(post) -> str:
    return 'photo' if post.images.exists() else 'post'


def is_admin(user) -> bool:
    return getattr(user, 'role', '') in ADMIN_ROLES


def post_link(post_id, comment_id=None, admin=False) -> str:
    """Where a notification opens: the Community Feed of the portal its owner uses (admins have their own feed page)."""
    base = '/admin/community' if admin else '/community'
    return f'{base}?post={post_id}' + (f'&comment={comment_id}' if comment_id else '')


def _preview(text, limit=100) -> str:
    text = (text or '').strip()
    return text if len(text) <= limit else text[:limit - 1] + '…'


def _sticker_preview(comment) -> str:
    from .stickers import kind_of, label_of
    if comment.sticker:
        return f'Sent a {kind_of(comment.sticker)}: {label_of(comment.sticker)}'
    if comment.image:
        return 'Sent a photo.'
    return 'Sent a video.' if comment.video else ''


def notify_share(original, share, actor):
    """Tell the writer of a post that somebody shared it (the link opens the original post, which is public)."""
    if original.author_id == actor.id:
        return None
    caption = (share.content or '').strip()
    preview = caption if len(caption) <= 100 else caption[:97] + '…'
    return Notification.objects.create(
        user_id=original.author_id, actor=actor, title=f'{name_of(actor)} shared your {_noun(original)}.', message=preview,
        notification_type=SHARE, link=post_link(original.id, admin=is_admin(original.author)), post_id=original.id,
    )


def notify_tag(post, person, actor):
    """Tell somebody they were tagged. The link opens the post they were tagged in."""
    return Notification.objects.create(
        user=person, actor=actor, title=f'{name_of(actor)} tagged you in a post.', message=_preview(post.content),
        notification_type=TAG, link=post_link(post.id), post_id=post.id,
    )


def notify_comment(post, comment, actor):
    """One notification per comment, to the post owner. Skips the owner's own comments."""
    if post.author_id == actor.id:
        return None
    preview = comment.content.strip() or _sticker_preview(comment)
    preview = preview if len(preview) <= 100 else preview[:97] + '…'
    # a repeated request (double click, retry) must not produce a second identical notification
    recent = Notification.objects.filter(
        user_id=post.author_id, notification_type=COMMENT, actor=actor,
        post_id=post.id, message=preview, created_at__gte=timezone.now() - timedelta(seconds=10),
    )
    if recent.exists():
        return None
    return Notification.objects.create(
        user_id=post.author_id,
        actor=actor,
        title=f'{name_of(actor)} commented on your {_noun(post)}.',
        message=preview,
        notification_type=COMMENT,
        link=post_link(post.id, comment.id, admin=is_admin(post.author)),
        post_id=post.id,
        comment_id=comment.id,
    )


def notify_reply(post, comment, parent, actor):
    """Tell the author of the comment that was answered. Not for replying to yourself."""
    if parent.author_id == actor.id:
        return None
    preview = comment.content.strip() or _sticker_preview(comment)
    preview = preview if len(preview) <= 100 else preview[:97] + '…'
    recent = Notification.objects.filter(
        user_id=parent.author_id, notification_type=REPLY, actor=actor, post_id=post.id,
        message=preview, created_at__gte=timezone.now() - timedelta(seconds=10),
    )
    if recent.exists():
        return None
    return Notification.objects.create(
        user_id=parent.author_id, actor=actor,
        title=f'{name_of(actor)} replied to your comment.',
        message=preview, notification_type=REPLY,
        link=post_link(post.id, comment.id, admin=is_admin(parent.author)), post_id=post.id, comment_id=comment.id,
    )


def _reaction_title(post, reactors) -> str:
    """'A reacted…', 'A and B…', 'A, B and 8 others…' (reactors: newest first)."""
    names = [name_of(u) for u in reactors[:2]]
    total = len(reactors)
    noun = _noun(post)
    if total == 1:
        verb = REACTION_VERBS.get(getattr(reactors[0], '_reaction', 'like'), 'reacted to')
        return f'{names[0]} {verb} your {noun}.'
    if total == 2:
        who = f'{names[0]} and {names[1]}'
    else:
        who = f'{names[0]}, {names[1]} and {total - 2} other{"s" if total - 2 != 1 else ""}'
    return f'{who} reacted to your {noun}.'


def sync_reaction_notification(post, actor=None, bump=False):
    """
    Keep ONE grouped reaction notification per post, to the post owner.

    - `bump=True` (somebody just reacted): it becomes unread again and moves to the top.
    - `bump=False` (somebody removed their reaction): the text and count are refreshed quietly,
      and the notification disappears when nobody is left to show.
    The owner's own reaction is never counted.
    """
    from .models import PostReaction

    reactions = (PostReaction.objects.filter(post=post).exclude(user_id=post.author_id)
                 .select_related('user').order_by('-updated_at', '-id'))
    reactors = []
    for r in reactions:
        r.user._reaction = r.reaction_type  # remembered for the one-reactor wording
        reactors.append(r.user)
    existing = Notification.objects.filter(user_id=post.author_id, notification_type=REACTION, post_id=post.id).first()

    if not reactors:
        if existing:
            existing.delete()
        return None

    title = _reaction_title(post, reactors)
    latest = reactors[0]
    latest_type = latest._reaction
    owner_is_admin = is_admin(post.author)
    link = post_link(post.id, admin=owner_is_admin)
    # an admin's notification also shows a short preview of the post that was reacted to
    message = _preview(post.content) if owner_is_admin else ''
    if existing:
        existing.title = title
        existing.actor = latest
        existing.link = link
        existing.message = message
        existing.reaction_type = latest_type
        fields = ['title', 'actor', 'link', 'message', 'reaction_type']
        if bump:
            existing.is_read = False
            existing.read_at = None
            fields += ['is_read', 'read_at']
        existing.save(update_fields=fields)
        if bump:
            Notification.objects.filter(pk=existing.pk).update(created_at=timezone.now())
        return existing
    if not bump:
        return None
    return Notification.objects.create(
        user_id=post.author_id, actor=latest, title=title, message=message,
        notification_type=REACTION, link=link, post_id=post.id, reaction_type=latest_type,
    )


def reaction_summary(post):
    """[{type, count}] of the reactions actually used, most used first."""
    from django.db.models import Count
    from .models import PostReaction
    rows = (PostReaction.objects.filter(post=post).values('reaction_type')
            .annotate(n=Count('id')).order_by('-n', 'reaction_type'))
    return [{'type': r['reaction_type'], 'count': r['n']} for r in rows]


def forget_post(post_id):
    """The post was deleted: drop its notifications so no link is left pointing nowhere."""
    Notification.objects.filter(post_id=post_id, notification_type__in=[COMMENT, REACTION, REPLY, SHARE, TAG]).delete()


def forget_comment(comment_id):
    Notification.objects.filter(comment_id=comment_id, notification_type__in=[COMMENT, REPLY]).delete()
