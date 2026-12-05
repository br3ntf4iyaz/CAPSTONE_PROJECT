import json

from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.community.models import CommunityPost

LINK = 'https://youtu.be/dQw4w9WgXcQ'


class CaptionIsOptionalTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='y@example.com', password='p', is_email_verified=True)
        self.client.force_authenticate(self.user)

    def create(self, **data):
        return self.client.post('/api/community/posts/', data, format='multipart')

    def photo(self):
        from io import BytesIO
        from PIL import Image
        out = BytesIO()
        Image.new('RGB', (4, 4)).save(out, 'PNG')
        return SimpleUploadedFile('p.png', out.getvalue(), content_type='image/png')

    def test_a_link_or_photo_needs_no_words(self):
        for data in ({'video_link': LINK}, {'content': '   ', 'images': self.photo()}):
            r = self.create(**data)
            self.assertEqual(r.status_code, 201, r.data)

    def test_a_post_with_nothing_is_refused(self):
        for data in ({}, {'content': '  '}):
            self.assertEqual(self.create(**data).status_code, 400)
        self.assertFalse(CommunityPost.objects.exists())

    def test_editing_never_leaves_an_empty_post(self):
        self.create(video_link=LINK)
        url = f'/api/community/posts/{CommunityPost.objects.get().pk}/'
        self.assertEqual(self.client.patch(url, {'content': ''}, format='json').status_code, 200)
        self.assertEqual(self.client.patch(url, {'content': '', 'video_link': ''}, format='json').status_code, 400)
        self.assertEqual(self.client.patch(url, {'content': 'Words', 'video_link': ''}, format='json').status_code, 200)
        self.assertEqual(self.client.patch(url, {'content': ''}, format='json').status_code, 400)

    def test_removing_the_only_photo_needs_words(self):
        self.create(images=self.photo())
        post = CommunityPost.objects.get()
        url = f'/api/community/posts/{post.pk}/'
        self.assertEqual(self.client.patch(url, {'content': '', 'order': '[]'}, format='multipart').status_code, 400)
        self.assertEqual(post.images.count(), 1)
        keep = json.dumps([f'e:{post.images.get().pk}'])
        self.assertEqual(self.client.patch(url, {'content': '', 'order': keep}, format='multipart').status_code, 200)
