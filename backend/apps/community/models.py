from django.db import models
from django.conf import settings
from django.utils import timezone

from apps.accounts.video import comment_video_path, community_video_path, remove_with_record

from .visibility import VISIBILITY_CHOICES


class CommunityPost(models.Model):
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='community_posts',
    )
    # a post that only shares another one may have no words of its own (the caption is optional)
    content = models.TextField(max_length=2000, blank=True)
    image = models.ImageField(upload_to='community_posts/', null=True, blank=True)
    video = models.FileField(upload_to=community_video_path, null=True, blank=True)
    # or a video that stays on YouTube / Facebook (see links.py); a post has one or the other
    video_link = models.URLField(max_length=300, blank=True)
    is_pinned = models.BooleanField(default=False)
    # LYDO highlights it on the homepage; only public posts are ever shown there
    is_featured = models.BooleanField(default=False)
    # who may see it (see visibility.py)
    visibility = models.CharField(max_length=12, choices=VISIBILITY_CHOICES, default='public')
    # a post that shares another one: the original (kept as None when the original is deleted, and the share then says so)
    shared_post = models.ForeignKey('self', null=True, blank=True, on_delete=models.SET_NULL, related_name='shares')
    is_share = models.BooleanField(default=False)
    # verified members the writer tagged when sharing (never LYDO admins); each of them is told once
    tagged = models.ManyToManyField(settings.AUTH_USER_MODEL, blank=True, related_name='tagged_posts')
    # pinned at the top of the writer's own My Space (separate from the pin of LYDO on the whole feed)
    profile_pinned = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.author} — {self.created_at:%Y-%m-%d}"


class SavedPost(models.Model):
    """A post a person saved to read again. Private to that person."""
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='saved_posts')
    post = models.ForeignKey(CommunityPost, on_delete=models.CASCADE, related_name='saved_by')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [('user', 'post')]
        ordering = ['-created_at']


class CommunityPostImage(models.Model):
    post = models.ForeignKey(
        CommunityPost, on_delete=models.CASCADE, related_name='images'
    )
    image = models.ImageField(upload_to='community_posts/')
    order = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ['order']


REACTION_TYPES = [
    ('like', 'Like'), ('love', 'Love'), ('care', 'Care'), ('haha', 'Haha'),
    ('wow', 'Wow'), ('sad', 'Sad'), ('angry', 'Angry'),
]


class PostReaction(models.Model):
    post = models.ForeignKey(
        CommunityPost, on_delete=models.CASCADE, related_name='reactions'
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE
    )
    # One row per user per post; choosing another reaction changes this row, it never adds one
    reaction_type = models.CharField(max_length=10, choices=REACTION_TYPES, default='like')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(default=timezone.now)

    class Meta:
        unique_together = [('post', 'user')]


class CommunityComment(models.Model):
    post = models.ForeignKey(
        CommunityPost, on_delete=models.CASCADE, related_name='comments'
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE
    )
    content = models.TextField(max_length=1000, blank=True)
    # A sticker from the LYDO pack (see stickers.py), stored by its key. A sticker comment has no text.
    sticker = models.CharField(max_length=30, blank=True)
    # or one photo / video attached to the comment, with or without words
    image = models.ImageField(upload_to='community_comments/', null=True, blank=True)
    video = models.FileField(upload_to=comment_video_path, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    # A reply points at the comment it answers
    parent = models.ForeignKey('self', null=True, blank=True, on_delete=models.CASCADE, related_name='replies')
    # Moderation: a hidden comment is kept in the database but not shown publicly
    is_hidden = models.BooleanField(default=False)
    hidden_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    hidden_at = models.DateTimeField(null=True, blank=True)
    # A deleted comment that still has replies stays as an empty placeholder so the thread is not broken
    is_deleted = models.BooleanField(default=False)

    class Meta:
        ordering = ['created_at']


class UserBlock(models.Model):
    """One member blocked another in the Community Feed (see blocks.py)."""
    blocker = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='blocks_made')
    blocked = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='blocks_received')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['blocker', 'blocked'], name='one_block_per_pair'),
        ]


REPORT_REASONS = [
    ('privacy_minor', 'Shows a minor or a person without their permission'),
    ('inappropriate', 'Inappropriate or offensive'),
    ('harassment', 'Bullying or harassment'),
    ('spam', 'Spam or false information'),
    ('other', 'Something else'),
]


class ContentReport(models.Model):
    """A person tells LYDO that a post or a comment should be looked at. The report stays as a record after it is handled."""

    class Status(models.TextChoices):
        OPEN = 'open', 'Open'
        DISMISSED = 'dismissed', 'Dismissed (no problem found)'
        ACTIONED = 'actioned', 'Content removed or hidden'

    reporter = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name='+')
    post = models.ForeignKey(CommunityPost, null=True, blank=True, on_delete=models.SET_NULL, related_name='reports')
    comment = models.ForeignKey(CommunityComment, null=True, blank=True, on_delete=models.SET_NULL, related_name='reports')
    target_kind = models.CharField(max_length=7, default='post')   # 'post' or 'comment'; kept even if the content is deleted later
    reason = models.CharField(max_length=20, choices=REPORT_REASONS)
    details = models.CharField(max_length=300, blank=True)
    # What was reported, written down when the report is made, so the record is still readable if the content is deleted later
    target_author = models.CharField(max_length=200, blank=True)
    target_excerpt = models.CharField(max_length=200, blank=True)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.OPEN)
    created_at = models.DateTimeField(auto_now_add=True)
    resolved_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    resolved_at = models.DateTimeField(null=True, blank=True)
    resolution_note = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(fields=['reporter', 'post'], condition=models.Q(post__isnull=False, comment__isnull=True), name='one_report_per_user_per_post'),
            models.UniqueConstraint(fields=['reporter', 'comment'], condition=models.Q(comment__isnull=False), name='one_report_per_user_per_comment'),
        ]


# ── The photos of a post go from the disk when the post goes (also when the whole account of the writer is deleted) ──
from django.db import transaction
from django.db.models.signals import post_delete
from django.dispatch import receiver


def _delete_file(storage, name):
    try:
        storage.delete(name)
    except OSError:
        pass


@receiver(post_delete, sender=CommunityPostImage)
def _remove_post_image_file(sender, instance, **kwargs):
    if instance.image:
        storage, name = instance.image.storage, instance.image.name
        transaction.on_commit(lambda: _delete_file(storage, name))


@receiver(post_delete, sender=CommunityPost)
def _remove_post_cover_file(sender, instance, **kwargs):
    if instance.image:
        storage, name = instance.image.storage, instance.image.name
        transaction.on_commit(lambda: _delete_file(storage, name))


remove_with_record(CommunityPost)
remove_with_record(CommunityComment)


@receiver(post_delete, sender=CommunityComment)
def _remove_comment_image_file(sender, instance, **kwargs):
    if instance.image:
        storage, name = instance.image.storage, instance.image.name
        transaction.on_commit(lambda: _delete_file(storage, name))
