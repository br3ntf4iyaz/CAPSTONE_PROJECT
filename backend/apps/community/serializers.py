from rest_framework import serializers
from .links import read_video_link
from .models import CommunityPost, CommunityPostImage, CommunityComment
from .visibility import VISIBILITY_LABELS, can_view


def _is_admin(user):
    return getattr(user, 'role', '') in ('lgu_admin', 'super_admin')


class CommunityCommentSerializer(serializers.ModelSerializer):
    author_name = serializers.SerializerMethodField()
    author_id = serializers.IntegerField(read_only=True)
    author_avatar = serializers.SerializerMethodField()
    author_account_type = serializers.SerializerMethodField()
    is_own = serializers.SerializerMethodField()
    parent_id = serializers.IntegerField(read_only=True)
    can_delete = serializers.SerializerMethodField()
    can_hide = serializers.SerializerMethodField()
    can_block = serializers.SerializerMethodField()
    hidden_label = serializers.SerializerMethodField()
    sticker_label = serializers.SerializerMethodField()
    image_url = serializers.SerializerMethodField()
    video_url = serializers.SerializerMethodField()

    class Meta:
        model = CommunityComment
        fields = ['id', 'content', 'sticker', 'sticker_label', 'image_url', 'video_url', 'author_id', 'author_name', 'author_avatar', 'author_account_type', 'is_own', 'created_at',
                  'parent_id', 'is_hidden', 'is_deleted', 'can_delete', 'can_hide', 'can_block', 'hidden_label']
        read_only_fields = ['id', 'created_at']

    def _file_url(self, file):
        request = self.context.get('request')
        return request.build_absolute_uri(file.url) if file and request else None

    def get_image_url(self, obj):
        return None if obj.is_deleted else self._file_url(obj.image)

    def get_video_url(self, obj):
        return None if obj.is_deleted else self._file_url(obj.video)

    def get_sticker_label(self, obj):
        from .stickers import label_of
        return label_of(obj.sticker)

    def get_author_account_type(self, obj):
        from .notify import account_type
        return account_type(obj.author)

    def _user(self):
        request = self.context.get('request')
        return request.user if request and request.user.is_authenticated else None

    def get_can_delete(self, obj):
        # the writer, the owner of the post, or a LYDO admin
        u = self._user()
        return bool(u) and not obj.is_deleted and (obj.author_id == u.id or obj.post.author_id == u.id or _is_admin(u))

    def get_can_hide(self, obj):
        u = self._user()
        return bool(u) and not obj.is_deleted and (
            _is_admin(u) or (obj.post.author_id == u.id and obj.author_id != u.id))

    def get_can_block(self, obj):
        u = self._user()
        return bool(u) and not obj.is_deleted and obj.author_id != u.id and not _is_admin(u) and not _is_admin(obj.author)

    def get_hidden_label(self, obj):
        if not obj.is_hidden:
            return ''
        by = obj.hidden_by
        return 'Hidden by LYDO admin' if by and _is_admin(by) and by.id != obj.post.author_id else 'Hidden by post owner'

    def get_author_name(self, obj):
        return obj.author.get_full_name() or obj.author.email

    def get_author_avatar(self, obj):
        if obj.author.avatar:
            request = self.context.get('request')
            return request.build_absolute_uri(obj.author.avatar.url) if request else None
        return None

    def get_is_own(self, obj):
        request = self.context.get('request')
        if request and request.user.is_authenticated:
            return obj.author_id == request.user.id
        return False


def video_url(context, obj):
    request = context.get('request')
    return request.build_absolute_uri(obj.video.url) if obj.video and request else None


def video_embed(obj):
    return read_video_link(obj.video_link) if obj.video_link else None


class CommunityPostImageSerializer(serializers.ModelSerializer):
    url = serializers.SerializerMethodField()

    class Meta:
        model = CommunityPostImage
        fields = ['id', 'url', 'order']

    def get_url(self, obj):
        request = self.context.get('request')
        if obj.image and request:
            return request.build_absolute_uri(obj.image.url)
        return None


class SharedPostSerializer(serializers.ModelSerializer):
    """The original post inside a share: only what a reader needs to see it."""
    author_id = serializers.IntegerField(read_only=True)
    author_name = serializers.SerializerMethodField()
    author_youth_type = serializers.SerializerMethodField()
    author_barangay = serializers.SerializerMethodField()
    author_avatar = serializers.SerializerMethodField()
    images = CommunityPostImageSerializer(many=True, read_only=True)
    video_url = serializers.SerializerMethodField()
    video_embed = serializers.SerializerMethodField()

    def get_video_url(self, obj):
        return video_url(self.context, obj)

    def get_video_embed(self, obj):
        return video_embed(obj)

    class Meta:
        model = CommunityPost
        fields = ['id', 'content', 'images', 'video_url', 'video_embed', 'created_at', 'author_id', 'author_name', 'author_youth_type', 'author_barangay', 'author_avatar']

    def get_author_name(self, obj):
        return obj.author.get_full_name() or obj.author.email

    def get_author_youth_type(self, obj):
        return getattr(obj.author, 'youth_type', '')

    def get_author_barangay(self, obj):
        profile = getattr(obj.author, 'profile', None)
        return getattr(profile, 'barangay', '') if profile else ''

    def get_author_avatar(self, obj):
        if obj.author.avatar:
            request = self.context.get('request')
            return request.build_absolute_uri(obj.author.avatar.url) if request else None
        return None


class CommunityPostSerializer(serializers.ModelSerializer):
    author_id = serializers.IntegerField(read_only=True)
    author_account_type = serializers.SerializerMethodField()
    author_name = serializers.SerializerMethodField()
    author_role = serializers.SerializerMethodField()
    author_youth_type = serializers.SerializerMethodField()
    author_barangay = serializers.SerializerMethodField()
    author_avatar = serializers.SerializerMethodField()
    images = CommunityPostImageSerializer(many=True, read_only=True)
    like_count = serializers.IntegerField(read_only=True)
    is_liked = serializers.BooleanField(read_only=True)
    comment_count = serializers.IntegerField(read_only=True)
    is_own = serializers.SerializerMethodField()
    my_reaction = serializers.CharField(read_only=True, allow_null=True)
    reaction_summary = serializers.SerializerMethodField()
    visibility_label = serializers.SerializerMethodField()
    shared = serializers.SerializerMethodField()
    share_count = serializers.IntegerField(read_only=True)
    is_saved = serializers.BooleanField(read_only=True)
    can_share = serializers.SerializerMethodField()
    tagged = serializers.SerializerMethodField()
    video_url = serializers.SerializerMethodField()
    video_embed = serializers.SerializerMethodField()

    def get_video_url(self, obj):
        return video_url(self.context, obj)

    def get_video_embed(self, obj):
        return video_embed(obj)

    class Meta:
        model = CommunityPost
        fields = [
            'id', 'content', 'images', 'video_url', 'video_link', 'video_embed', 'is_pinned', 'is_featured', 'created_at',
            'visibility', 'visibility_label', 'is_share', 'shared', 'share_count', 'is_saved', 'profile_pinned', 'can_share',
            'author_id', 'author_account_type', 'author_name', 'author_role', 'author_youth_type',
            'author_barangay', 'author_avatar',
            'like_count', 'is_liked', 'comment_count', 'is_own',
            'my_reaction', 'reaction_summary', 'tagged',
        ]
        # the link is written by the view, after links.py has read it
        read_only_fields = ['id', 'created_at', 'is_share', 'profile_pinned', 'video_link']

    def get_tagged(self, obj):
        return [{'id': u.id, 'name': u.get_full_name() or 'LYDOP member'} for u in obj.tagged.all()]

    def get_visibility_label(self, obj):
        return VISIBILITY_LABELS.get(obj.visibility, '')

    def _request_user(self):
        request = self.context.get('request')
        return request.user if request else None

    def get_shared(self, obj):
        """For a share: the original, or a note that it is not available (deleted, or no longer public for this reader)."""
        if not obj.is_share:
            return None
        original = obj.shared_post
        if original is None or not can_view(self._request_user(), original):
            return {'available': False}
        return {'available': True, **SharedPostSerializer(original, context=self.context).data}

    def get_can_share(self, obj):
        """Only a public post can be shared (a share of a share shares the original)."""
        user = self._request_user()
        if not user or not user.is_authenticated:
            return False
        root = obj.shared_post if obj.is_share else obj
        return bool(root) and root.visibility == 'public'

    def get_reaction_summary(self, obj):
        counts = {}
        for r in obj.reactions.all():  # prefetched by the viewset
            counts[r.reaction_type] = counts.get(r.reaction_type, 0) + 1
        return [{'type': t, 'count': n} for t, n in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))]

    def get_author_name(self, obj):
        return obj.author.get_full_name() or obj.author.email

    def get_author_account_type(self, obj):
        from .notify import account_type
        return account_type(obj.author)

    def get_author_role(self, obj):
        return getattr(obj.author, 'role', '')

    def get_author_youth_type(self, obj):
        return getattr(obj.author, 'youth_type', '')

    def get_author_barangay(self, obj):
        profile = getattr(obj.author, 'profile', None)
        return getattr(profile, 'barangay', '') if profile else ''

    def get_author_avatar(self, obj):
        if obj.author.avatar:
            request = self.context.get('request')
            return request.build_absolute_uri(obj.author.avatar.url) if request else None
        return None

    def get_is_own(self, obj):
        request = self.context.get('request')
        if request and request.user.is_authenticated:
            return obj.author_id == request.user.id
        return False
