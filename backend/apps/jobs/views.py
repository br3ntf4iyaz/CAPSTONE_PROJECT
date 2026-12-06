from rest_framework import filters, status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from apps.accounts.permissions import IsAdminRole

from .models import JobOpportunity, JobPhoto, SavedJob
from .serializers import JobDetailSerializer, JobListSerializer


# ---------------------------------------------------------------------------
# Photos of a job: their own endpoints, so saving the words of a job never touches them
# ---------------------------------------------------------------------------

MAX_PHOTO_BYTES = 5 * 1024 * 1024
MAX_ADDITIONAL = 12
PHOTO_FORMATS = {'JPEG', 'PNG', 'WEBP'}


def _checked_image(request):
    """The uploaded picture, or a ValidationError in plain words. Real image (by its content), JPG, PNG or WebP, 5 MB at most."""
    from PIL import Image
    from rest_framework.exceptions import ValidationError

    from apps.accounts.uploads import check_upload

    file = request.FILES.get('image')
    if file is None:
        raise ValidationError({'image': 'Choose a picture first.'})
    check_upload(file, {'.jpg', '.jpeg', '.png', '.webp'}, MAX_PHOTO_BYTES, field='image')
    try:
        fmt = Image.open(file).format
    except Exception:
        raise ValidationError({'image': 'This file is not a picture that can be opened.'})
    file.seek(0)
    if fmt not in PHOTO_FORMATS:
        raise ValidationError({'image': 'Only JPG, PNG or WebP pictures can be used.'})
    return file


def _photo_json(request, photo):
    from .serializers import _photo
    return _photo(request, photo)




class JobPhotosMixin:
    @action(detail=True, methods=['get', 'post'], url_path='photos', parser_classes=[MultiPartParser, FormParser, JSONParser])
    def photos(self, request, pk=None):
        """GET: every photo. POST (image, kind=cover|additional): add one. A new cover takes the place of the old one."""
        from django.db import transaction
        from rest_framework.exceptions import ValidationError

        job = self.get_object()
        if request.method == 'GET':
            return Response([_photo_json(request, p) for p in job.photos.all()])
        kind = request.data.get('kind', 'additional')
        if kind not in ('cover', 'additional'):
            raise ValidationError({'kind': 'The kind is cover or additional.'})
        image = _checked_image(request)
        with transaction.atomic():
            if kind == 'cover':
                for old in job.photos.filter(is_cover=True):
                    old.delete()   # the old file is removed with it; nothing is left behind
                photo = JobPhoto.objects.create(job=job, image=image, is_cover=True, order=0)
            else:
                if job.photos.filter(is_cover=False).count() >= MAX_ADDITIONAL:
                    raise ValidationError({'image': f'A job can have up to {MAX_ADDITIONAL} additional photos.'})
                last = job.photos.filter(is_cover=False).order_by('-order').values_list('order', flat=True).first()
                photo = JobPhoto.objects.create(job=job, image=image, is_cover=False, order=(last + 1) if last is not None else 0)
        return Response(_photo_json(request, photo), status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['patch', 'delete'], url_path=r'photos/(?P<photo_id>\d+)', parser_classes=[MultiPartParser, FormParser, JSONParser])
    def photo(self, request, pk=None, photo_id=None):
        """PATCH with an image: replace that picture (same place). PATCH with is_cover=true: make it the Primary Cover Photo
        (the former cover becomes an additional photo, none is deleted). DELETE: remove it."""
        from django.db import transaction
        from django.shortcuts import get_object_or_404
        from rest_framework.exceptions import ValidationError

        job = self.get_object()
        photo = get_object_or_404(JobPhoto, pk=photo_id, job=job)
        if request.method == 'DELETE':
            photo.delete()
            return Response(status=status.HTTP_204_NO_CONTENT)
        with transaction.atomic():
            if 'image' in request.FILES:
                image = _checked_image(request)
                old = photo.image
                photo.image = image
                photo.save(update_fields=['image'])
                if old:
                    old.delete(save=False)   # the replaced file goes; the new one takes its place
            flag = request.data.get('is_cover')
            if flag is not None and str(flag).lower() in ('true', '1') and not photo.is_cover:
                last = job.photos.filter(is_cover=False).order_by('-order').values_list('order', flat=True).first() or 0
                job.photos.filter(is_cover=True).update(is_cover=False, order=last + 1)
                photo.is_cover, photo.order = True, 0
                photo.save(update_fields=['is_cover', 'order'])
            elif flag is not None and str(flag).lower() in ('false', '0') and photo.is_cover:
                raise ValidationError({'is_cover': 'A job has its cover until another photo is chosen as the cover, or the cover is removed.'})
        return Response(_photo_json(request, photo))

    @action(detail=True, methods=['post'], url_path='photos/reorder', parser_classes=[JSONParser])
    def photos_reorder(self, request, pk=None):
        """POST {order: [id, id, ...]}: the order of the Additional Photos. Every additional photo must be named once."""
        from django.db import transaction
        from rest_framework.exceptions import ValidationError

        job = self.get_object()
        ids = request.data.get('order')
        mine = {p.pk: p for p in job.photos.filter(is_cover=False)}
        if not isinstance(ids, list) or sorted(ids) != sorted(mine):
            raise ValidationError({'order': 'List every additional photo of this job once.'})
        with transaction.atomic():
            for position, photo_id in enumerate(ids):
                JobPhoto.objects.filter(pk=photo_id).update(order=position)
        return Response([_photo_json(request, p) for p in job.photos.all()])


class JobViewSet(JobPhotosMixin, viewsets.ModelViewSet):
    """
    list: public — active jobs only; filter by job_type, industry; search by title/location/company.
    retrieve: public.
    create/update/destroy: admin only.
    """

    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['title', 'company_or_org', 'location']
    ordering_fields = ['title', 'created_at', 'application_deadline', 'is_featured']
    ordering = ['-is_featured', '-created_at']

    def get_queryset(self):
        qs = JobOpportunity.objects.select_related('posted_by').prefetch_related('photos')

        is_admin = (
            self.request.user.is_authenticated
            and IsAdminRole().has_permission(self.request, self)
        )

        # Non-admin users only see active jobs
        if not is_admin:
            qs = qs.filter(is_active=True)

        # Filter by query params
        job_type = self.request.query_params.get('job_type')
        industry = self.request.query_params.get('industry')
        location = self.request.query_params.get('location')

        if job_type:
            qs = qs.filter(job_type=job_type)
        if industry:
            qs = qs.filter(industry=industry)
        if location:
            qs = qs.filter(location__icontains=location)

        return qs

    def get_serializer_class(self):
        if self.action == 'list':
            return JobListSerializer
        return JobDetailSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [AllowAny()]
        if self.action in ('save_toggle', 'saved_jobs'):
            return [IsAuthenticated()]
        return [IsAuthenticated(), IsAdminRole()]

    def perform_create(self, serializer):
        serializer.save(posted_by=self.request.user)

    @action(detail=True, methods=['post'], url_path='save-toggle',
            permission_classes=[IsAuthenticated])
    def save_toggle(self, request, pk=None):
        """Toggle bookmark (save/unsave) for the authenticated user."""
        job = self.get_object()
        saved, created = SavedJob.objects.get_or_create(user=request.user, job=job)
        if not created:
            saved.delete()
            return Response({'saved': False, 'message': 'Job removed from saved.'})
        return Response({'saved': True, 'message': 'Job saved.'}, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=['get'], url_path='saved',
            permission_classes=[IsAuthenticated])
    def saved_jobs(self, request):
        """List jobs saved by the current user."""
        job_ids = SavedJob.objects.filter(user=request.user).values_list('job_id', flat=True)
        qs = JobOpportunity.objects.filter(id__in=job_ids, is_active=True).prefetch_related('photos')
        serializer = JobListSerializer(qs, many=True, context={'request': request})
        return Response(serializer.data)
