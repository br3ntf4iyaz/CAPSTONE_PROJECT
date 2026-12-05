from io import StringIO
from unittest import mock

from django.core.management import call_command
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.community.links import full_address, read_video_link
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


SHARE = 'https://www.facebook.com/share/v/1AbC/'
REEL = 'https://www.facebook.com/reel/1920534625965443'


@mock.patch('apps.community.links._forwards_to')
class FacebookShareLinkTests(APITestCase):
    """The network is never touched here: what Facebook would answer is given."""

    def setUp(self):
        self.user = User.objects.create_user(email='y@example.com', password='p', is_email_verified=True)
        self.client.force_authenticate(self.user)

    def test_a_share_link_is_stored_as_the_full_address(self, forwards):
        forwards.return_value = REEL + '?rdid=abc&share_url=x'
        r = self.client.post('/api/community/posts/', {'video_link': SHARE}, format='multipart')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data['video_link'], r.data['video_embed']['embeddable']), (REEL, True))
        forwards.assert_called_once_with(SHARE)

    def test_it_is_kept_when_the_address_cannot_be_read(self, forwards):
        for answer in (None, 'https://www.facebook.com/login/?next=x', 'https://evil.com/reel/1'):
            forwards.return_value = answer
            self.assertEqual(full_address(SHARE), SHARE, answer)

    def test_only_facebook_is_ever_asked(self, forwards):
        forwards.return_value = 'http://127.0.0.1:8000/secret'
        full_address(SHARE)
        self.assertEqual([c.args[0] for c in forwards.call_args_list], [SHARE])

    def test_old_posts_can_be_converted(self, forwards):
        forwards.return_value = REEL
        post = CommunityPost.objects.create(author=self.user, video_link=SHARE)
        call_command('resolve_video_links', stdout=StringIO())
        post.refresh_from_db()
        self.assertEqual(post.video_link, REEL)


@mock.patch('apps.community.links._forwards_to', return_value=REEL)
class LinkTypedIntoTheTextTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='y@example.com', password='p', is_email_verified=True)
        self.client.force_authenticate(self.user)

    def create(self, **data):
        r = self.client.post('/api/community/posts/', data, format='multipart')
        self.assertEqual(r.status_code, 201, r.data)
        return r.data

    def test_an_address_alone_becomes_the_video(self, forwards):
        got = self.create(content=f'  {SHARE} ')
        self.assertEqual((got['content'], got['video_link']), ('', REEL))

    def test_words_around_the_address_are_kept(self, forwards):
        got = self.create(content=f'Panoorin: https://youtu.be/{ID} salamat')
        self.assertEqual((got['content'], got['video_link']), (f'Panoorin: https://youtu.be/{ID} salamat', f'https://www.youtube.com/watch?v={ID}'))

    def test_other_addresses_stay_ordinary_text(self, forwards):
        for text in ('See https://example.com/page', 'https://www.facebook.com/lydolucena', 'youtube is fun'):
            got = self.create(content=text)
            self.assertEqual((got['content'], got['video_link']), (text, ''))

    def test_saving_an_old_post_turns_its_address_into_the_video(self, forwards):
        post = CommunityPost.objects.create(author=self.user, content=SHARE)
        r = self.client.patch(f'/api/community/posts/{post.pk}/', {'content': SHARE}, format='json')
        self.assertEqual((r.status_code, r.data['content'], r.data['video_link']), (200, '', REEL), r.data)

    def test_a_link_taken_off_on_purpose_stays_off(self, forwards):
        got = self.create(content=f'Watch https://youtu.be/{ID}')
        r = self.client.patch(f"/api/community/posts/{got['id']}/", {'content': got['content'], 'video_link': ''}, format='json')
        self.assertEqual((r.status_code, r.data['video_link']), (200, ''))
