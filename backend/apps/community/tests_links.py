from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.community.links import read_video_link
from apps.community.models import CommunityPost

ID = 'dQw4w9WgXcQ'


class ReadingLinksTests(APITestCase):
    def test_youtube_addresses(self):
        for text in (f'https://www.youtube.com/watch?v={ID}&t=10s', f'https://youtu.be/{ID}?si=abc', f'youtube.com/watch?v={ID}',
                     f'https://m.youtube.com/watch?v={ID}', f'https://youtube.com/live/{ID}', f'https://www.youtube.com/embed/{ID}'):
            self.assertEqual(read_video_link(text)['url'], f'https://www.youtube.com/watch?v={ID}', text)
        short = read_video_link(f'https://youtube.com/shorts/{ID}')
        self.assertTrue(short['vertical'])

    def test_facebook_addresses(self):
        full = read_video_link('https://web.facebook.com/lydolucena/videos/1234567890/?ref=x')
        self.assertEqual((full['url'], full['embeddable']), ('https://www.facebook.com/lydolucena/videos/1234567890/', True))
        self.assertEqual(read_video_link('https://www.facebook.com/watch/?v=55&x=1')['url'], 'https://www.facebook.com/watch/?v=55')
        self.assertTrue(read_video_link('https://www.facebook.com/reel/99')['vertical'])
        for share in ('https://www.facebook.com/share/v/1AbC/', 'https://fb.watch/xYz12/'):
            self.assertFalse(read_video_link(share)['embeddable'], share)

    def test_anything_else_is_refused(self):
        for text in ('javascript:alert(1)', 'data:text/html,x', 'https://evil.com/watch?v=' + ID, f'https://youtube.com.evil.com/watch?v={ID}',
                     f'https://user@youtube.com/watch?v={ID}', f'https://youtube.com:8080/watch?v={ID}', 'https://youtube.com/watch?v=short',
                     'https://www.facebook.com/somepage', 'https://vimeo.com/1234', 'not a link', f'https://youtu.be/{ID}"><script>'):
            self.assertIsNone(read_video_link(text), text)


class PostWithALinkTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='y@example.com', password='p', is_email_verified=True)
        self.client.force_authenticate(self.user)

    def create(self, **data):
        return self.client.post('/api/community/posts/', {'content': 'Watch', **data}, format='multipart')

    def test_post_edit_and_remove(self):
        r = self.create(video_link=f'https://youtu.be/{ID}')
        self.assertEqual(r.status_code, 201, r.data)
        post = CommunityPost.objects.get()
        url = f'/api/community/posts/{post.pk}/'
        got = self.client.get(url).data
        self.assertEqual((got['video_embed']['provider'], got['video_embed']['id'], got['video_url']), ('youtube', ID, None))
        r = self.client.patch(url, {'content': 'Words only'}, format='json')
        self.assertEqual(r.data['video_link'], f'https://www.youtube.com/watch?v={ID}')
        self.assertEqual(self.client.patch(url, {'content': 'x', 'video_link': 'https://evil.com/a'}, format='json').status_code, 400)
        r = self.client.patch(url, {'content': 'x', 'video_link': ''}, format='json')
        self.assertEqual((r.data['video_link'], r.data['video_embed']), ('', None))

    def test_a_bad_link_creates_nothing(self):
        r = self.create(video_link='https://example.com/video.mp4')
        self.assertEqual(r.status_code, 400)
        self.assertIn('video_link', r.data)
        self.assertFalse(CommunityPost.objects.exists())

    def test_a_share_shows_the_video_of_the_original(self):
        self.create(video_link=f'https://youtu.be/{ID}')
        original = CommunityPost.objects.get()
        r = self.client.post(f'/api/community/posts/{original.pk}/share/', {'content': ''}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data['shared']['video_embed']['id'], ID)

    def test_a_featured_link_has_a_picture_on_the_homepage(self):
        self.create(video_link=f'https://youtu.be/{ID}')
        CommunityPost.objects.update(is_featured=True, visibility='public')
        items = self.client.get('/api/events/featured-posts/home/').data
        self.assertIn(ID, items[0]['image'])
