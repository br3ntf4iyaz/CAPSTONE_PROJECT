"""What the homepage highlights: the posts LYDO published under Featured Posts, and community posts LYDO featured."""
from .links import read_video_link
from .models import CommunityPost

LIMIT = 8


def _short(text, n):
    text = ' '.join((text or '').split())
    return text if len(text) <= n else text[:n - 1].rstrip() + '\u2026'


def _cover(link):
    """YouTube's own picture of a linked video, for a post that has no photo."""
    found = read_video_link(link) if link else None
    if found and found['provider'] == 'youtube':
        return f"https://i.ytimg.com/vi/{found['id']}/hqdefault.jpg"
    return None


def homepage_items(request):
    """Only what everyone may see: published LYDO posts, and featured community posts that are still public."""
    from apps.events.models import FeaturedPost

    def url(f):
        return request.build_absolute_uri(f.url) if f else None

    items = [{
        'key': f'lydo-{p.pk}', 'kind': 'lydo', 'title': p.title, 'excerpt': _short(p.content, 220), 'image': url(p.thumbnail), 'video': None,
        'author': p.source or (p.created_by.full_name if p.created_by else 'LYDO'), 'published': p.created_at, 'event_date': p.date_of_event,
        'category': p.post_type, 'link': f'/news/{p.pk}',
    } for p in FeaturedPost.objects.filter(is_published=True).select_related('created_by')[:LIMIT]]

    posts = (CommunityPost.objects.filter(is_featured=True, visibility='public', is_share=False)
             .select_related('author').prefetch_related('images').order_by('-created_at')[:LIMIT])
    for post in posts:
        pictures = list(post.images.all())
        picture = pictures[0].image if pictures else post.image
        items.append({
            'key': f'community-{post.pk}', 'kind': 'community', 'title': _short(post.content.strip().split('\n')[0], 80) or ('Video' if post.video or post.video_link else 'Photo' if picture else 'Community post'),
            'excerpt': _short(post.content, 220), 'image': url(picture) or _cover(post.video_link), 'video': url(getattr(post, 'video', None)),
            'author': post.author.full_name or 'LYDOP member', 'published': post.created_at, 'event_date': None,
            'category': 'update', 'link': f'/community?post={post.pk}',
        })
    items.sort(key=lambda i: i['published'], reverse=True)
    return items[:LIMIT]
