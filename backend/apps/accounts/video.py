"""Videos that people upload: what is accepted, how much room they may take, how they are served and when they are removed.

The server's disk is small, so besides the limit for one video there is a limit for all of them together.
Both can be changed in the .env file: VIDEO_MAX_MB (one video) and VIDEO_STORAGE_LIMIT_MB (all videos).
"""
import os
import re
import uuid
from pathlib import Path

from django.conf import settings
from django.core.exceptions import SuspiciousFileOperation
from django.db import transaction
from django.db.models.signals import post_delete, pre_save
from django.http import FileResponse, Http404, HttpResponse, StreamingHttpResponse
from django.utils._os import safe_join
from django.views.decorators.http import require_safe
from rest_framework import serializers

VIDEO_TYPES = {'.mp4': 'video/mp4', '.webm': 'video/webm'}
MB = 1024 * 1024


def max_video_bytes():
    return int(os.getenv('VIDEO_MAX_MB', '30')) * MB


def storage_limit_bytes():
    return int(os.getenv('VIDEO_STORAGE_LIMIT_MB', '80')) * MB


def videos_root():
    return Path(settings.MEDIA_ROOT) / 'videos'


def used_bytes():
    root = videos_root()
    if not root.exists():
        return 0
    return sum(f.stat().st_size for f in root.rglob('*') if f.is_file())


def check_video(file, replacing=None, field='video'):
    """Only real MP4 or WebM files (looked at inside, not just the name), within both size limits.
    `replacing` is the video this one takes the place of: its room counts as free."""
    def fail(message):
        raise serializers.ValidationError({field: message} if field else message)

    if file is None:
        return file
    ext = os.path.splitext(file.name or '')[1].lower()
    if ext not in VIDEO_TYPES:
        fail('Only MP4 or WebM videos can be uploaded.')
    if file.size > max_video_bytes():
        fail(f'This video cannot be uploaded: the limit is {max_video_bytes() // MB} MB. Trim it or save it at a lower quality.')
    head = file.read(12)
    file.seek(0)
    real = head[4:8] == b'ftyp' if ext == '.mp4' else head[:4] == b'\x1a\x45\xdf\xa3'
    if not real:
        fail('The file content is not a video of that type.')
    freed = 0
    if replacing:
        try:
            freed = replacing.size
        except (OSError, ValueError):
            freed = 0
    if used_bytes() - freed + file.size > storage_limit_bytes():
        fail('The space for videos on the server is full. Ask LYDO to remove older videos first.')
    return file


def _path(folder, filename):
    # a random name: it cannot be guessed, and two people's "video.mp4" never collide
    return f'videos/{folder}/{uuid.uuid4().hex}{os.path.splitext(filename)[1].lower()}'


def community_video_path(instance, filename):
    return _path('community', filename)


def comment_video_path(instance, filename):
    return _path('comments', filename)


def program_video_path(instance, filename):
    return _path('programs', filename)


def slide_video_path(instance, filename):
    return _path('slides', filename)


def _discard(storage, name):
    def remove():
        try:
            storage.delete(name)
        except OSError:
            pass
    transaction.on_commit(remove)


def remove_with_record(model, field='video'):
    """The file leaves the disk when its record is deleted, or when the video is replaced or taken off."""
    def on_delete(sender, instance, **kwargs):
        current = getattr(instance, field)
        if current:
            _discard(current.storage, current.name)

    def on_save(sender, instance, update_fields=None, **kwargs):
        if not instance.pk or (update_fields is not None and field not in update_fields):
            return
        old = sender.objects.filter(pk=instance.pk).values_list(field, flat=True).first()
        if old and old != (getattr(instance, field).name or ''):
            _discard(getattr(instance, field).storage, old)

    post_delete.connect(on_delete, sender=model, weak=False, dispatch_uid=f'video-delete-{model._meta.label}')
    pre_save.connect(on_save, sender=model, weak=False, dispatch_uid=f'video-save-{model._meta.label}')


def _chunks(handle, remaining, size=64 * 1024):
    with handle:
        while remaining > 0:
            data = handle.read(min(size, remaining))
            if not data:
                return
            remaining -= len(data)
            yield data


@require_safe
def serve_video(request, path):
    """A video, whole or the part the player asks for. Phones (iPhone above all) will not play a video without this."""
    try:
        full = Path(safe_join(str(videos_root()), path))
    except (SuspiciousFileOperation, ValueError):
        raise Http404('Not found.')
    ctype = VIDEO_TYPES.get(full.suffix.lower())
    if not ctype or not full.is_file():
        raise Http404('Not found.')
    size = full.stat().st_size
    wanted = re.fullmatch(r'bytes=(\d*)-(\d*)', request.headers.get('Range', '').strip())
    if wanted and any(wanted.groups()):
        first, last = wanted.groups()
        if first:
            start, end = int(first), min(int(last), size - 1) if last else size - 1
        else:   # "the last N bytes"
            start, end = max(size - int(last), 0), size - 1
        if start >= size or end < start:
            response = HttpResponse(status=416)
            response['Content-Range'] = f'bytes */{size}'
            return response
        handle = full.open('rb')
        handle.seek(start)
        response = StreamingHttpResponse(_chunks(handle, end - start + 1), status=206, content_type=ctype)
        response['Content-Length'] = str(end - start + 1)
        response['Content-Range'] = f'bytes {start}-{end}/{size}'
    else:
        response = FileResponse(full.open('rb'), content_type=ctype)
        response['Content-Length'] = str(size)
    response['Accept-Ranges'] = 'bytes'
    response['X-Content-Type-Options'] = 'nosniff'
    response['Cache-Control'] = 'public, max-age=86400'
    return response
