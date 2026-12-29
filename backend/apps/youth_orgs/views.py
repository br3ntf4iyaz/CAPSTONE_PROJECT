from django.shortcuts import get_object_or_404
from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import filters, status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.response import Response

from apps.accounts.permissions import IsAdminRole
from apps.accounts.uploads import IMAGE_EXTS, check_upload
from apps.notifications.views import create_notification

from . import officers as off
from .models import OrgAccomplishment, OrgRequirement, YouthOrganization, ensure_default_requirements
from .serializers import (
    OrgAccomplishmentSerializer,
    OrgDetailSerializer,
    OrgListSerializer,
    OrgOwnerSerializer,
    OrgPublicDetailSerializer,
    OrgPublicListSerializer,
    OrgRequirementSerializer,
    OrgSubmissionSerializer,
    sanitize,
    validate_pdf,
)


# ---------------------------------------------------------------------------
# Decision notifications
# ---------------------------------------------------------------------------

NL = chr(10)


def _notify_decision(org, approved):
    """Tell the submitter (in-app and by email) how their YORP application turned out."""
    if approved:
        title = 'Your organization was approved'
        body = (
            f'Good news! "{org.name}" is now registered in the LYDO youth organization directory.'
        )
    else:
        title = 'Your organization application was not approved'
        body = f'"{org.name}" was not approved at this time.'
    if org.admin_notes:
        body += NL + NL + f'Note from LYDO: {org.admin_notes}'

    if org.submitted_by_id:
        try:
            create_notification(org.submitted_by, title, body, 'system', link='/organizations')
        except Exception:  # never let a notification failure undo the decision
            pass
    recipient = org.contact_email or getattr(org.submitted_by, 'email', '')
    if recipient:
        try:
            send_mail(
                f'[LYDO] {title}', body + NL + NL + '- LYDO Team',
                getattr(settings, 'DEFAULT_FROM_EMAIL', None), [recipient], fail_silently=True,
            )
        except Exception:
            pass


# ---------------------------------------------------------------------------
# YouthOrgViewSet
# ---------------------------------------------------------------------------

class YouthOrgViewSet(viewsets.ModelViewSet):
    """
    list/retrieve: public — filter by classification, sub_classification,
                            registration_category, barangay; search by name.
    create/update/destroy: admin only.
    mark_compliant: admin only.
    """

    # The registry is small and the admin page needs every organization (incl. pending
    # applications), so return them all instead of the default 20 per page.
    pagination_class = None
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['name']
    ordering_fields = ['name', 'created_at', 'barangay']
    ordering = ['name']

    def get_queryset(self):
        qs = YouthOrganization.objects.prefetch_related('accomplishments', 'requirements')

        # Apply query-param filters
        classification = self.request.query_params.get('classification')
        sub_classification = self.request.query_params.get('sub_classification')
        registration_category = self.request.query_params.get('registration_category')
        barangay = self.request.query_params.get('barangay')

        if classification:
            qs = qs.filter(classification=classification)
        if sub_classification:
            qs = qs.filter(sub_classification=sub_classification)
        if registration_category:
            qs = qs.filter(registration_category=registration_category)
        if barangay:
            qs = qs.filter(barangay__icontains=barangay)

        # Everyone who is not an administrator sees only PUBLIC organizations: approved by LYDO and active.
        # Pending, rejected, inactive (private) organizations are not listed for the public.
        if not (
            self.request.user.is_authenticated
            and IsAdminRole().has_permission(self.request, self)
        ):
            qs = qs.filter(is_active=True, status='approved', is_demo=False)   # demonstration records are for the admin portal only
        accepting = self.request.query_params.get('accepting')
        if accepting is not None:
            qs = qs.filter(accepting_members=accepting.lower() in ('1', 'true', 'yes'))

        return qs

    def _is_admin(self):
        return self.request.user.is_authenticated and IsAdminRole().has_permission(self.request, self)

    def get_serializer_class(self):
        if self.action in ('list', 'retrieve') and not self._is_admin():
            return OrgPublicListSerializer if self.action == 'list' else OrgPublicDetailSerializer
        if self.action == 'list':
            return OrgListSerializer
        if self.action == 'create' and not (
            self.request.user.is_authenticated
            and IsAdminRole().has_permission(self.request, self)
        ):
            return OrgSubmissionSerializer
        return OrgDetailSerializer

    def create(self, request, *args, **kwargs):
        if not IsAdminRole().has_permission(request, self):
            return Response({'detail': 'Organizations are registered through the registration process (classification, qualifications, documents). Use Register an organization.', 'code': 'use_registration'},
                            status=status.HTTP_400_BAD_REQUEST)
        if False:
            try:
                verified = request.user.id_verification.status == 'approved'
            except Exception:
                verified = False
            if not verified:
                return Response(
                    {'detail': 'Identity verification required to register an organization.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
        return super().create(request, *args, **kwargs)

    def perform_create(self, serializer):
        if not IsAdminRole().has_permission(self.request, self):
            org = serializer.save(
                registration_category='not_registered',
                is_active=False,
                status='pending',
                submitted_by=self.request.user,
            )
            ensure_default_requirements(org)
            self._notify_new_registration(org)
        else:
            serializer.save(status='approved')

    def _notify_new_registration(self, org):
        """LYDO is told a new organization waits for verification, and the leader is told it was received. Never blocks the registration."""
        who = self.request.user.full_name or self.request.user.email
        try:
            create_notification(self.request.user, 'Organization submitted',
                                f'"{org.name}" is Pending Verification. Only you and LYDO can see it until LYDO verifies it. You will be notified of the decision.',
                                'system', link='/organizations')
        except Exception:
            pass
        try:
            from django.contrib.auth import get_user_model
            for admin in get_user_model().objects.filter(role__in=['lgu_admin', 'super_admin'], is_active=True):
                create_notification(admin, 'New organization to verify', f'{who} registered "{org.name}". Review it under Youth Orgs / YORP.', 'system', link='/admin/yorp')
        except Exception:
            pass

    def perform_destroy(self, instance):
        """LYDO removes an organization for good (sample or wrong entries). Its officers and documents go with it; the audit log keeps who did it."""
        self._audit(self.request, 'org_deleted', instance, status=instance.status, registration=instance.registration_category)
        if instance.logo:
            try:
                instance.logo.delete(save=False)
            except Exception:
                pass
        instance.delete()

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [AllowAny()]
        if self.action in ('create', 'my_submissions', 'upload_requirement', 'manage', 'set_officers', 'delete_mine', 'logo'):
            return [IsAuthenticated()]
        return [IsAuthenticated(), IsAdminRole()]

    @action(detail=True, methods=['get', 'patch'], url_path='manage', permission_classes=[IsAuthenticated])
    def manage(self, request, pk=None):
        """The leader who registered the organization reads and edits its public profile, even before LYDO approves it.
        The registration itself (status, category, number, listing) stays with LYDO."""
        org = get_object_or_404(YouthOrganization, pk=pk, submitted_by=request.user)
        if request.method == 'GET':
            return Response(OrgOwnerSerializer(org, context={'request': request}).data)
        ser = OrgOwnerSerializer(org, data=request.data, partial=True, context={'request': request})
        ser.is_valid(raise_exception=True)
        ser.save()
        self._audit(request, 'org_managed', org, fields=sorted(ser.validated_data.keys()))
        return Response(OrgOwnerSerializer(org, context={'request': request}).data)

    @action(detail=True, methods=['post'], url_path='set-officers', permission_classes=[IsAuthenticated])
    def set_officers(self, request, pk=None):
        """The leader replaces the officers of their organization."""
        org = get_object_or_404(YouthOrganization, pk=pk, submitted_by=request.user)
        try:
            rows = off.clean_officers(request.data.get('officers'), sanitize)
        except Exception as exc:  # DRF ValidationError: send it back as a readable 400
            detail = getattr(exc, 'detail', None)
            if detail is None:
                raise
            return Response(detail, status=status.HTTP_400_BAD_REQUEST)
        with transaction.atomic():
            off.save_officers(org, rows, request.user)
        self._audit(request, 'org_officers_changed', org, count=len(rows))
        return Response(off.officers_for(org, request, True))

    @action(detail=True, methods=['post', 'delete'], url_path='logo', permission_classes=[IsAuthenticated],
            parser_classes=[MultiPartParser, FormParser, JSONParser])
    def logo(self, request, pk=None):
        """The leader who registered the organization, or LYDO, sets or removes its logo."""
        org = get_object_or_404(YouthOrganization, pk=pk)
        if not (IsAdminRole().has_permission(request, self) or org.submitted_by_id == request.user.id):
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        if request.method == 'POST':
            f = request.FILES.get('logo')
            if f is None:
                return Response({'detail': 'Choose a picture.'}, status=status.HTTP_400_BAD_REQUEST)
            try:
                check_upload(f, IMAGE_EXTS, 5 * 1024 * 1024, field='logo')
            except DRFValidationError as exc:
                return Response(exc.detail, status=status.HTTP_400_BAD_REQUEST)
        if org.logo:  # no old copy is kept
            try:
                org.logo.delete(save=False)
            except Exception:
                pass
        if request.method == 'POST':
            org.logo = f
        else:
            org.logo = None
        org.save()
        self._audit(request, 'org_logo_changed', org, removed=request.method == 'DELETE')
        url = request.build_absolute_uri(org.logo.url) if org.logo else None
        return Response({'logo_url': url})

    @action(detail=True, methods=['post'], url_path='delete-mine', permission_classes=[IsAuthenticated])
    def delete_mine(self, request, pk=None):
        """The leader who registered an organization may delete it, whatever its status (also after LYDO approved it).
        The audit log keeps who did it."""
        org = get_object_or_404(YouthOrganization, pk=pk, submitted_by=request.user)
        self._audit(request, 'org_deleted_by_owner', org, status=org.status, note=org.admin_notes)
        if org.logo:
            try:
                org.logo.delete(save=False)
            except Exception:
                pass
        org.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=['get'], url_path='my-submissions', permission_classes=[IsAuthenticated])
    def my_submissions(self, request):
        qs = YouthOrganization.objects.filter(submitted_by=request.user).order_by('-created_at')
        for org in qs.filter(org_kind=''):  # also covers organizations submitted before checklists existed
            ensure_default_requirements(org)
        qs = qs.prefetch_related('requirements')
        serializer = OrgSubmissionSerializer(qs, many=True, context={'request': request})
        return Response(serializer.data)

    @action(
        detail=True,
        methods=['post'],
        url_path=r'requirements/(?P<req_id>[0-9]+)/upload',
        permission_classes=[IsAuthenticated],
        parser_classes=[MultiPartParser, FormParser, JSONParser],
    )
    def upload_requirement(self, request, pk=None, req_id=None):
        """The organization's submitter uploads a PDF for one required document."""
        org = get_object_or_404(YouthOrganization, pk=pk, submitted_by=request.user)
        req = get_object_or_404(OrgRequirement, pk=req_id, organization=org)
        if org.status == 'rejected':
            return Response(
                {'detail': 'This application was rejected, so documents can no longer be uploaded.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        file = request.FILES.get('file')
        if not file:
            return Response({'file': ['Please choose a PDF file.']}, status=status.HTTP_400_BAD_REQUEST)
        try:
            validate_pdf(file)
        except DRFValidationError as exc:
            return Response({'file': exc.detail}, status=status.HTTP_400_BAD_REQUEST)
        req.file = file
        req.is_submitted = True
        req.submitted_at = timezone.now()
        req.save()
        return Response({
            'id': req.id, 'name': req.name, 'is_submitted': True,
            'submitted_at': req.submitted_at, 'notes': req.notes,
        })

    def _audit(self, request, action_name, org, **details):
        from apps.accounts.models import AuditLog
        from apps.accounts.views import get_client_ip
        AuditLog.objects.create(user=request.user, action=action_name, model_name='YouthOrganization', object_id=org.pk,
                                ip_address=get_client_ip(request), details={'organization': org.name, **details})

    # ------------------------------------------------------------------
    # Custom actions
    # ------------------------------------------------------------------

    def _decide(self, request, approved):
        org = self.get_object()
        notes = sanitize(str(request.data.get('admin_notes', '')).strip())
        if not approved and not notes:
            return Response(
                {'admin_notes': ['Please explain why the application is not approved.']},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if org.org_kind:
            # an organization that went through the registration workflow: the same checks as the registry (documents verified, members, validity)
            from . import registry
            was = org.status
            if approved:
                registry.do_approve(org, request.user, notes)
            else:
                registry.do_reject(org, request.user, notes)
            self._audit(request, 'org_approved' if approved else 'org_rejected', org, note=notes, was=was)
            return Response(OrgDetailSerializer(org, context={'request': request}).data)
        if approved:
            category = request.data.get('registration_category') or 'lydo'
            if category not in dict(YouthOrganization.REG_CHOICES):
                return Response(
                    {'registration_category': ['Invalid registration category.']},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            org.registration_category = category
        was = org.status
        org.status = 'approved' if approved else 'rejected'
        org.is_active = approved
        org.admin_notes = notes
        org.save()  # the ledger signal fingerprints the decision
        _notify_decision(org, approved)
        self._audit(request, 'org_approved' if approved else 'org_rejected', org, note=notes, was=was)
        return Response(OrgDetailSerializer(org, context={'request': request}).data)

    @action(detail=True, methods=['post'], url_path='approve', permission_classes=[IsAuthenticated, IsAdminRole])
    def approve(self, request, pk=None):
        """POST /youth-orgs/<id>/approve/ {admin_notes?, registration_category?}"""
        return self._decide(request, approved=True)

    @action(detail=True, methods=['post'], url_path='reject', permission_classes=[IsAuthenticated, IsAdminRole])
    def reject(self, request, pk=None):
        """POST /youth-orgs/<id>/reject/ {admin_notes}: the reason is required."""
        return self._decide(request, approved=False)

    @action(
        detail=True,
        methods=['post'],
        url_path='mark_compliant',
        permission_classes=[IsAuthenticated, IsAdminRole],
    )
    def mark_compliant(self, request, pk=None):
        org = self.get_object()
        org.is_compliant = True
        org.save(update_fields=['is_compliant', 'updated_at'])
        serializer = OrgDetailSerializer(org, context={'request': request})
        return Response(serializer.data, status=status.HTTP_200_OK)


# ---------------------------------------------------------------------------
# OrgAccomplishmentViewSet
# ---------------------------------------------------------------------------

class OrgAccomplishmentViewSet(viewsets.ModelViewSet):
    """
    Nested under YouthOrganization.
    list/retrieve: public.
    create/update/destroy: admin only.
    """

    serializer_class = OrgAccomplishmentSerializer

    def get_queryset(self):
        org_pk = self.kwargs.get('org_pk')
        qs = OrgAccomplishment.objects.select_related('organization')
        if org_pk:
            qs = qs.filter(organization_id=org_pk)
        # the public sees the achievements of public organizations only
        if not (self.request.user.is_authenticated and IsAdminRole().has_permission(self.request, self)):
            qs = qs.filter(organization__is_active=True, organization__status='approved')
        return qs

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [AllowAny()]
        return [IsAuthenticated(), IsAdminRole()]

    def perform_create(self, serializer):
        org_pk = self.kwargs.get('org_pk')
        serializer.save(organization_id=org_pk)


# ---------------------------------------------------------------------------
# OrgRequirementViewSet
# ---------------------------------------------------------------------------

class OrgRequirementViewSet(viewsets.ModelViewSet):
    """
    Nested under YouthOrganization.
    All actions: admin only.
    Accepts file uploads — PDF only, max 10 MB.
    """

    serializer_class = OrgRequirementSerializer

    def get_queryset(self):
        org_pk = self.kwargs.get('org_pk')
        qs = OrgRequirement.objects.select_related('organization')
        if org_pk:
            qs = qs.filter(organization_id=org_pk)
        return qs

    def get_permissions(self):
        return [IsAuthenticated(), IsAdminRole()]

    def perform_create(self, serializer):
        org_pk = self.kwargs.get('org_pk')
        submitted_at = None
        if serializer.validated_data.get('is_submitted'):
            submitted_at = timezone.now()
        serializer.save(organization_id=org_pk, submitted_at=submitted_at)

    def perform_update(self, serializer):
        instance = self.get_object()
        is_submitted = serializer.validated_data.get('is_submitted', instance.is_submitted)
        submitted_at = instance.submitted_at
        if is_submitted and not instance.is_submitted:
            submitted_at = timezone.now()
        serializer.save(submitted_at=submitted_at)
