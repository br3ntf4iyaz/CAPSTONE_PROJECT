"""The photos of an item that has a Primary Cover Photo and Additional Photos (programs, events).

The cover is a picture field of the item itself (`thumbnail`), so every cover saved before keeps working; the Additional Photos are
rows of a small model of the module (`photos`: `image`, `order`). Each module keeps its own rows: nothing is shared between modules.

These endpoints are their own, so saving the words of an item never touches a photo, and a photo change never touches the item.
"""
from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from .uploads import checked_photo

MAX_ADDITIONAL_PHOTOS = 12


class GalleryMixin:
    """For a ModelViewSet. Set `gallery_photo_model`, `gallery_owner_field` (the foreign key of the photo model) and, if it is not
    `thumbnail`, `gallery_cover_field`. Only administrators may use these actions (the viewset decides, as for its other actions)."""

    gallery_photo_model = None
    gallery_owner_field = ''
    gallery_cover_field = 'thumbnail'
    gallery_noun = 'item'

    # -- small helpers ---------------------------------------------------
    def _cover_file(self, obj):
        return getattr(obj, self.gallery_cover_field)

    def _cover_json(self, request, obj):
        f = self._cover_file(obj)
        return {'url': request.build_absolute_uri(f.url)} if f else None

    @staticmethod
    def _photo_json(request, photo):
        return {'id': photo.pk, 'url': request.build_absolute_uri(photo.image.url), 'order': photo.order}

    def _set_cover(self, obj, value):
        setattr(obj, self.gallery_cover_field, value)
        obj.save(update_fields=[self.gallery_cover_field])

    # -- the cover -------------------------------------------------------
    @action(detail=True, methods=['get', 'post', 'delete'], url_path='cover', parser_classes=[MultiPartParser, FormParser, JSONParser])
    def cover(self, request, pk=None):
        """GET: the cover. POST (image): set or replace the Primary Cover Photo. DELETE: remove it. Nothing else of the item changes."""
        obj = self.get_object()
        current = self._cover_file(obj)
        if request.method == 'GET':
            return Response(self._cover_json(request, obj))
        if request.method == 'DELETE':
            if current:
                current.delete(save=False)
                self._set_cover(obj, None)
            return Response(status=status.HTTP_204_NO_CONTENT)
        image = checked_photo(request)
        if current:
            current.delete(save=False)   # the old file goes; nothing is left behind
        self._set_cover(obj, image)
        return Response(self._cover_json(request, obj), status=status.HTTP_201_CREATED)

    # -- the additional photos -------------------------------------------
    def _photos_of(self, obj):
        return self.gallery_photo_model.objects.filter(**{self.gallery_owner_field: obj})

    @action(detail=True, methods=['get', 'post'], url_path='photos', parser_classes=[MultiPartParser, FormParser, JSONParser])
    def photos(self, request, pk=None):
        """GET: the Additional Photos. POST (image): add one at the end."""
        obj = self.get_object()
        mine = self._photos_of(obj)
        if request.method == 'GET':
            return Response([self._photo_json(request, p) for p in mine])
        image = checked_photo(request)
        if mine.count() >= MAX_ADDITIONAL_PHOTOS:
            raise ValidationError({'image': f'A {self.gallery_noun} can have up to {MAX_ADDITIONAL_PHOTOS} additional photos.'})
        last = mine.order_by('-order').values_list('order', flat=True).first()
        photo = self.gallery_photo_model.objects.create(**{self.gallery_owner_field: obj, 'image': image, 'order': (last + 1) if last is not None else 0})
        return Response(self._photo_json(request, photo), status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['patch', 'delete'], url_path=r'photos/(?P<photo_id>\d+)', parser_classes=[MultiPartParser, FormParser, JSONParser])
    def photo(self, request, pk=None, photo_id=None):
        """PATCH with an image: replace that picture (same place). PATCH with is_cover=true: make it the Primary Cover Photo; the former
        cover takes its place in the gallery, so no picture is lost. DELETE: remove it."""
        obj = self.get_object()
        photo = get_object_or_404(self.gallery_photo_model, pk=photo_id, **{self.gallery_owner_field: obj})
        if request.method == 'DELETE':
            photo.delete()
            return Response(status=status.HTTP_204_NO_CONTENT)
        demoted = None
        with transaction.atomic():
            if 'image' in request.FILES:
                image = checked_photo(request)
                old_name = photo.image.name
                photo.image = image
                photo.save(update_fields=['image'])
                if old_name and old_name != photo.image.name:
                    photo.image.storage.delete(old_name)   # the replaced file goes; the new one takes its place
            flag = request.data.get('is_cover')
            if flag is not None and str(flag).lower() in ('true', '1'):
                # the two files change places by name: no file is copied or deleted
                current = self._cover_file(obj)
                old_name, new_name = (current.name if current else ''), photo.image.name
                self._set_cover(obj, new_name)
                if old_name:
                    photo.image.name = old_name
                    photo.save(update_fields=['image'])
                    demoted = photo
                else:
                    photo.image.name = ''   # nothing to keep in the gallery; the file now belongs to the cover
                    photo.delete()
        return Response({
            'cover': self._cover_json(request, obj),
            'demoted': self._photo_json(request, demoted) if demoted else None,
            'photo': self._photo_json(request, photo) if photo.pk and not request.data.get('is_cover') else None,
        })

    @action(detail=True, methods=['post'], url_path='photos/reorder', parser_classes=[JSONParser])
    def photos_reorder(self, request, pk=None):
        """POST {order: [id, id, ...]}: the order of the Additional Photos. Every additional photo must be named once."""
        obj = self.get_object()
        ids = request.data.get('order')
        mine = {p.pk for p in self._photos_of(obj)}
        if not isinstance(ids, list) or sorted(ids) != sorted(mine):
            raise ValidationError({'order': f'List every additional photo of this {self.gallery_noun} once.'})
        with transaction.atomic():
            for position, photo_id in enumerate(ids):
                self.gallery_photo_model.objects.filter(pk=photo_id).update(order=position)
        return Response([self._photo_json(request, p) for p in self._photos_of(obj)])
