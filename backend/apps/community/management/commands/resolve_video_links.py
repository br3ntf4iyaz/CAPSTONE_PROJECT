from django.core.management.base import BaseCommand

from apps.community.links import full_address, read_video_link
from apps.community.models import CommunityPost


class Command(BaseCommand):
    help = 'Turn the Facebook "share" links of existing posts into full video addresses, so the video shows in the feed.'

    def handle(self, *args, **options):
        changed = kept = 0
        for post in CommunityPost.objects.exclude(video_link=''):
            found = read_video_link(post.video_link)
            if not found or found['embeddable']:
                continue
            address = full_address(found['url'])
            if address == found['url']:
                kept += 1
                self.stdout.write(f'Post {post.pk}: could not read {found["url"]}')
            else:
                CommunityPost.objects.filter(pk=post.pk).update(video_link=address)
                changed += 1
                self.stdout.write(f'Post {post.pk}: {address}')
        self.stdout.write(f'{changed} changed, {kept} left as they were.')
