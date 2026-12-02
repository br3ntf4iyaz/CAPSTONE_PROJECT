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
        r = self.send(self.other, {'sticker': 'mabuhay'})
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.data['sticker'], 'mabuhay')
        self.assertEqual(r.data['sticker_label'], 'Mabuhay!')
        self.assertEqual(r.data['content'], '')

    def test_text_sent_with_a_sticker_is_dropped(self):
        r = self.send(self.other, {'sticker': 'puso', 'content': 'hi'})
        self.assertEqual(r.status_code, 201)
        self.assertEqual(CommunityComment.objects.get(pk=r.data['id']).content, '')

    def test_a_sticker_that_is_not_in_the_pack_is_refused(self):
        for bad in ('../../x', 'http://evil.example/a.gif', 'MABUHAY', 'nope'):
            self.assertEqual(self.send(self.other, {'sticker': bad}).status_code, 400, bad)
        self.assertEqual(CommunityComment.objects.count(), 0)

    def test_a_comment_still_needs_text_or_a_sticker(self):
        self.assertEqual(self.send(self.other, {'content': '   '}).status_code, 400)

    def test_the_sticker_shows_in_the_list(self):
        self.send(self.other, {'sticker': 'chami'})
        self.client.force_authenticate(self.owner)
        rows = self.client.get(self.url).json()
        self.assertEqual([x['sticker'] for x in rows], ['chami'])

    def test_the_owner_is_told_about_a_sticker(self):
        self.send(self.other, {'sticker': 'galing'})
        n = Notification.objects.get(user=self.owner, notification_type='community_comment')
        self.assertEqual(n.message, 'Sent a sticker: Ang galing!')

    def test_a_reply_can_be_a_sticker(self):
        parent = self.send(self.owner, {'content': 'first'}).data['id']
        r = self.send(self.other, {'sticker': 'salamat', 'parent': parent})
        self.assertEqual(r.status_code, 201)
        n = Notification.objects.get(user=self.owner, notification_type='community_reply')
        self.assertEqual(n.message, 'Sent a sticker: Salamat!')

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
