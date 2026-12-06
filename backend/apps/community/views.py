from rest_framework import viewsets, permissions, parsers, status
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from django.db import models
from .models import CommunityPost, CommunityPostImage, PostReaction, CommunityComment, SavedPost, REACTION_TYPES
from .visibility import VISIBILITY_LABELS, visible_filter, can_view
from .blocks import blocked_ids, block, BLOCK_REFUSED
from .serializers import CommunityPostSerializer, CommunityCommentSerializer
from . import notify
from .links import clean_video_link, link_in_words
from apps.accounts.video import check_video
from apps.accounts.moderation import require_allowed


ALLOWED_IMAGE_TYPES = {'JPEG', 'PNG', 'WEBP', 'GIF'}
MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_POST_CHARS = 2000
MAX_TAGS = 20
EMPTY_POST = 'Write something, or add a photo or a video.'
MAX_IMAGES = 50   # no everyday limit for a person, only a safety net so one post cannot fill the disk of the server


def validate_images(files):
    """Only real images (checked by content, not by file name), 5 MB each, up to MAX_IMAGES per post."""
    from PIL import Image
    if len(files) > MAX_IMAGES:
        raise ValidationError({'images': f'A post can have up to {MAX_IMAGES} photos. Share the rest in another post.'})
    good = []
    for f in files:
        if f.size > MAX_IMAGE_BYTES:
            raise ValidationError({'images': 'Each photo must be 5 MB or smaller.'})
        try:
            img = Image.open(f)
            fmt = img.format
            img.verify()
        except Exception:
            raise ValidationError({'images': 'Only image files (JPG, PNG, WEBP, GIF) can be attached.'})
        if fmt not in ALLOWED_IMAGE_TYPES:
            raise ValidationError({'images': 'Only image files (JPG, PNG, WEBP, GIF) can be attached.'})
        f.seek(0)
        good.append(f)
    return good


class IsVerifiedOrAdmin(permissions.BasePermission):
    def has_permission(self, request, view):
        if request.method in permissions.SAFE_METHODS:
            return True
        user = request.user
        if not user or not user.is_authenticated:
            return False
        role = getattr(user, 'role', '')
        is_verified = getattr(user, 'is_email_verified', False)
        return role in ('lgu_admin', 'super_admin') or is_verified


VERIFY_MESSAGE = ('Account verification required. Please complete your identity verification '
                  'to react and comment on Community Feed posts.')


def require_verified_to_interact(user):
    """Reacting and commenting need a verified identity. The check is made here on the server, so hiding a button is never the only guard.
    LYDO admin accounts are staff accounts: they follow their role, they are not treated as ID-verified youth."""
    from apps.accounts.verification import is_id_verified, id_status
    if not user or not user.is_authenticated:
        raise PermissionDenied('Please sign in first.')
    if not is_id_verified(user):
        raise PermissionDenied({'detail': VERIFY_MESSAGE, 'code': 'verify_first', 'verification_status': id_status(user)})


def _audit(request, action_name, post=None, comment=None):
    """A moderation action by a LYDO admin on somebody else's content is written to the audit log."""
    from apps.accounts.models import AuditLog
    target = post or comment
    AuditLog.objects.create(
        user=request.user, action=action_name, model_name=type(target).__name__, object_id=getattr(target, 'pk', None),
        details={'author': getattr(getattr(target, 'author', None), 'email', '')},
    )


def taggable_people(user):
    """Who can be tagged: other active members whose identity is verified. LYDO admins are not members to tag."""
    from django.contrib.auth import get_user_model
    return (get_user_model().objects.filter(is_active=True, role='youth', id_verification__status='approved')
            .exclude(pk=user.pk).exclude(pk__in=blocked_ids(user)))


class CommunityPostViewSet(viewsets.ModelViewSet):
    serializer_class = CommunityPostSerializer
    permission_classes = [IsVerifiedOrAdmin]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        from django.db.models import Count, Exists, OuterRef, Value, BooleanField, Q, Subquery, CharField
        user = self.request.user
        reactions_for_user = PostReaction.objects.filter(
            post=OuterRef('pk'), user_id=user.pk
        )
        my_reaction = PostReaction.objects.filter(post=OuterRef('pk'), user_id=user.pk).values('reaction_type')[:1]
        saved_by_me = SavedPost.objects.filter(post=OuterRef('pk'), user_id=user.pk)
        # only comments this reader can see: hidden and emptied ones, and those of somebody blocked, are not counted
        counted = Q(comments__is_hidden=False, comments__is_deleted=False)
        blocked = blocked_ids(user)
        if blocked:
            unseen = CommunityComment.objects.filter(models.Q(author_id__in=blocked) | models.Q(parent__author_id__in=blocked))
            counted &= ~Q(comments__in=unseen)
        qs = CommunityPost.objects \
            .filter(visible_filter(user)) \
            .select_related('author', 'author__profile', 'shared_post', 'shared_post__author', 'shared_post__author__profile') \
            .prefetch_related('images', 'reactions', 'tagged', 'shared_post__images') \
            .annotate(
                pin_order=models.Case(
                    models.When(is_pinned=True, then=0), default=1,
                    output_field=models.IntegerField(),
                ),
                like_count=Count('reactions', distinct=True),
                share_count=Count('shares', distinct=True),
                is_saved=Exists(saved_by_me) if user.is_authenticated else Value(False, output_field=BooleanField()),
                comment_count=Count('comments', filter=counted, distinct=True),
                my_reaction=Subquery(my_reaction, output_field=CharField()) if user.is_authenticated else Value(None, output_field=CharField()),
                is_liked=Exists(reactions_for_user) if user.is_authenticated else Value(False, output_field=BooleanField()),
            ) \
            .order_by('pin_order', '-created_at')
        barangay = self.request.query_params.get('barangay')
        if barangay:
            qs = qs.filter(author__profile__barangay=barangay)
        author = self.request.query_params.get('author')
        if author and author.isdigit():
            # one person's timeline (their public My Space): the visibility rules above still apply to every post
            qs = qs.filter(author_id=int(author))
        scope = self.request.query_params.get('scope')
        mine = self.request.query_params.get('mine') == 'true' or scope == 'mine'
        if self.action == 'list' and not mine and scope != 'saved' and not (author and author.isdigit()):
            # The Community Feed shows original posts only. A share lives on the timeline of the person who shared it (their My Space),
            # so one popular post cannot fill the feed with copies of itself. A share can still be opened directly.
            qs = qs.filter(is_share=False)
        if mine and user.is_authenticated:
            # My Space: everything I wrote or shared, what I pinned to my profile first
            qs = qs.filter(author=user).order_by('-profile_pinned', '-created_at')
        elif scope == 'saved' and user.is_authenticated:
            saved_at = SavedPost.objects.filter(post=OuterRef('pk'), user_id=user.pk).values('created_at')[:1]
            qs = qs.filter(saved_by__user=user).annotate(saved_at=Subquery(saved_at)).order_by('-saved_at')
        return qs

    def create(self, request, *args, **kwargs):
        require_allowed(request.user, 'post')
        # Validate attachments first so a bad file never leaves a half-created post behind
        self._images = validate_images(request.FILES.getlist('images'))
        self._video = check_video(request.FILES.get('video'))
        self._link = clean_video_link(request.data.get('video_link'))
        if self._video and self._link:
            raise ValidationError({'video_link': 'Choose one: upload a video or paste a link.'})
        self._words = None
        if not (self._video or self._link):
            self._link, words = link_in_words(str(request.data.get('content') or ''))
            if self._link:
                self._words = words
        # the words are optional when there is something to look at
        if not (str(request.data.get('content') or '').strip() or self._images or self._video or self._link):
            return Response({'content': [EMPTY_POST]}, status=status.HTTP_400_BAD_REQUEST)
        return super().create(request, *args, **kwargs)

    def perform_create(self, serializer):
        words = getattr(self, '_words', None)
        extra = {} if words is None else {'content': words}
        post = serializer.save(author=self.request.user, video_link=getattr(self, '_link', ''), **extra)
        for i, f in enumerate(getattr(self, '_images', [])):
            CommunityPostImage.objects.create(post=post, image=f, order=i)
        if getattr(self, '_video', None):
            post.video = self._video
            post.save(update_fields=['video'])

    def partial_update(self, request, *args, **kwargs):
        post = self.get_object()
        role = getattr(request.user, 'role', '')
        if post.author_id != request.user.id and role not in ('lgu_admin', 'super_admin'):
            raise PermissionDenied("You can only edit your own posts.")
        require_allowed(request.user, 'post')
        content = (request.data.get('content') or '').strip()
        if len(content) > MAX_POST_CHARS:
            return Response({'detail': f'Post too long (max {MAX_POST_CHARS} characters).'}, status=status.HTTP_400_BAD_REQUEST)
        new_video = request.FILES.get('video')
        drop_video = str(request.data.get('remove_video', '')).lower() in ('1', 'true')
        if new_video:
            if post.is_share:
                return Response({'detail': 'A shared post cannot carry a video of its own.'}, status=status.HTTP_400_BAD_REQUEST)
            check_video(new_video, replacing=post.video)   # checked before anything is changed
        new_link = clean_video_link(request.data.get('video_link')) if 'video_link' in request.data else None
        if new_link and (new_video or post.is_share):
            return Response({'video_link': ['Choose one: upload a video or paste a link.' if new_video else 'A shared post cannot carry a video of its own.']}, status=status.HTTP_400_BAD_REQUEST)
        # an address typed into the text becomes the video of a post that has none (not when the link box was just changed)
        if 'video_link' not in request.data and not (new_video or post.is_share or post.video_link or (post.video and not drop_video)):
            found, words = link_in_words(content)
            if found:
                new_link, content = found, words
        order_raw = request.data.get('order')
        # the caption of a share may be empty; any other post needs words unless a photo or video is left after this edit
        if not content and not post.is_share and not self._keeps_media(post, order_raw, new_video, drop_video, new_link):
            return Response({'detail': EMPTY_POST}, status=status.HTTP_400_BAD_REQUEST)
        if order_raw is not None:
            error = self._apply_photo_order(post, order_raw, request.FILES.getlist('images'))
            if error:
                return error
        post.content = content
        changed = ['content']
        if new_video or drop_video or new_link:
            post.video = new_video or None   # the old file leaves the disk
            changed.append('video')
        if new_link is not None or new_video:
            post.video_link = new_link or ''
            changed.append('video_link')
        post.save(update_fields=changed)
        return Response(self.get_serializer(self.get_queryset().get(pk=post.pk)).data)

    @staticmethod
    def _keeps_media(post, order_raw, new_video, drop_video, new_link):
        """Would the post still show a photo or a video after this edit? (A bad photo list is refused later.)"""
        if order_raw is None:
            photos = bool(post.image) or post.images.exists()
        else:
            photos = bool(post.image) or str(order_raw).replace(' ', '') not in ('', '[]')
        video = bool(new_video) or (bool(post.video) and not drop_video and not new_link)
        link = bool(new_link) or (new_link is None and not new_video and bool(post.video_link))
        return photos or video or link

    @staticmethod
    def _apply_photo_order(post, order_raw, uploaded):
        """
        Photos of a post, edited. `order` is a JSON list that says the final photos and their order:
        'e:<id>' keeps an existing photo, 'n:<i>' adds the i-th newly uploaded file. A photo that is not listed is removed
        (its file leaves the disk). Nothing is changed unless the whole list is valid.
        """
        import json
        from django.db import transaction
        try:
            tokens = json.loads(order_raw)
            assert isinstance(tokens, list) and all(isinstance(t, str) for t in tokens)
        except Exception:
            return Response({'detail': 'The photo order is not valid.'}, status=status.HTTP_400_BAD_REQUEST)
        if len(tokens) > MAX_IMAGES:
            return Response({'detail': f'A post can have up to {MAX_IMAGES} photos.'}, status=status.HTTP_400_BAD_REQUEST)
        files = validate_images(uploaded)
        existing = {i.id: i for i in post.images.all()}
        plan, seen = [], set()
        for t in tokens:
            kind, _, ref = t.partition(':')
            try:
                ref = int(ref)
            except ValueError:
                return Response({'detail': 'The photo order is not valid.'}, status=status.HTTP_400_BAD_REQUEST)
            if t in seen or (kind == 'e' and ref not in existing) or (kind == 'n' and not 0 <= ref < len(files)) or kind not in ('e', 'n'):
                return Response({'detail': 'The photo order is not valid.'}, status=status.HTTP_400_BAD_REQUEST)
            seen.add(t)
            plan.append((kind, ref))
        with transaction.atomic():
            keep_ids = {ref for kind, ref in plan if kind == 'e'}
            for image_id, image in existing.items():
                if image_id not in keep_ids:
                    image.delete()   # the file goes from the disk too
            for position, (kind, ref) in enumerate(plan):
                if kind == 'e':
                    if existing[ref].order != position:
                        existing[ref].order = position
                        existing[ref].save(update_fields=['order'])
                else:
                    CommunityPostImage.objects.create(post=post, image=files[ref], order=position)
        return None

    def destroy(self, request, *args, **kwargs):
        post = self.get_object()
        role = getattr(request.user, 'role', '')
        if post.author_id != request.user.id and role not in ('lgu_admin', 'super_admin'):
            raise PermissionDenied("You can only delete your own posts.")
        post_id = post.pk
        if post.author_id != request.user.id:
            _audit(request, 'community_post_removed_by_admin', post=post)
        response = super().destroy(request, *args, **kwargs)
        notify.forget_post(post_id)  # no notification may keep pointing at a deleted post
        return response

    @action(detail=True, methods=['post'], permission_classes=[IsVerifiedOrAdmin])
    def react(self, request, pk=None):
        """
        React with one of the seven reactions. One row per user per post:
          no reaction yet        -> it is added                (post owner is notified)
          a different reaction   -> the same row is changed    (count unchanged)
          the same reaction again-> it is removed
        With no body the old behaviour (a plain like, toggled) is kept.
        """
        require_verified_to_interact(request.user)
        post = self.get_object()
        wanted = (request.data.get('reaction') or 'like')
        if wanted not in dict(REACTION_TYPES):
            return Response({'detail': 'Unknown reaction.'}, status=status.HTTP_400_BAD_REQUEST)
        from django.utils import timezone
        reaction, created = PostReaction.objects.get_or_create(
            post=post, user=request.user, defaults={'reaction_type': wanted},
        )
        if created:
            mine, bump = wanted, True
        elif reaction.reaction_type == wanted:
            reaction.delete()
            mine, bump = None, False
        else:
            reaction.reaction_type = wanted
            reaction.updated_at = timezone.now()
            reaction.save(update_fields=['reaction_type', 'updated_at'])
            mine, bump = wanted, False
        # grouped notification to the post owner (nothing for their own reaction; quiet update on change/removal)
        notify.sync_reaction_notification(post, bump=bump)
        return Response({
            'liked': mine is not None,
            'reaction': mine,
            'count': PostReaction.objects.filter(post=post).count(),
            'summary': notify.reaction_summary(post),
        })

    @action(detail=True, methods=['get'], permission_classes=[permissions.AllowAny])
    def reactors(self, request, pk=None):
        """Everyone who reacted to this post. Public like the feed itself, so visitors who are not signed in can see it too:
        name, photo and account type only, never an email or any other private detail."""
        post = self.get_object()
        rows = (PostReaction.objects.filter(post=post).exclude(user_id__in=blocked_ids(request.user))
                .select_related('user').order_by('-updated_at', '-id'))
        people = []
        for r in rows:
            u = r.user
            avatar = request.build_absolute_uri(u.avatar.url) if u.avatar else None
            people.append({
                'id': u.id,
                'name': notify.name_of(u),
                'avatar': avatar,
                'account_type': notify.account_type(u),
                'reaction': r.reaction_type,
                'reacted_at': r.updated_at,
            })
        return Response({'count': len(people), 'results': people})

    @action(detail=True, methods=['post'])
    def feature(self, request, pk=None):
        """LYDO puts a post on the homepage, or takes it off."""
        if getattr(request.user, 'role', '') not in ('lgu_admin', 'super_admin'):
            raise PermissionDenied("Admin only.")
        post = self.get_object()
        if not post.is_featured and (post.visibility != 'public' or post.is_share):
            return Response({'detail': 'Only an original post that everyone may see can be featured on the homepage.'}, status=status.HTTP_400_BAD_REQUEST)
        post.is_featured = not post.is_featured
        post.save(update_fields=['is_featured'])
        return Response({'is_featured': post.is_featured})

    @action(detail=True, methods=['post'])
    def pin(self, request, pk=None):
        if getattr(request.user, 'role', '') not in ('lgu_admin', 'super_admin'):
            raise PermissionDenied("Admin only.")
        post = self.get_object()
        if post.is_pinned:
            post.is_pinned = False
            post.save(update_fields=['is_pinned'])
        else:
            CommunityPost.objects.filter(is_pinned=True).update(is_pinned=False)
            post.is_pinned = True
            post.save(update_fields=['is_pinned'])
        return Response({'is_pinned': post.is_pinned})

    @action(detail=True, methods=['post'], url_path='share', permission_classes=[IsVerifiedOrAdmin])
    def share(self, request, pk=None):
        """Share a public post on my own page, with an optional caption of my own. It shows in the feed and in my My Space."""
        require_allowed(request.user, 'post')
        post = self.get_object()
        original = post.shared_post if post.is_share else post     # a share of a share shares the original
        if original is None or not can_view(request.user, original):
            return Response({'detail': 'This post is no longer available.'}, status=status.HTTP_400_BAD_REQUEST)
        if original.visibility != 'public':
            return Response({'detail': 'Only a public post can be shared.'}, status=status.HTTP_400_BAD_REQUEST)
        caption = (request.data.get('content') or '').strip()
        if len(caption) > MAX_POST_CHARS:
            return Response({'detail': f'Caption too long (max {MAX_POST_CHARS} characters).'}, status=status.HTTP_400_BAD_REQUEST)
        visibility = request.data.get('visibility') or 'public'
        if visibility not in VISIBILITY_LABELS:
            return Response({'detail': 'Choose who can see this.'}, status=status.HTTP_400_BAD_REQUEST)
        tagged, error = self._read_tags(request, visibility)
        if error:
            return error
        shared = CommunityPost.objects.create(author=request.user, content=caption, visibility=visibility, shared_post=original, is_share=True)
        notify.notify_share(original, shared, request.user)
        if tagged:
            shared.tagged.set(tagged)
            for person in tagged:
                notify.notify_tag(shared, person, request.user)
        return Response(self.get_serializer(self.get_queryset().get(pk=shared.pk)).data, status=status.HTTP_201_CREATED)

    def _read_tags(self, request, visibility):
        """The people to tag, checked on the server: (list, None) or (None, the error to answer)."""
        raw = request.data.get('tagged') or []
        bad = lambda msg: (None, Response({'detail': msg}, status=status.HTTP_400_BAD_REQUEST))
        if not isinstance(raw, list) or not all(isinstance(i, int) for i in raw):
            return bad('Choose who to tag from the list.')
        ids = set(raw)
        if not ids:
            return [], None
        require_verified_to_interact(request.user)
        if len(ids) > MAX_TAGS:
            return bad(f'You can tag up to {MAX_TAGS} people.')
        people = list(taggable_people(request.user).filter(pk__in=ids))
        if len(people) != len(ids):
            return bad('Only verified members can be tagged.')
        needed = {'sk': 'sk', 'org_leaders': 'youth_org_leader'}.get(visibility)
        if needed and any(p.youth_type != needed for p in people):
            return bad('Somebody you tagged cannot see this audience. Choose Public, or remove them.')
        return people, None

    @action(detail=False, methods=['get'], url_path='taggable', permission_classes=[permissions.IsAuthenticated])
    def taggable(self, request):
        """Find verified members to tag, by name (at least two letters). Only name, photo and account type are returned."""
        require_verified_to_interact(request.user)
        words = (request.query_params.get('q') or '').split()
        if len(''.join(words)) < 2:
            return Response([])
        qs = taggable_people(request.user)
        for word in words[:4]:
            qs = qs.filter(models.Q(first_name__icontains=word) | models.Q(last_name__icontains=word))
        return Response([{
            'id': u.id, 'name': notify.name_of(u), 'account_type': notify.account_type(u),
            'avatar': request.build_absolute_uri(u.avatar.url) if u.avatar else None,
        } for u in qs.order_by('first_name', 'last_name')[:10]])

    @action(detail=True, methods=['post'], url_path='save', permission_classes=[IsVerifiedOrAdmin])
    def toggle_save(self, request, pk=None):
        """Save the post to read again (private to me), or take it out of my saved posts."""
        post = self.get_object()
        saved, created = SavedPost.objects.get_or_create(user=request.user, post=post)
        if not created:
            saved.delete()
        return Response({'is_saved': created})

    @action(detail=True, methods=['post'], url_path='pin-profile', permission_classes=[IsVerifiedOrAdmin])
    def pin_profile(self, request, pk=None):
        """Pin one of my own posts to the top of my My Space (only one at a time)."""
        post = self.get_object()
        if post.author_id != request.user.id:
            raise PermissionDenied("You can only pin your own posts to your My Space.")
        if post.profile_pinned:
            post.profile_pinned = False
            post.save(update_fields=['profile_pinned'])
        else:
            CommunityPost.objects.filter(author=request.user, profile_pinned=True).update(profile_pinned=False)
            post.profile_pinned = True
            post.save(update_fields=['profile_pinned'])
        return Response({'profile_pinned': post.profile_pinned})

    @action(detail=True, methods=['post'], url_path='privacy', permission_classes=[IsVerifiedOrAdmin])
    def privacy(self, request, pk=None):
        """Choose who can see my post: everyone, only SK officials, or only youth organization leaders."""
        post = self.get_object()
        if post.author_id != request.user.id:
            raise PermissionDenied("You can only change who sees your own posts.")
        visibility = request.data.get('visibility')
        if visibility not in VISIBILITY_LABELS:
            return Response({'detail': 'Choose who can see this.'}, status=status.HTTP_400_BAD_REQUEST)
        post.visibility = visibility
        post.save(update_fields=['visibility'])
        return Response(self.get_serializer(self.get_queryset().get(pk=post.pk)).data)

    @action(detail=True, methods=['get', 'post'], url_path='comments', permission_classes=[IsVerifiedOrAdmin])
    def comments(self, request, pk=None):
        post = self.get_object()
        if request.method == 'GET':
            qs = post.comments.select_related('author', 'post').order_by('created_at')
            blocked = blocked_ids(request.user)
            if blocked:
                # people who blocked each other do not see each other (nor the replies written under one)
                qs = qs.exclude(author_id__in=blocked).exclude(parent__author_id__in=blocked)
            if not self._can_moderate(request.user, post):
                # everybody else never sees hidden comments (or replies written under one)
                qs = qs.filter(is_hidden=False).exclude(parent__is_hidden=True)
            serializer = CommunityCommentSerializer(qs, many=True, context={'request': request})
            return Response(serializer.data)
        if not request.user.is_authenticated:
            raise PermissionDenied("Authentication required.")
        require_verified_to_interact(request.user)
        require_allowed(request.user, 'comment')
        content = (request.data.get('content') or '').strip()
        sticker = (request.data.get('sticker') or '').strip()
        image, video = request.FILES.get('image'), request.FILES.get('video')
        if len([x for x in (sticker, image, video) if x]) > 1:
            return Response({'detail': 'Attach only one thing to a comment: a photo, a video, a GIF or a sticker.'}, status=status.HTTP_400_BAD_REQUEST)
        if sticker:
            # a sticker or a GIF is one of the pack and is sent on its own, without text
            from .stickers import SENDABLE
            if sticker not in SENDABLE:
                return Response({'detail': 'That sticker does not exist.'}, status=status.HTTP_400_BAD_REQUEST)
            content = ''
        elif not (content or image or video):
            return Response({'detail': 'Content is required.'}, status=status.HTTP_400_BAD_REQUEST)
        if len(content) > 1000:
            return Response({'detail': 'Comment too long (max 1000 characters).'}, status=status.HTTP_400_BAD_REQUEST)
        parent = None
        parent_id = request.data.get('parent')
        if parent_id:
            parent = post.comments.exclude(author_id__in=blocked_ids(request.user)).filter(pk=parent_id, is_deleted=False, is_hidden=False).first()
            if parent is None:
                return Response({'detail': 'The comment you are replying to is no longer available.'}, status=status.HTTP_400_BAD_REQUEST)
        if image:
            image = validate_images([image])[0]
        if video:
            check_video(video)
        comment = CommunityComment.objects.create(
            post=post, author=request.user, content=content, sticker=sticker, parent=parent, image=image, video=video)
        if parent is not None:
            notify.notify_reply(post, comment, parent, request.user)
            # the post owner still hears about it, unless they are the one being answered
            if post.author_id != parent.author_id:
                notify.notify_comment(post, comment, request.user)
        else:
            notify.notify_comment(post, comment, request.user)
        serializer = CommunityCommentSerializer(comment, context={'request': request})
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    @action(
        detail=True,
        methods=['delete'],
        url_path=r'comments/(?P<comment_id>[^/.]+)',
        permission_classes=[IsVerifiedOrAdmin],
    )
    def delete_comment(self, request, pk=None, comment_id=None):
        post = self.get_object()
        try:
            comment = post.comments.get(pk=comment_id)
        except CommunityComment.DoesNotExist:
            return Response({'detail': 'Comment not found.'}, status=status.HTTP_404_NOT_FOUND)
        role = getattr(request.user, 'role', '')
        # the writer, the owner of the post (they may remove anything sensitive under their own post), or a LYDO admin
        if comment.author_id != request.user.id and post.author_id != request.user.id and role not in ('lgu_admin', 'super_admin'):
            raise PermissionDenied("You can only delete your own comments or comments on your own post.")
        comment_id = comment.pk
        if comment.replies.exists():
            # keep the thread together: the replies stay under an emptied placeholder
            comment.is_deleted = True
            comment.content = ''
            # the attached file is removed for good as well
            if comment.image:
                comment.image.delete(save=False)
            comment.image, comment.video = None, None
            comment.save(update_fields=['is_deleted', 'content', 'image', 'video'])
        else:
            comment.delete()
        notify.forget_comment(comment_id)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['post'], url_path='report', permission_classes=[IsVerifiedOrAdmin])
    def report_post(self, request, pk=None):
        """Tell LYDO a post should be looked at. {reason, details?}"""
        from .reports import make_report
        return make_report(request, post=self.get_object())

    @action(detail=True, methods=['post'], url_path=r'comments/(?P<comment_id>[^/.]+)/report',
            permission_classes=[IsVerifiedOrAdmin])
    def report_comment(self, request, pk=None, comment_id=None):
        from .reports import make_report
        post = self.get_object()
        comment = post.comments.filter(pk=comment_id, is_deleted=False).first()
        if comment is None:
            return Response({'detail': 'Comment not found.'}, status=status.HTTP_404_NOT_FOUND)
        return make_report(request, post=post, comment=comment)

    @action(detail=True, methods=['post'], url_path=r'comments/(?P<comment_id>[^/.]+)/block',
            permission_classes=[permissions.IsAuthenticated])
    def block_commenter(self, request, pk=None, comment_id=None):
        """Block the writer of a comment I can read. A person is only ever blocked this way, so nobody can look people up by number."""
        post = self.get_object()
        comment = post.comments.select_related('author').filter(pk=comment_id, is_deleted=False).first()
        if comment is None or (comment.is_hidden and not self._can_moderate(request.user, post)):
            return Response({'detail': 'Comment not found.'}, status=status.HTTP_404_NOT_FOUND)
        if not block(request.user, comment.author):
            return Response({'detail': BLOCK_REFUSED}, status=status.HTTP_400_BAD_REQUEST)
        return Response({'blocked': notify.name_of(comment.author)}, status=status.HTTP_201_CREATED)

    @staticmethod
    def _can_moderate(user, post):
        """The post owner and LYDO admins may hide and restore comments on this post."""
        return bool(user and user.is_authenticated) and (
            post.author_id == user.id or getattr(user, 'role', '') in ('lgu_admin', 'super_admin'))

    @action(detail=True, methods=['post'], url_path=r'comments/(?P<comment_id>[^/.]+)/hide',
            permission_classes=[IsVerifiedOrAdmin])
    def hide_comment(self, request, pk=None, comment_id=None):
        return self._set_hidden(request, comment_id, True)

    @action(detail=True, methods=['post'], url_path=r'comments/(?P<comment_id>[^/.]+)/restore',
            permission_classes=[IsVerifiedOrAdmin])
    def restore_comment(self, request, pk=None, comment_id=None):
        return self._set_hidden(request, comment_id, False)

    def _set_hidden(self, request, comment_id, hidden):
        """Hiding keeps the comment in the database; only the post owner or an admin can hide or restore it."""
        from django.utils import timezone
        post = self.get_object()
        if not self._can_moderate(request.user, post):
            raise PermissionDenied('Only the post owner or a LYDO admin can hide comments.')
        comment = post.comments.filter(pk=comment_id).first()
        if comment is None:
            return Response({'detail': 'Comment not found.'}, status=status.HTTP_404_NOT_FOUND)
        if hidden and comment.author_id == request.user.id and post.author_id == request.user.id:
            return Response({'detail': 'You cannot hide your own comment; delete it instead.'}, status=status.HTTP_400_BAD_REQUEST)
        comment.is_hidden = hidden
        comment.hidden_by = request.user if hidden else None
        comment.hidden_at = timezone.now() if hidden else None
        comment.save(update_fields=['is_hidden', 'hidden_by', 'hidden_at'])
        if comment.author_id != request.user.id and getattr(request.user, 'role', '') in ('lgu_admin', 'super_admin'):
            _audit(request, 'community_comment_hidden_by_admin' if hidden else 'community_comment_restored_by_admin', comment=comment)
        return Response(CommunityCommentSerializer(comment, context={'request': request}).data)
