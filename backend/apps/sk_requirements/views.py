from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import filters, status, viewsets
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from apps.accounts.permissions import IsAdminRole
from apps.accounts.uploads import IMAGE_EXTS, check_upload
from rest_framework.exceptions import ValidationError as DRFValidationError

from .models import REQUIREMENT_CHOICES, SKBarangay, SKFeedback, SKMember, SKOfficialSocial, SKPublicActivity, SKRequirement
from .throttles import SKPhotoThrottle
from .feedback_notices import announce as announce_feedback
from .serializers import (
    SKBarangayDetailSerializer,
    SKBarangayListSerializer,
    SKFeedbackSerializer,
    SKMemberAdminSerializer,
    SKRequirementSerializer,
    validate_pdf,
)


# ---------------------------------------------------------------------------
# SKBarangayViewSet
# ---------------------------------------------------------------------------

def can_manage_council_pictures(user, barangay):
    """LYDO admins, or a signed-in SK official of THIS barangay whose identity has been verified.

    SK status is chosen at sign-up, so it is not trusted on its own: the person must also have passed
    ID verification, otherwise anyone could claim to be SK and change the public pictures.
    """
    if not user or not user.is_authenticated:
        return False
    if getattr(user, 'role', '') in ('lgu_admin', 'super_admin'):
        return True
    own = _own_barangay(user)
    if own is None or own.pk != barangay.pk:
        return False
    try:
        return user.id_verification.status == 'approved'
    except Exception:
        return False


def normalize_ph_phone(raw):
    """A Philippine number in one clean form, or None when it is not one.

    Mobile  : 09171234567 / +639171234567 / 0917 123 4567   -> '+63 917 123 4567'
    Landline: area code + number, like (042) 710 1234       -> '(042) 710 1234'  (kept as a local number)
    """
    import re
    digits = re.sub(r'[\s\-().]', '', str(raw))
    if re.search(r'[^0-9+]', digits) or digits.count('+') > 1 or ('+' in digits and not digits.startswith('+')):
        return None
    if digits.startswith('+63'):
        local = '0' + digits[3:]
    elif digits.startswith('63') and len(digits) in (12, 11):
        local = '0' + digits[2:]
    elif digits.startswith('0'):
        local = digits
    else:
        return None
    nums = local[1:]
    if re.fullmatch(r'9\d{9}', nums):  # mobile
        return f'+63 {nums[:3]} {nums[3:6]} {nums[6:]}'
    if re.fullmatch(r'2\d{8}', nums):  # Metro Manila: (02) 1234 5678
        return f'(02) {nums[1:5]} {nums[5:]}'
    if re.fullmatch(r'[3-8]\d{8}', nums):  # provincial: (042) 710 1234
        return f'(0{nums[:2]}) {nums[2:5]} {nums[5:]}'
    return None


def _picture_denied(request, barangay):
    """A helpful 403 explaining WHY the person cannot change the pictures."""
    user = request.user
    if getattr(user, 'youth_type', '') == 'sk':
        own = _own_barangay(user)
        if own is not None and own.pk == barangay.pk:
            return Response(
                {'detail': 'Please verify your identity first (Verify ID) to change the council pictures.', 'code': 'verify_first'},
                status=status.HTTP_403_FORBIDDEN,
            )
    return Response({'detail': 'Only the SK of this barangay or LYDO staff can change these pictures.'}, status=status.HTTP_403_FORBIDDEN)


def _audit_picture(request, barangay, seat, action_name):
    from apps.accounts.models import AuditLog
    from apps.accounts.views import get_client_ip
    AuditLog.objects.create(
        user=request.user, action=action_name, model_name='SKBarangay', object_id=barangay.pk,
        ip_address=get_client_ip(request),
        details={'barangay': barangay.barangay_name, 'seat': seat, 'by': request.user.email},
    )


class SKBarangayViewSet(viewsets.ModelViewSet):
    """
    list/retrieve: public.
    create/update/destroy: admin only.
    compliance_summary: admin only — per-barangay counts of submitted/pending/overdue.
    """

    pagination_class = None
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['barangay_name', 'sk_chairperson']
    ordering_fields = ['barangay_name', 'created_at']
    ordering = ['barangay_name']

    def get_queryset(self):
        qs = SKBarangay.objects.prefetch_related('requirements', 'members', 'socials__activities')
        if not (
            self.request.user.is_authenticated
            and IsAdminRole().has_permission(self.request, self)
        ):
            qs = qs.filter(is_active=True)
        return qs

    def get_serializer_class(self):
        if self.action == 'list':
            return SKBarangayListSerializer
        return SKBarangayDetailSerializer

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        if self.action == 'list':  # the honest state of every requirement of every listed barangay, in a few queries
            from .states import directory_states
            ctx['sk_states'] = directory_states(list(self.filter_queryset(self.get_queryset())))
        return ctx

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [AllowAny()]
        if self.action in ('upload_logo', 'chairperson_photo', 'member_photo', 'official_name', 'contact', 'official_social', 'official_activities', 'group_photo'):
            return [IsAuthenticated()]
        return [IsAuthenticated(), IsAdminRole()]

    # ------------------------------------------------------------------
    # Custom actions
    # ------------------------------------------------------------------

    @action(
        detail=True,
        methods=['post'],
        url_path='upload_logo',
        permission_classes=[IsAuthenticated],
        parser_classes=[MultiPartParser, FormParser],
    )
    def upload_logo(self, request, pk=None):
        barangay = self.get_object()
        is_admin = IsAdminRole().has_permission(request, self)
        user_barangay = getattr(getattr(request.user, 'profile', None), 'barangay', '') or ''
        is_own_sk = (
            getattr(request.user, 'youth_type', '') == 'sk'
            and user_barangay.strip().lower() == barangay.barangay_name.strip().lower()
        )
        if not (is_admin or is_own_sk):
            return Response(
                {'detail': 'You do not have permission to upload a logo for this barangay.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        if 'logo' not in request.FILES:
            return Response({'detail': 'No logo file provided.'}, status=status.HTTP_400_BAD_REQUEST)
        logo_file = request.FILES['logo']
        try:
            check_upload(logo_file, IMAGE_EXTS, 5 * 1024 * 1024, field=None)
        except DRFValidationError as e:
            return Response({'detail': str(e.detail[0])}, status=status.HTTP_400_BAD_REQUEST)
        barangay.logo = logo_file
        barangay.save(update_fields=['logo'])
        logo_url = request.build_absolute_uri(barangay.logo.url) if barangay.logo else None
        return Response({'logo_url': logo_url}, status=status.HTTP_200_OK)

    @action(
        detail=True,
        methods=['post'],
        url_path='chairperson-photo',
        permission_classes=[IsAuthenticated],
        parser_classes=[MultiPartParser, FormParser],
        throttle_classes=[SKPhotoThrottle],
    )
    def chairperson_photo(self, request, pk=None):
        """Set (file in 'photo') or remove (remove=true) the Chairperson's picture. Admin or verified SK of this barangay."""
        barangay = self.get_object()
        if not can_manage_council_pictures(request.user, barangay):
            return _picture_denied(request, barangay)
        if str(request.data.get('remove', '')).lower() in ('1', 'true') and 'photo' not in request.FILES:
            if barangay.chairperson_photo:
                barangay.chairperson_photo.delete(save=False)
                barangay.chairperson_photo = None
                barangay.save(update_fields=['chairperson_photo'])
            _audit_picture(request, barangay, 'chairperson', 'sk_photo_removed')
            return Response({'chairperson_photo_url': None})
        if 'photo' not in request.FILES:
            return Response({'detail': 'No photo provided.'}, status=status.HTTP_400_BAD_REQUEST)
        photo = request.FILES['photo']
        try:
            check_upload(photo, IMAGE_EXTS, 5 * 1024 * 1024, field=None)
        except DRFValidationError as e:
            return Response({'detail': str(e.detail[0])}, status=status.HTTP_400_BAD_REQUEST)
        old = barangay.chairperson_photo.name if barangay.chairperson_photo else None
        barangay.chairperson_photo = photo
        barangay.save(update_fields=['chairperson_photo'])
        if old and old != barangay.chairperson_photo.name:
            barangay.chairperson_photo.storage.delete(old)
        _audit_picture(request, barangay, 'chairperson', 'sk_photo_changed')
        return Response({'chairperson_photo_url': request.build_absolute_uri(barangay.chairperson_photo.url)})

    @action(
        detail=True,
        methods=['post'],
        url_path='group-photo',
        permission_classes=[IsAuthenticated],
        parser_classes=[MultiPartParser, FormParser],
        throttle_classes=[SKPhotoThrottle],
    )
    def group_photo(self, request, pk=None):
        """Replace (file in 'photo') or remove (remove=true) the council group picture. Admin or verified SK of this barangay."""
        barangay = self.get_object()
        if not can_manage_council_pictures(request.user, barangay):
            return _picture_denied(request, barangay)
        if str(request.data.get('remove', '')).lower() in ('1', 'true') and 'photo' not in request.FILES:
            if barangay.group_photo:
                barangay.group_photo.delete(save=False)
                barangay.group_photo = None
                barangay.save(update_fields=['group_photo'])
            _audit_picture(request, barangay, 'group', 'sk_photo_removed')
            return Response({'group_photo_url': None})
        if 'photo' not in request.FILES:
            return Response({'detail': 'No photo provided.'}, status=status.HTTP_400_BAD_REQUEST)
        photo = request.FILES['photo']
        try:
            check_upload(photo, IMAGE_EXTS, 8 * 1024 * 1024, field=None)
        except DRFValidationError as e:
            return Response({'detail': str(e.detail[0])}, status=status.HTTP_400_BAD_REQUEST)
        old = barangay.group_photo.name if barangay.group_photo else None
        barangay.group_photo = photo
        barangay.save(update_fields=['group_photo'])
        if old and old != barangay.group_photo.name:
            barangay.group_photo.storage.delete(old)
        _audit_picture(request, barangay, 'group', 'sk_photo_changed')
        return Response({'group_photo_url': request.build_absolute_uri(barangay.group_photo.url)})

    @action(
        detail=True,
        methods=['post'],
        url_path='member-photo',
        permission_classes=[IsAuthenticated],
        parser_classes=[MultiPartParser, FormParser],
        throttle_classes=[SKPhotoThrottle],
    )
    def member_photo(self, request, pk=None):
        """Set (file in 'photo') or remove (remove=true) the picture of one council member of THIS barangay."""
        barangay = self.get_object()
        if not can_manage_council_pictures(request.user, barangay):
            return _picture_denied(request, barangay)
        member = get_object_or_404(SKMember, pk=request.data.get('member') or 0, barangay=barangay)  # never another barangay's member
        if str(request.data.get('remove', '')).lower() in ('1', 'true') and 'photo' not in request.FILES:
            if member.photo:
                member.photo.storage.delete(member.photo.name)
                member.photo = None
                member.save(update_fields=['photo'])
            _audit_picture(request, barangay, f'{member.position}:{member.name}', 'sk_photo_removed')
            return Response({'id': member.id, 'photo_url': None})
        if 'photo' not in request.FILES:
            return Response({'detail': 'No photo provided.'}, status=status.HTTP_400_BAD_REQUEST)
        photo = request.FILES['photo']
        try:
            check_upload(photo, IMAGE_EXTS, 5 * 1024 * 1024, field=None)
        except DRFValidationError as e:
            return Response({'detail': str(e.detail[0])}, status=status.HTTP_400_BAD_REQUEST)
        old = member.photo.name if member.photo else None
        member.photo = photo
        member.save(update_fields=['photo'])
        if old and old != member.photo.name:
            member.photo.storage.delete(old)
        _audit_picture(request, barangay, f'{member.position}:{member.name}', 'sk_photo_changed')
        return Response({'id': member.id, 'photo_url': request.build_absolute_uri(member.photo.url)})

    @action(
        detail=True,
        methods=['post'],
        url_path='official-name',
        permission_classes=[IsAuthenticated],
        throttle_classes=[SKPhotoThrottle],
    )
    def official_name(self, request, pk=None):
        """Change the name of the Chairperson (member omitted) or of one council member. Verified SK of this barangay (or admin)."""
        import bleach
        barangay = self.get_object()
        if not can_manage_council_pictures(request.user, barangay):
            return _picture_denied(request, barangay)
        name = bleach.clean(str(request.data.get('name', '')), tags=[], strip=True).strip()
        if not name or len(name) > 200:
            return Response({'detail': 'Please enter a name (up to 200 characters).'}, status=status.HTTP_400_BAD_REQUEST)
        member_id = request.data.get('member')
        if member_id:
            member = get_object_or_404(SKMember, pk=member_id, barangay=barangay)
            member.name = name
            member.save(update_fields=['name'])
            _audit_picture(request, barangay, f'{member.position}:{name}', 'sk_name_changed')
            return Response({'id': member.id, 'name': name})
        barangay.sk_chairperson = name
        barangay.save(update_fields=['sk_chairperson'])
        _audit_picture(request, barangay, f'chairperson:{name}', 'sk_name_changed')
        return Response({'sk_chairperson': name})

    @action(
        detail=True,
        methods=['post'],
        url_path='contact',
        permission_classes=[IsAuthenticated],
        throttle_classes=[SKPhotoThrottle],
    )
    def contact(self, request, pk=None):
        """Change the public email, phone number and Facebook page of the barangay's SK. Verified SK of this barangay (or admin). Blank clears it."""
        import re
        from django.core.exceptions import ValidationError as DjangoValidationError
        from django.core.validators import validate_email
        barangay = self.get_object()
        if not can_manage_council_pictures(request.user, barangay):
            return _picture_denied(request, barangay)
        fields = []
        if 'contact_email' in request.data:
            email = str(request.data.get('contact_email') or '').strip()
            if email:
                try:
                    validate_email(email)
                except DjangoValidationError:
                    return Response({'detail': 'Please enter a valid email address.'}, status=status.HTTP_400_BAD_REQUEST)
            barangay.contact_email = email
            fields.append('contact_email')
        if 'contact_phone' in request.data:
            phone = str(request.data.get('contact_phone') or '').strip()
            if phone:
                phone = normalize_ph_phone(phone)
                if phone is None:
                    return Response(
                        {'detail': 'Please enter a Philippine number, like +63 917 123 4567 or 0917 123 4567 (mobile), or a landline with its area code, like (042) 710 1234.'},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
            barangay.contact_phone = phone
            fields.append('contact_phone')
        if 'facebook_url' in request.data:
            from urllib.parse import urlparse
            link = str(request.data.get('facebook_url') or '').strip()
            if link:
                if not re.match(r'^https?://', link, re.I):
                    link = 'https://' + link
                host = (urlparse(link).hostname or '').lower()
                allowed = ('facebook.com', 'fb.com', 'fb.me', 'm.me')
                if len(link) > 200 or not any(host == h or host.endswith('.' + h) for h in allowed):
                    return Response({'detail': 'Please enter the link of a Facebook page, like https://www.facebook.com/your-sk-page.'}, status=status.HTTP_400_BAD_REQUEST)
            barangay.facebook_url = link
            fields.append('facebook_url')
        if 'address' in request.data:
            import bleach
            address = bleach.clean(str(request.data.get('address') or ''), tags=[], strip=True).strip()
            if len(address) > 255:
                return Response({'detail': 'The address is too long (up to 255 characters).'}, status=status.HTTP_400_BAD_REQUEST)
            barangay.address = address
            fields.append('address')
        if not fields:
            return Response({'detail': 'Nothing to change.'}, status=status.HTTP_400_BAD_REQUEST)
        barangay.save(update_fields=fields)
        _audit_picture(request, barangay, 'contact', 'sk_contact_changed')
        return Response({'contact_email': barangay.contact_email, 'contact_phone': barangay.contact_phone, 'facebook_url': barangay.facebook_url, 'address': barangay.address})

    # ------------------------------------------------------------------
    # Facebook links, public contact and public activities of ONE official
    # ------------------------------------------------------------------

    def _seat(self, request, barangay):
        """The (member, name) the request is about: a member of THIS barangay, or the Chairperson when `member` is omitted."""
        member_id = request.data.get('member')
        if member_id:
            member = get_object_or_404(SKMember, pk=member_id, barangay=barangay)
            return member, member.name
        return None, barangay.sk_chairperson

    def _social_for(self, barangay, member, name, create=False):
        if member is not None:
            social = SKOfficialSocial.objects.filter(member=member).first()
        else:
            social = SKOfficialSocial.objects.filter(barangay=barangay, is_chairperson=True).first()
            if social and ' '.join(social.official_name.lower().split()) != ' '.join((name or '').lower().split()):
                social.delete()  # written for a previous chairperson: never reused
                social = None
        if social is None and create:
            social = SKOfficialSocial(barangay=barangay, member=member, is_chairperson=member is None, official_name=name)
        return social

    @action(detail=True, methods=['post'], url_path='official-social', permission_classes=[IsAuthenticated], throttle_classes=[SKPhotoThrottle])
    def official_social(self, request, pk=None):
        """Save the Facebook links, public contact, introduction and visibility of one official. LYDO admins, or the verified SK of this barangay.
        A field sent empty is removed. Links are checked as text; Facebook is never contacted."""
        from . import social as rules
        barangay = self.get_object()
        if not can_manage_council_pictures(request.user, barangay):
            return _picture_denied(request, barangay)
        member, name = self._seat(request, barangay)
        if not (name or '').strip():
            return Response({'detail': 'Add the name of the official first.'}, status=status.HTTP_400_BAD_REQUEST)
        data = request.data
        errors, clean = {}, {}
        checks = {
            'facebook_profile_url': lambda v: rules.clean_facebook_url(v, 'Facebook profile'),
            'facebook_page_url': lambda v: rules.clean_facebook_url(v, 'Facebook page'),
            'messenger_url': rules.clean_messenger_url,
            'public_email': rules.clean_email,
            'public_contact_number': rules.clean_phone,
            'public_bio': lambda v: rules.clean_text(v, 500),
        }
        for field, fn in checks.items():
            if field in data:
                try:
                    clean[field] = fn(data.get(field))
                except DRFValidationError as e:
                    errors[field] = str(e.detail[0])
        if errors:
            return Response({'detail': next(iter(errors.values())), 'errors': errors}, status=status.HTTP_400_BAD_REQUEST)
        social = self._social_for(barangay, member, name, create=True)
        for field, value in clean.items():
            setattr(social, field, value)
        if 'social_links_visibility' in data:
            social.social_links_visibility = str(data.get('social_links_visibility')).lower() in ('1', 'true', 'yes')
        social.official_name, social.updated_by = name, request.user
        social.save()
        _audit_picture(request, barangay, f'{"member:" + str(member.pk) if member else "chairperson"}:{name}', 'sk_social_saved')
        from .social import public_social
        return Response({'social': public_social(social, full=True)})

    @action(detail=True, methods=['post', 'delete'], url_path='official-activities', permission_classes=[IsAuthenticated], throttle_classes=[SKPhotoThrottle])
    def official_activities(self, request, pk=None):
        """POST: add a public activity (title + link to a public Facebook post). DELETE with `id`: remove one."""
        from . import social as rules
        from .social import public_social
        barangay = self.get_object()
        if not can_manage_council_pictures(request.user, barangay):
            return _picture_denied(request, barangay)
        member, name = self._seat(request, barangay)
        social = self._social_for(barangay, member, name)
        if request.method == 'DELETE':
            if social is not None:
                SKPublicActivity.objects.filter(pk=request.data.get('id') or 0, social=social).delete()
                _audit_picture(request, barangay, f'activity:{name}', 'sk_activity_removed')
            return Response({'social': public_social(social, full=True)})
        if social is None:
            return Response({'detail': 'Save the official\'s social links first, then add activities.'}, status=status.HTTP_400_BAD_REQUEST)
        if social.activities.count() >= 20:
            return Response({'detail': 'You can list up to 20 activities. Remove an old one first.'}, status=status.HTTP_400_BAD_REQUEST)
        title = rules.clean_text(request.data.get('title'), 160)
        if len(title) < 3:
            return Response({'detail': 'Give the activity a title.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            url = rules.clean_facebook_url(request.data.get('facebook_post_url'), 'Facebook post', allow_post_hosts=True)
        except DRFValidationError as e:
            return Response({'detail': str(e.detail[0])}, status=status.HTTP_400_BAD_REQUEST)
        if not url:
            return Response({'detail': 'Paste the link of the public Facebook post.'}, status=status.HTTP_400_BAD_REQUEST)
        date = request.data.get('activity_date') or None
        if date:
            from django.utils.dateparse import parse_date
            date = parse_date(str(date))
            if date is None:
                return Response({'detail': 'The date is not valid.'}, status=status.HTTP_400_BAD_REQUEST)
        SKPublicActivity.objects.create(social=social, title=title, description=rules.clean_text(request.data.get('description'), 500),
                                        facebook_post_url=url, activity_date=date)
        _audit_picture(request, barangay, f'activity:{name}', 'sk_activity_added')
        social = self._social_for(barangay, member, name)
        return Response({'social': public_social(social, full=True)}, status=status.HTTP_201_CREATED)

    @action(
        detail=False,
        methods=['get'],
        url_path='compliance_summary',
        permission_classes=[IsAuthenticated, IsAdminRole],
    )
    def compliance_summary(self, request):
        """
        Returns a list of all barangays with counts of submitted / pending / overdue
        requirements.
        """
        from .states import counts_of, directory_states
        barangays = list(SKBarangay.objects.order_by('barangay_name'))
        states = directory_states(barangays)
        data = []
        for b in barangays:
            c = counts_of(states[b.id])
            data.append({'id': b.id, 'barangay_name': b.barangay_name, 'sk_chairperson': b.sk_chairperson,
                         'total': c['total'], 'submitted': c['submitted'], 'pending': c['pending'], 'overdue': c['overdue']})
        return Response(data, status=status.HTTP_200_OK)


# ---------------------------------------------------------------------------
# SKRequirementViewSet
# ---------------------------------------------------------------------------

def _own_barangay(user):
    """The SKBarangay an SK official belongs to (from their profile), or None."""
    if getattr(user, 'youth_type', '') != 'sk':
        return None
    name = (getattr(getattr(user, 'profile', None), 'barangay', '') or '').strip()
    if not name:
        return None
    return SKBarangay.objects.filter(barangay_name__iexact=name).first()


def _ensure_requirements(barangay):
    """Make sure a barangay has one row per standard requirement (idempotent)."""
    have = set(barangay.requirements.values_list('requirement_type', flat=True))
    missing = [code for code, _ in REQUIREMENT_CHOICES if code not in have]
    if missing:
        SKRequirement.objects.bulk_create(
            [SKRequirement(barangay=barangay, requirement_type=c) for c in missing]
        )


class SKRequirementViewSet(viewsets.ModelViewSet):
    """
    All actions: admin only.
    Supports filter by barangay, status, requirement_type.
    mark_submitted: sets status=submitted and records submitted_at.
    """

    serializer_class = SKRequirementSerializer
    filter_backends = [filters.OrderingFilter]
    ordering_fields = ['barangay', 'requirement_type', 'status', 'due_date', 'submitted_at']
    ordering = ['barangay', 'requirement_type']

    def get_queryset(self):
        qs = SKRequirement.objects.select_related('barangay', 'reviewed_by')

        barangay = self.request.query_params.get('barangay')
        req_status = self.request.query_params.get('status')
        requirement_type = self.request.query_params.get('requirement_type')

        if barangay:
            qs = qs.filter(barangay_id=barangay)
        if req_status:
            qs = qs.filter(status=req_status)
        if requirement_type:
            qs = qs.filter(requirement_type=requirement_type)

        # Auto-mark overdue: pending items whose due_date has passed
        today = timezone.now().date()
        qs.filter(status='pending', due_date__lt=today).update(status='overdue')

        return qs

    def get_permissions(self):
        # SK officials may read and upload their OWN barangay's checklist; the rest is admin only.
        if self.action in ('mine', 'upload', 'file', 'discard_draft', 'withdraw'):
            return [IsAuthenticated()]
        return [IsAuthenticated(), IsAdminRole()]

    @action(detail=False, methods=['get'], url_path='mine')
    def mine(self, request):
        """GET /sk-requirements/requirements/mine/: the signed-in SK official's checklist."""
        barangay = _own_barangay(request.user)
        if barangay is None:
            return Response(
                {'detail': 'This page is for SK officials whose profile has a barangay with an SK council.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        _ensure_requirements(barangay)
        from .states import counts_of, directory_states
        rows = directory_states([barangay])[barangay.id]
        reqs = {r.id: r for r in barangay.requirements.all()}
        items = []
        for r in rows:
            req = reqs.get(r['id'])
            items.append({
                'id': r['id'], 'type': r['key'], 'label': r['label'], 'status': r['status'], 'detail': r['detail'],
                'submitted_at': r['submitted_at'], 'due_date': r['due_date'], 'monitored': r['monitored'],
                'remarks': r['remarks'], 'sk_remarks': req.sk_remarks if req else '',
                'description': r['description'], 'instructions': r['instructions'],
                'period_year': r['period_year'], 'period_label': r['period_label'],
                'has_file': bool(req and req.file),
                # RCB and MIL are submitted per quarter or month in SK Compliance; the other documents can be submitted here
                'can_submit': r['key'] not in ('quarterly_cash', 'monthly_pr') and r['status'] in ('not_submitted', 'overdue', 'returned', 'draft'),
            })
        c = counts_of(rows)
        return Response({
            'barangay': {'id': barangay.id, 'name': barangay.barangay_name},
            'summary': {'completed': c['submitted'], 'awaiting': sum(1 for i in items if i['status'] == 'submitted'),
                        'returned': sum(1 for i in items if i['status'] == 'returned'), 'overdue': c['overdue'], 'total': c['total'],
                        'drafts': sum(1 for i in items if i['status'] == 'draft'),
                        'not_submitted': sum(1 for i in items if i['status'] in ('not_submitted', 'overdue'))},
            'requirements': items,
        })

    @action(
        detail=True,
        methods=['post'],
        url_path='upload',
        parser_classes=[MultiPartParser, FormParser, JSONParser],
    )
    def upload(self, request, pk=None):
        """POST /sk-requirements/requirements/<id>/upload/: an SK official submits (or, after LYDO returned it, resubmits) a document.
        An upload is never "done": it waits for LYDO. A document under review or already verified is not silently replaced."""
        from apps.accounts.models import AuditLog
        from apps.accounts.uploads import DOC_EXTS
        from apps.accounts.views import get_client_ip
        from .states import MONITORED, directory_states
        import bleach
        barangay = _own_barangay(request.user)
        req = get_object_or_404(SKRequirement, pk=pk)
        if barangay is None or req.barangay_id != barangay.id:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        if req.requirement_type in ('quarterly_cash', 'monthly_pr'):
            return Response({'detail': 'The RCB and the MIL are submitted for each quarter or month in SK Compliance.'}, status=status.HTTP_400_BAD_REQUEST)
        state = next(r['status'] for r in directory_states([barangay])[barangay.id] if r['key'] == req.requirement_type)
        if state == 'submitted':
            return Response({'detail': 'This document is already waiting for LYDO. Wait for the review, or ask LYDO to return it.'}, status=status.HTTP_409_CONFLICT)
        if state == 'verified' and req.requirement_type not in MONITORED:
            # the plain documents are locked once verified. CBYDP, ABYIP and the Annual Budget may be replaced by a NEW version, which
            # goes through verification again while the verified and published one stays untouched (see SK Compliance Monitoring).
            return Response({'detail': 'LYDO already verified this document. To change it, ask LYDO to reopen it.'}, status=status.HTTP_409_CONFLICT)
        file = request.FILES.get('file')
        draft = str(request.data.get('action', 'submit')).lower() == 'draft'
        try:
            year_raw = request.data.get('period_year')
            period_year = int(year_raw) if year_raw not in (None, '') else None
        except (TypeError, ValueError):
            return Response({'detail': 'The reporting year is not valid.'}, status=status.HTTP_400_BAD_REQUEST)
        if period_year is not None and not 2020 <= period_year <= timezone.localdate().year + 1:
            return Response({'detail': 'The reporting year is not valid.'}, status=status.HTTP_400_BAD_REQUEST)
        period_label = bleach.clean(str(request.data.get('period_label', '')), tags=[], strip=True).strip()[:120]
        remarks = bleach.clean(str(request.data.get('remarks', '')), tags=[], strip=True).strip()[:500]
        if file:
            try:
                if req.requirement_type in MONITORED:
                    validate_pdf(file)  # these go to the public FPDPB once verified and published: PDF only
                else:
                    check_upload(file, DOC_EXTS | IMAGE_EXTS, 10 * 1024 * 1024, field=None)
            except DRFValidationError as exc:
                return Response({'file': exc.detail}, status=status.HTTP_400_BAD_REQUEST)
        if draft:
            # a draft keeps the details and the file, counts for nothing, and can be edited or deleted
            if not (file or req.file or remarks or period_year or period_label):
                return Response({'detail': 'Add something to save: a file, the period or your remarks.'}, status=status.HTTP_400_BAD_REQUEST)
            if file:
                req.file = file
            req.status = 'draft'
            req.period_year, req.period_label, req.sk_remarks = period_year, period_label, remarks
            req.save()
            AuditLog.objects.create(user=request.user, action='sk_requirement_draft_saved', model_name='SKRequirement', object_id=req.pk,
                                    ip_address=get_client_ip(request), details={'barangay': barangay.barangay_name, 'requirement': req.requirement_type})
            return Response({'id': req.id, 'status': 'draft'})
        if not file and not (state == 'draft' and req.file):
            return Response({'file': ['Please choose the file to submit.']}, status=status.HTTP_400_BAD_REQUEST)
        if state == 'returned' and not file:
            return Response({'file': ['Choose the corrected file to resubmit.']}, status=status.HTTP_400_BAD_REQUEST)
        old = {'file': req.file.name if req.file else None, 'remarks_from_lydo': req.review_remarks, 'status': req.status}
        # the earlier file stays in storage (history); it is only no longer the current one
        if file:
            req.file = file
        req.status = 'submitted'
        req.submitted_at = timezone.now()
        req.reviewed_by, req.reviewed_at, req.review_remarks = None, None, ''
        req.sk_remarks = remarks
        req.period_year, req.period_label = period_year, period_label
        req.save()  # the ledger signal fingerprints the submitted file
        AuditLog.objects.create(
            user=request.user, action='sk_requirement_submitted', model_name='SKRequirement', object_id=req.pk,
            ip_address=get_client_ip(request),
            details={'barangay': barangay.barangay_name, 'requirement': req.requirement_type, 'file': req.file.name, 'replaced': old},
        )
        from apps.compliance.sk_compliance import notify_requirement_submission, record_requirement_submission
        if req.requirement_type in MONITORED:
            record_requirement_submission(req, request.user)  # SK Compliance Monitoring: index this exact file for verification
        else:
            notify_requirement_submission(req, request.user)
        return Response({'id': req.id, 'status': req.status, 'submitted_at': req.submitted_at})

    @action(detail=True, methods=['post'], url_path='discard-draft')
    def discard_draft(self, request, pk=None):
        """The SK deletes an unfinished draft (the file of a draft only; nothing that was submitted is touched)."""
        from apps.accounts.models import AuditLog
        from apps.accounts.views import get_client_ip
        barangay = _own_barangay(request.user)
        req = get_object_or_404(SKRequirement, pk=pk)
        if barangay is None or req.barangay_id != barangay.id:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        if req.status != 'draft':
            return Response({'detail': 'Only a draft can be deleted.'}, status=status.HTTP_400_BAD_REQUEST)
        if req.file:
            req.file.delete(save=False)
        req.file = None
        req.status, req.sk_remarks, req.period_year, req.period_label = 'pending', '', None, ''
        req.save()
        AuditLog.objects.create(user=request.user, action='sk_requirement_draft_discarded', model_name='SKRequirement', object_id=req.pk,
                                ip_address=get_client_ip(request), details={'barangay': barangay.barangay_name, 'requirement': req.requirement_type})
        return Response({'id': req.id, 'status': 'not_submitted'})

    @action(detail=True, methods=['post'], url_path='withdraw')
    def withdraw(self, request, pk=None):
        """The SK takes back a document that is waiting for LYDO. It goes back to a draft (the file is kept, so it can be replaced or deleted).
        A document LYDO already verified is not withdrawn this way: the SK asks LYDO to reopen it."""
        from apps.accounts.models import AuditLog
        from apps.accounts.views import get_client_ip
        from apps.compliance.models import SKComplianceRecord
        from apps.compliance.sk_compliance import admin_users, notify
        from .states import MONITORED, directory_states
        barangay = _own_barangay(request.user)
        req = get_object_or_404(SKRequirement, pk=pk)
        if barangay is None or req.barangay_id != barangay.id:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        state = next(r['status'] for r in directory_states([barangay])[barangay.id] if r['key'] == req.requirement_type)
        if state != 'submitted':
            return Response({'detail': 'Only a document that is waiting for LYDO can be withdrawn.'}, status=status.HTTP_409_CONFLICT)
        if req.requirement_type in MONITORED:
            # the copy that was sent to SK Compliance Monitoring goes too (only what was not yet verified)
            for rec in SKComplianceRecord.objects.filter(requirement=req, status__in=('submitted', 'under_verification')):
                rec.delete()
        req.status = 'draft'
        req.save(update_fields=['status'])
        AuditLog.objects.create(user=request.user, action='sk_requirement_withdrawn', model_name='SKRequirement', object_id=req.pk,
                                ip_address=get_client_ip(request), details={'barangay': barangay.barangay_name, 'requirement': req.requirement_type})
        notify(admin_users(), 'An SK withdrew a document',
               f'{barangay.barangay_name} withdrew {req.get_requirement_type_display()}. It is no longer waiting for review.', '/admin/sk-compliance?tab=queue')
        return Response({'id': req.id, 'status': 'draft'})

    @action(detail=True, methods=['get'], url_path='file')
    def file(self, request, pk=None):
        """The submitted document: LYDO staff, or the SK of that barangay only."""
        from apps.accounts.uploads import private_file_response
        req = get_object_or_404(SKRequirement, pk=pk)
        if not IsAdminRole().has_permission(request, self):
            own = _own_barangay(request.user)
            if own is None or own.pk != req.barangay_id:
                return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        return private_file_response(req.file)

    @action(detail=False, methods=['get'], url_path='awaiting', permission_classes=[IsAuthenticated, IsAdminRole])
    def awaiting(self, request):
        """Documents the SK submitted that LYDO has not reviewed yet (the five documents reviewed on the requirement itself)."""
        from .states import MONITORED, other_state
        today = timezone.localdate()
        out = []
        for r in SKRequirement.objects.exclude(requirement_type__in=MONITORED).exclude(file='').exclude(file__isnull=True).select_related('barangay'):
            if other_state(r, today) == 'submitted':
                out.append({'id': r.id, 'barangay': r.barangay.barangay_name, 'barangay_id': r.barangay_id, 'label': r.get_requirement_type_display(),
                            'submitted_at': r.submitted_at, 'sk_remarks': r.sk_remarks, 'filename': r.file.name.rsplit('/', 1)[-1]})
        out.sort(key=lambda x: x['submitted_at'] or timezone.now())
        return Response(out)

    @action(detail=True, methods=['post'], url_path='review', permission_classes=[IsAuthenticated, IsAdminRole])
    def review(self, request, pk=None):
        """LYDO approves a submitted document, or returns it with remarks the SK can read. Never automatic."""
        from apps.accounts.models import AuditLog
        from apps.accounts.views import get_client_ip
        from apps.compliance.sk_compliance import notify, sk_users_of
        from .states import MONITORED, other_state
        import bleach
        req = get_object_or_404(SKRequirement, pk=pk)
        if req.requirement_type in MONITORED:
            return Response({'detail': 'This document is verified in SK Compliance Monitoring.'}, status=status.HTTP_400_BAD_REQUEST)
        if other_state(req, timezone.localdate()) != 'submitted':
            return Response({'detail': 'There is no submitted document waiting for review.'}, status=status.HTTP_400_BAD_REQUEST)
        decision = request.data.get('decision')
        remarks = bleach.clean(str(request.data.get('remarks', '')), tags=[], strip=True).strip()[:1000]
        if decision not in ('approve', 'return'):
            return Response({'detail': 'Choose approve or return.'}, status=status.HTTP_400_BAD_REQUEST)
        if decision == 'return' and len(remarks) < 5:
            return Response({'detail': 'Write what must be corrected, so the SK knows what to fix.'}, status=status.HTTP_400_BAD_REQUEST)
        previous = req.status
        req.reviewed_by, req.reviewed_at, req.review_remarks = request.user, timezone.now(), remarks
        if decision == 'return':
            req.status = 'pending'
        req.save()
        AuditLog.objects.create(
            user=request.user, action='sk_requirement_approved' if decision == 'approve' else 'sk_requirement_returned',
            model_name='SKRequirement', object_id=req.pk, ip_address=get_client_ip(request),
            details={'barangay': req.barangay.barangay_name, 'requirement': req.requirement_type, 'from': previous, 'remarks': remarks, 'file': req.file.name if req.file else None},
        )
        label = req.get_requirement_type_display()
        if decision == 'approve':
            notify(sk_users_of(req.barangay), 'Document verified', f'LYDO verified your {label}.' + (f' {remarks}' if remarks else ''), '/sk-requirements')
        else:
            notify(sk_users_of(req.barangay), 'Document returned for correction', f'LYDO returned your {label}. {remarks}', '/sk-requirements')
        return Response({'id': req.id, 'decision': decision})

    def perform_update(self, serializer):
        instance = self.get_object()
        new_status = serializer.validated_data.get('status', instance.status)
        submitted_at = instance.submitted_at
        if new_status == 'submitted' and instance.status != 'submitted':
            submitted_at = timezone.now()
        serializer.save(submitted_at=submitted_at)

    # ------------------------------------------------------------------
    # Custom actions
    # ------------------------------------------------------------------

    @action(
        detail=True,
        methods=['post'],
        url_path='mark_submitted',
        permission_classes=[IsAuthenticated, IsAdminRole],
        parser_classes=[MultiPartParser, FormParser, JSONParser],
    )
    def mark_submitted(self, request, pk=None):
        """Mark a requirement as submitted; optionally attach a PDF file."""
        requirement = self.get_object()
        if requirement.status == 'submitted':
            return Response(
                {'detail': 'Requirement is already marked as submitted.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        requirement.status = 'submitted'
        requirement.submitted_at = timezone.now()
        requirement.reviewed_by = request.user
        requirement.reviewed_at = timezone.now()
        update_fields = ['status', 'submitted_at', 'reviewed_by', 'reviewed_at', 'updated_at']
        if 'file' in request.FILES:
            requirement.file = request.FILES['file']
            update_fields.append('file')
        notes = request.data.get('notes', '').strip()
        if notes:
            requirement.notes = notes
            update_fields.append('notes')
        requirement.save(update_fields=update_fields)
        if 'file' in update_fields:
            from apps.compliance.sk_compliance import record_requirement_submission
            record_requirement_submission(requirement, request.user)  # index the stored file for verification
        # Send notification to SK officers/admins for this barangay
        from apps.accounts.models import User
        from apps.notifications.models import Notification
        try:
            sk_user = User.objects.filter(
                barangay__iexact=requirement.barangay.barangay_name,
                role__in=['lgu_admin', 'super_admin'],
            ).first()
            if sk_user:
                Notification.objects.create(
                    user=sk_user,
                    title=f'Requirement Recorded: {requirement.get_requirement_type_display()}',
                    message=f'Your barangay\'s {requirement.get_requirement_type_display()} has been marked as submitted by LYDO admin.',
                    notification_type='system',
                )
        except Exception:
            pass
        serializer = SKRequirementSerializer(requirement, context={'request': request})
        return Response(serializer.data, status=status.HTTP_200_OK)

    @action(
        detail=True,
        methods=['patch'],
        url_path='set_due_date',
        permission_classes=[IsAuthenticated, IsAdminRole],
    )
    def set_due_date(self, request, pk=None):
        """Set or update the due date for a requirement."""
        requirement = self.get_object()
        due_date = request.data.get('due_date')
        if not due_date:
            return Response({'detail': 'due_date is required.'}, status=status.HTTP_400_BAD_REQUEST)
        requirement.due_date = due_date
        # Re-evaluate status based on new due date
        today = timezone.now().date()
        from datetime import date as date_type
        try:
            parsed = date_type.fromisoformat(str(due_date))
            if requirement.status == 'overdue' and parsed >= today:
                requirement.status = 'pending'
            elif requirement.status == 'pending' and parsed < today:
                requirement.status = 'overdue'
        except Exception:
            pass
        requirement.save(update_fields=['due_date', 'status', 'updated_at'])
        serializer = SKRequirementSerializer(requirement, context={'request': request})
        return Response(serializer.data)

    @action(
        detail=False,
        methods=['post'],
        url_path='bulk_create_for_barangay',
        permission_classes=[IsAuthenticated, IsAdminRole],
    )
    def bulk_create_for_barangay(self, request):
        """Create all standard requirement records for a barangay (idempotent)."""
        from .models import REQUIREMENT_CHOICES
        barangay_id = request.data.get('barangay_id')
        if not barangay_id:
            return Response({'detail': 'barangay_id required.'}, status=status.HTTP_400_BAD_REQUEST)
        barangay = get_object_or_404(SKBarangay, pk=barangay_id)
        created_count = 0
        for key, _ in REQUIREMENT_CHOICES:
            _, created = SKRequirement.objects.get_or_create(
                barangay=barangay,
                requirement_type=key,
                defaults={'status': 'pending'},
            )
            if created:
                created_count += 1
        return Response({'created': created_count, 'barangay': barangay.barangay_name})


# ---------------------------------------------------------------------------
# SKFeedbackViewSet
# ---------------------------------------------------------------------------

def _is_sk_user(user):
    return getattr(user, 'youth_type', '') == 'sk'


class SKFeedbackViewSet(viewsets.ModelViewSet):
    """
    POST   /sk-requirements/feedback/        — verified youth submits feedback to their own barangay SK
    GET    /sk-requirements/feedback/        — admin: all feedback (?barangay=id); SK: own barangay only
    PATCH  /sk-requirements/feedback/<id>/  — admin or SK (own barangay): update status
    """

    serializer_class = SKFeedbackSerializer
    http_method_names = ['get', 'post', 'patch', 'head', 'options']
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get_permissions(self):
        if self.action == 'create':
            return [IsAuthenticated()]
        # list / partial_update: admin OR SK user (queryset scoping enforces barangay)
        return [IsAuthenticated()]

    def _user_is_admin(self):
        return IsAdminRole().has_permission(self.request, self)

    def get_queryset(self):
        user = self.request.user
        qs = SKFeedback.objects.select_related('barangay', 'submitted_by')

        if self._user_is_admin():
            barangay_id = self.request.query_params.get('barangay')
            if barangay_id and barangay_id.isdigit():
                qs = qs.filter(barangay_id=barangay_id)
            return self._filtered(qs) if self.action == 'list' else qs

        if _is_sk_user(user):
            user_barangay = (getattr(getattr(user, 'profile', None), 'barangay', '') or '').strip()
            qs = qs.filter(barangay__barangay_name__iexact=user_barangay)
            return self._filtered(qs) if self.action == 'list' else qs

        # regular youth: no access to list
        return qs.none()

    def _filtered(self, qs):
        """The filters of the list. Searching or filtering never finds out who wrote an anonymous message."""
        p = self.request.query_params
        if p.get('category'):
            qs = qs.filter(category=p['category'])
        if p.get('status'):
            qs = qs.filter(status=p['status'])
        account = p.get('account')
        if account:
            qs = qs.filter(is_anonymous=False, submitted_by__role='youth', submitted_by__youth_type=account)
        words = (p.get('search') or '').strip()
        if words:
            named = Q(is_anonymous=False)
            for word in words.split():
                named &= Q(submitted_by__first_name__icontains=word) | Q(submitted_by__last_name__icontains=word)
            qs = qs.filter(Q(subject__icontains=words) | Q(message__icontains=words) | Q(barangay__barangay_name__icontains=words) | named)
        return qs.order_by('-created_at', '-pk')

    @action(detail=False, methods=['get'])
    def summary(self, request):
        """How many messages there are, by status and by category, within what the asker may see."""
        if not (self._user_is_admin() or _is_sk_user(request.user)):
            return Response({'detail': 'Permission denied.'}, status=status.HTTP_403_FORBIDDEN)
        qs = self.get_queryset()

        def tally(field):
            return {row[field]: row['n'] for row in qs.values(field).annotate(n=Count('pk')).order_by(field)}

        by_status = tally('status')
        return Response({'total': sum(by_status.values()), 'by_status': by_status, 'by_category': tally('category')})

    def create(self, request, *args, **kwargs):
        profile = getattr(request.user, 'profile', None)
        user_barangay = (getattr(profile, 'barangay', '') or '').strip()

        if not user_barangay:
            return Response(
                {'detail': 'Your profile does not have a barangay set. Please update your profile first.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            barangay = SKBarangay.objects.get(barangay_name__iexact=user_barangay)
        except SKBarangay.DoesNotExist:
            return Response(
                {'detail': f'No SK found for your barangay ({user_barangay}). Please contact LYDO.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        category = request.data.get('category', 'concern')
        if category not in ('concern', 'suggestion', 'praise'):
            return Response({'detail': 'Invalid category.'}, status=status.HTTP_400_BAD_REQUEST)

        subject = (request.data.get('subject') or '').strip()
        message = (request.data.get('message') or '').strip()
        if not subject:
            return Response({'detail': 'Subject is required.'}, status=status.HTTP_400_BAD_REQUEST)
        if not message:
            return Response({'detail': 'Message is required.'}, status=status.HTTP_400_BAD_REQUEST)
        if len(message) > 2000:
            return Response({'detail': 'Message must not exceed 2000 characters.'}, status=status.HTTP_400_BAD_REQUEST)

        rating = request.data.get('rating')
        if rating is not None and rating != '':
            try:
                rating = int(rating)
                if not (1 <= rating <= 5):
                    raise ValueError
            except (ValueError, TypeError):
                return Response({'detail': 'Rating must be between 1 and 5.'}, status=status.HTTP_400_BAD_REQUEST)
        else:
            rating = None

        is_anonymous = str(request.data.get('is_anonymous', 'false')).lower() in ('true', '1')

        image = request.FILES.get('image')
        if image:
            try:
                check_upload(image, IMAGE_EXTS, 5 * 1024 * 1024, field=None)
            except DRFValidationError as e:
                return Response({'detail': str(e.detail[0])}, status=status.HTTP_400_BAD_REQUEST)

        feedback = SKFeedback.objects.create(
            barangay=barangay,
            submitted_by=request.user,
            category=category,
            subject=subject,
            message=message,
            rating=rating,
            is_anonymous=is_anonymous,
            image=image,
        )
        announce_feedback(feedback)
        serializer = SKFeedbackSerializer(feedback, context={'request': request})
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    def partial_update(self, request, *args, **kwargs):
        if not self._user_is_admin() and not _is_sk_user(request.user):
            return Response({'detail': 'Permission denied.'}, status=status.HTTP_403_FORBIDDEN)
        feedback = self.get_object()  # queryset scoping already limits SK to own barangay
        new_status = request.data.get('status')
        if new_status not in ('received', 'acknowledged', 'resolved'):
            return Response({'detail': 'Invalid status.'}, status=status.HTTP_400_BAD_REQUEST)
        feedback.status = new_status
        feedback.save(update_fields=['status'])
        return Response(SKFeedbackSerializer(feedback, context={'request': request}).data)


# ---------------------------------------------------------------------------
# SKMemberViewSet: admin management of the council members (with pictures)
# ---------------------------------------------------------------------------

class SKMemberViewSet(viewsets.ModelViewSet):
    """Admin only: add, edit and remove the Kagawads, Secretary and Treasurer of a barangay."""

    serializer_class = SKMemberAdminSerializer
    permission_classes = [IsAuthenticated, IsAdminRole]
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    pagination_class = None

    def get_queryset(self):
        qs = SKMember.objects.select_related('barangay').order_by('barangay__barangay_name', 'position', 'order', 'id')
        barangay = self.request.query_params.get('barangay')
        if barangay:
            qs = qs.filter(barangay_id=barangay)
        return qs

    def _audit(self, action_name, member, extra=None):
        from apps.accounts.models import AuditLog
        from apps.accounts.views import get_client_ip
        AuditLog.objects.create(
            user=self.request.user, action=action_name, model_name='SKMember', object_id=member.pk,
            ip_address=get_client_ip(self.request),
            details={'barangay': member.barangay.barangay_name, 'name': member.name, 'position': member.position, **(extra or {})},
        )

    def perform_create(self, serializer):
        member = serializer.save()
        self._audit('sk_official_added', member)

    def perform_update(self, serializer):
        member = serializer.save()
        self._audit('sk_official_updated', member)

    def perform_destroy(self, instance):
        self._audit('sk_official_removed', instance)
        if instance.photo:
            instance.photo.delete(save=False)
        instance.delete()

    @action(detail=True, methods=['post'], url_path='remove-photo')
    def remove_photo(self, request, pk=None):
        member = self.get_object()
        if member.photo:
            member.photo.delete(save=False)
            member.photo = None
            member.save(update_fields=['photo'])
        return Response(SKMemberAdminSerializer(member, context={'request': request}).data)
