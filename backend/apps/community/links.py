"""Videos that stay on YouTube or Facebook: a post keeps only the address, so they take no room on the server.

The address is never put on a page as it was typed. It is read here, only the known shapes of the two sites are
accepted, and a clean address is rebuilt from the parts.
"""
import re
from urllib.parse import parse_qs, urlsplit

from rest_framework import serializers

HELP = 'Paste the link of a YouTube or Facebook video.'

_YOUTUBE_ID = re.compile(r'^[A-Za-z0-9_-]{11}$')
_FB_PAGE_VIDEO = re.compile(r'^/[A-Za-z0-9.\-_]+/videos/(?:[A-Za-z0-9.\-_%]+/)?(\d+)/?$')
_FB_REEL = re.compile(r'^/reel/(\d+)/?$')
_FB_SHARE = re.compile(r'^/share/(?:v|r)/([A-Za-z0-9_-]+)/?$')
_FB_WATCH = re.compile(r'^/([A-Za-z0-9_-]+)/?$')


def _youtube(video_id, short=False):
    if not _YOUTUBE_ID.match(video_id or ''):
        return None
    url = f'https://www.youtube.com/shorts/{video_id}' if short else f'https://www.youtube.com/watch?v={video_id}'
    return {'provider': 'youtube', 'id': video_id, 'url': url, 'vertical': short, 'embeddable': True}


def _facebook(url, vertical=False, embeddable=True):
    return {'provider': 'facebook', 'id': '', 'url': url, 'vertical': vertical, 'embeddable': embeddable}


def read_video_link(text):
    """What the address points to, or None when it is not a YouTube or Facebook video."""
    text = (text or '').strip()
    if not text or len(text) > 300 or any(c.isspace() for c in text):
        return None
    if '://' not in text:
        text = 'https://' + text
    try:
        parts = urlsplit(text)
        port = parts.port
    except ValueError:
        return None
    if parts.scheme not in ('http', 'https') or parts.username or parts.password or port:
        return None
    host = re.sub(r'^(www|m|web)\.', '', (parts.hostname or '').lower())
    path, query = parts.path, parse_qs(parts.query)
    first = lambda key: (query.get(key) or [''])[0]

    if host == 'youtu.be':
        return _youtube(path.strip('/'))
    if host == 'youtube.com':
        if path == '/watch':
            return _youtube(first('v'))
        found = re.match(r'^/(shorts|live|embed)/([^/]+)/?$', path)
        return _youtube(found.group(2), short=found.group(1) == 'shorts') if found else None
    if host == 'facebook.com':
        if path.rstrip('/') in ('/watch', '/video.php') and first('v').isdigit():
            return _facebook(f"https://www.facebook.com/watch/?v={first('v')}")
        if _FB_PAGE_VIDEO.match(path):
            return _facebook(f'https://www.facebook.com{path}')
        if _FB_REEL.match(path):
            return _facebook(f'https://www.facebook.com{path}', vertical=True)
        # a "share" link only forwards to the video: the player cannot open it, so it is shown as a link
        if _FB_SHARE.match(path):
            return _facebook(f'https://www.facebook.com{path}', embeddable=False)
        return None
    if host == 'fb.watch' and _FB_WATCH.match(path):
        return _facebook(f'https://fb.watch{path}', embeddable=False)
    return None


def clean_video_link(text):
    """The address as it is stored; '' when nothing was pasted. Raises when it is something else."""
    if not (text or '').strip():
        return ''
    found = read_video_link(str(text))
    if not found:
        raise serializers.ValidationError({'video_link': HELP})
    return found['url']
