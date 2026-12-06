import io
import tempfile

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from PIL import Image
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.notifications.models import Notification

from .models import CommunityComment, CommunityPost
from .stickers import STICKERS
from .testing import verified_user


def make_user(email, first):
    return verified_user(email=email, password='p', role='youth', first_name=first, last_name='Test',
                                    youth_type='general_youth', is_active=True, is_email_verified=True)


class StickerCommentTests(APITestCase):
    def setUp(self):
        self.owner = make_user('owner@x.com', 'Olga')
        self.other = make_user('other@x.com', 'Omar')
        self.post = CommunityPost.objects.create(author=self.owner, content='hello')
        self.url = f'/api/community/posts/{self.post.id}/comments/'

    def send(self, user, data):
        self.client.force_authenticate(user)
        return self.client.post(self.url, data, format='json')

    def test_a_sticker_can_be_sent_without_text(self):
        r = self.send(self.other, {'sticker': 'm_party'})
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.data['sticker'], 'm_party')
        self.assertEqual(r.data['sticker_label'], 'Party')
        self.assertEqual(r.data['content'], '')

    def test_text_sent_with_a_sticker_is_dropped(self):
        r = self.send(self.other, {'sticker': 'm_heart', 'content': 'hi'})
        self.assertEqual(r.status_code, 201)
        self.assertEqual(CommunityComment.objects.get(pk=r.data['id']).content, '')

    def test_a_sticker_that_is_not_in_the_pack_is_refused(self):
        for bad in ('../../x', 'http://evil.example/a.gif', 'MABUHAY', 'nope'):
            self.assertEqual(self.send(self.other, {'sticker': bad}).status_code, 400, bad)
        self.assertEqual(CommunityComment.objects.count(), 0)

    def test_the_first_pack_can_no_longer_be_sent_but_old_comments_keep_their_name(self):
        self.assertEqual(self.send(self.other, {'sticker': 'mabuhay'}).status_code, 400)
        CommunityComment.objects.create(post=self.post, author=self.other, sticker='mabuhay')
        self.assertEqual(self.client.get(self.url).json()[0]['sticker_label'], 'Mabuhay!')

    def test_a_comment_still_needs_text_or_a_sticker(self):
        self.assertEqual(self.send(self.other, {'content': '   '}).status_code, 400)

    def test_the_sticker_shows_in_the_list(self):
        self.send(self.other, {'sticker': 'm_yum'})
        self.client.force_authenticate(self.owner)
        rows = self.client.get(self.url).json()
        self.assertEqual([x['sticker'] for x in rows], ['m_yum'])

    def test_the_owner_is_told_about_a_sticker(self):
        self.send(self.other, {'sticker': 'm_clap'})
        n = Notification.objects.get(user=self.owner, notification_type='community_comment')
        self.assertEqual(n.message, 'Sent a sticker: Applause')

    def test_a_reply_can_be_a_sticker(self):
        parent = self.send(self.owner, {'content': 'first'}).data['id']
        r = self.send(self.other, {'sticker': 'm_pray', 'parent': parent})
        self.assertEqual(r.status_code, 201)
        n = Notification.objects.get(user=self.owner, notification_type='community_reply')
        self.assertEqual(n.message, 'Sent a sticker: Thank you')

    def test_every_sticker_of_the_pack_has_a_picture_in_the_frontend(self):
        import os
        folder = os.path.join(os.path.dirname(__file__), '..', '..', '..', 'frontend', 'public', 'stickers')
        if not os.path.isdir(folder):
            self.skipTest('frontend folder not available')
        missing = [k for k in STICKERS if not os.path.exists(os.path.join(folder, f'{k}.svg'))]
        self.assertEqual(missing, [])

    def test_there_is_no_picture_without_a_sticker_in_the_pack(self):
        import os
        folder = os.path.join(os.path.dirname(__file__), '..', '..', '..', 'frontend', 'public', 'stickers')
        if not os.path.isdir(folder):
            self.skipTest('frontend folder not available')
        extra = [f for f in os.listdir(folder) if f.endswith('.svg') and f[:-4] not in STICKERS]
        self.assertEqual(extra, [])

    def test_every_moving_sticker_and_gif_has_its_file(self):
        import os
        from .stickers import GIFS, MOVING
        public = os.path.join(os.path.dirname(__file__), '..', '..', '..', 'frontend', 'public')
        if not os.path.isdir(public):
            self.skipTest('frontend folder not available')
        for folder, names in ((('stickers', 'moving'), MOVING), (('gifs',), GIFS)):
            found = {f[:-5] for f in os.listdir(os.path.join(public, *folder)) if f.endswith('.webp')}
            self.assertEqual(found, set(names))

    def test_a_gif_a_moving_sticker_and_an_avatar_sticker_can_be_sent(self):
        for key in ('gif_congrats', 'm_party', 'av_hello'):
            self.assertEqual(self.send(self.other, {'sticker': key}).status_code, 201, key)
        messages = list(Notification.objects.filter(user=self.owner).values_list('message', flat=True))
        self.assertIn('Sent a GIF: Congrats!', messages)


@override_settings(MEDIA_ROOT=tempfile.mkdtemp())
class AttachedCommentTests(APITestCase):
    def setUp(self):
        self.owner = make_user('owner2@x.com', 'Olga')
        self.other = make_user('other2@x.com', 'Omar')
        self.post = CommunityPost.objects.create(author=self.owner, content='hello')
        self.url = f'/api/community/posts/{self.post.id}/comments/'

    def send(self, data):
        self.client.force_authenticate(self.other)
        return self.client.post(self.url, data, format='multipart')

    @staticmethod
    def photo(name='p.png'):
        buffer = io.BytesIO()
        Image.new('RGB', (8, 8), 'red').save(buffer, 'PNG')
        return SimpleUploadedFile(name, buffer.getvalue(), content_type='image/png')

    @staticmethod
    def video():
        return SimpleUploadedFile('v.mp4', b'\x00\x00\x00\x18ftypmp42' + b'0' * 64, content_type='video/mp4')

    def test_a_photo_can_be_sent_without_words(self):
        r = self.send({'image': self.photo()})
        self.assertEqual(r.status_code, 201, r.data)
        self.assertIn('/media/community_comments/', r.data['image_url'])
        self.assertEqual(Notification.objects.get(user=self.owner, notification_type='community_comment').message, 'Sent a photo.')

    def test_a_video_can_be_sent_with_words(self):
        r = self.send({'video': self.video(), 'content': 'look'})
        self.assertEqual(r.status_code, 201, r.data)
        self.assertIn('/media/videos/comments/', r.data['video_url'])
        self.assertEqual(r.data['content'], 'look')

    def test_a_file_that_is_not_a_picture_or_video_is_refused(self):
        self.assertEqual(self.send({'image': SimpleUploadedFile('x.png', b'<script>')}).status_code, 400)
        self.assertEqual(self.send({'video': SimpleUploadedFile('x.mp4', b'<script></script>')}).status_code, 400)
        self.assertEqual(CommunityComment.objects.count(), 0)

    def test_only_one_thing_can_be_attached(self):
        self.assertEqual(self.send({'image': self.photo(), 'sticker': 'm_heart'}).status_code, 400)
        self.assertEqual(self.send({'image': self.photo(), 'video': self.video()}).status_code, 400)

    def test_the_file_leaves_the_disk_with_the_comment(self):
        comment = CommunityComment.objects.get(pk=self.send({'image': self.photo()}).data['id'])
        storage, name = comment.image.storage, comment.image.name
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.client.delete(f'{self.url}{comment.id}/').status_code, 204)
        self.assertFalse(storage.exists(name))

    def test_a_deleted_comment_with_replies_loses_its_file(self):
        comment = CommunityComment.objects.get(pk=self.send({'image': self.photo()}).data['id'])
        self.send({'content': 'reply', 'parent': comment.id})
        storage, name = comment.image.storage, comment.image.name
        self.assertEqual(self.client.delete(f'{self.url}{comment.id}/').status_code, 204)
        self.assertFalse(storage.exists(name))
        comment.refresh_from_db()
        self.assertTrue(comment.is_deleted)
        self.assertFalse(comment.image)
