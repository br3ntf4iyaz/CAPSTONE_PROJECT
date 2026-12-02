import json
import shutil
import tempfile
from io import BytesIO
from pathlib import Path

from django.core.files.base import ContentFile
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from PIL import Image
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.community.models import CommunityPost, CommunityPostImage
from .testing import verified_user

TMP = tempfile.mkdtemp()


def png(color='red'):
    b = BytesIO()
    Image.new('RGB', (4, 4), color).save(b, 'PNG')
    return b.getvalue()


@override_settings(MEDIA_ROOT=Path(TMP) / 'media')
class EditPhotosTests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(TMP, ignore_errors=True)

    def setUp(self):
        self.me = verified_user(email='me@t.local', password='x', role='youth', is_active=True, is_email_verified=True)
        self.other = verified_user(email='o@t.local', password='x', role='youth', is_active=True, is_email_verified=True)
        self.post = CommunityPost.objects.create(author=self.me, content='hello')
        self.imgs = []
        for i, c in enumerate(['red', 'green', 'blue']):
            im = CommunityPostImage.objects.create(post=self.post, order=i)
            im.image.save(f'{c}.png', ContentFile(png(c)))
            self.imgs.append(im)

    def edit(self, order, files=(), content='hello', user=None):
        self.client.force_authenticate(User.objects.get(pk=(user or self.me).pk))
        data = {'content': content, 'order': json.dumps(order)}
        if files:
            data['images'] = [SimpleUploadedFile(f'n{i}.png', png('yellow'), content_type='image/png') for i in range(files)]
        return self.client.patch(f'/api/community/posts/{self.post.pk}/', data, format='multipart')

    def ids(self):
        return [i.id for i in CommunityPostImage.objects.filter(post=self.post)]

    def test_remove_one_photo_keeps_the_others_and_deletes_the_file(self):
        a, b, c = self.imgs
        gone = Path(b.image.path)
        with self.captureOnCommitCallbacks(execute=True):
            r = self.edit([f'e:{a.id}', f'e:{c.id}'])
        self.assertEqual(r.status_code, 200)
        self.assertEqual(self.ids(), [a.id, c.id])
        self.assertFalse(gone.exists())
        self.assertEqual([i['id'] for i in r.json()['images']], [a.id, c.id])

    def test_reorder_and_add_new_photos(self):
        a, b, c = self.imgs
        r = self.edit([f'e:{c.id}', 'n:0', f'e:{a.id}', f'e:{b.id}', 'n:1'], files=2)
        self.assertEqual(r.status_code, 200)
        rows = list(CommunityPostImage.objects.filter(post=self.post).order_by('order'))
        self.assertEqual(len(rows), 5)
        self.assertEqual([rows[0].id, rows[2].id, rows[3].id], [c.id, a.id, b.id])
        self.assertEqual([x.order for x in rows], [0, 1, 2, 3, 4])

    def test_invalid_orders_change_nothing(self):
        a, b, c = self.imgs
        before = self.ids()
        for bad in ([f'e:{a.id}', f'e:{a.id}'], ['e:999999'], ['n:0'], ['x:1'], ['e:abc']):
            self.assertEqual(self.edit(bad).status_code, 400, bad)
        self.assertEqual(self.ids(), before)
        # somebody else's photo id from another post is not accepted either
        foreign = CommunityPost.objects.create(author=self.other, content='x')
        fi = CommunityPostImage.objects.create(post=foreign)
        fi.image.save('f.png', ContentFile(png()))
        self.assertEqual(self.edit([f'e:{fi.id}']).status_code, 400)
        self.assertEqual(self.ids(), before)

    def test_only_the_writer_or_an_admin_can_edit_photos(self):
        self.assertEqual(self.edit([f'e:{self.imgs[0].id}'], user=self.other).status_code, 403)
        self.assertEqual(len(self.ids()), 3)

    def test_editing_only_the_text_still_works_without_an_order(self):
        self.client.force_authenticate(User.objects.get(pk=self.me.pk))
        r = self.client.patch(f'/api/community/posts/{self.post.pk}/', {'content': 'new words'}, format='json')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(len(self.ids()), 3)
