import io

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from PIL import Image
from rest_framework.test import APIClient, APITestCase

from .models import IDVerification

User = get_user_model()


def jpeg():
    buf = io.BytesIO()
    Image.new('RGB', (40, 40), (10, 120, 200)).save(buf, 'JPEG')
    return buf.getvalue()


class MyVerifiedCardTests(TestCase):
    def setUp(self):
        import tempfile
        from django.conf import settings
        self._tmp = tempfile.mkdtemp()
        self._ctx = override_settings(PRIVATE_MEDIA_ROOT=self._tmp)
        self._ctx.enable()
        self.person = User.objects.create_user(email='p@t.local', password='x', role='youth', is_active=True)
        self.other = User.objects.create_user(email='o@t.local', password='x', role='youth', is_active=True)
        self.v = IDVerification.objects.create(
            user=self.person, id_type='national_id', status='approved',
            id_image=SimpleUploadedFile('f.jpg', jpeg(), 'image/jpeg'),
            id_back_image=SimpleUploadedFile('b.jpg', jpeg(), 'image/jpeg'),
            selfie_image=SimpleUploadedFile('s.jpg', jpeg(), 'image/jpeg'),
            ocr_result={'id_number_norm': '1234567890123456'},
        )
        self.c = APIClient()
        self.c.force_authenticate(self.person)

    def tearDown(self):
        self._ctx.disable()
        import shutil
        shutil.rmtree(self._tmp, ignore_errors=True)

    def test_the_status_gives_the_card_its_facts_and_only_the_last_4_of_the_number(self):
        data = self.c.get('/api/verification/').data
        self.assertEqual(data['id_number_masked'], '••••3456')
        self.assertTrue(data['verified_at'])
        self.assertNotIn('1234567890', str(data))

    def test_the_owner_of_a_verified_account_can_open_the_front_of_the_id_and_the_selfie_never_cached(self):
        for which in ('id_image', 'selfie_image'):
            r = self.c.get(f'/api/verification/mine/file/{which}/')
            self.assertEqual(r.status_code, 200, which)
            self.assertIn('no-store', r['Cache-Control'])

    def test_the_back_of_the_id_and_the_residency_document_are_never_given(self):
        for which in ('id_back_image', 'residency_doc', '..'):
            self.assertEqual(self.c.get(f'/api/verification/mine/file/{which}/').status_code, 404, which)

    def test_someone_else_gets_nothing_and_so_does_an_account_that_is_not_verified(self):
        other = APIClient()
        other.force_authenticate(self.other)
        self.assertEqual(other.get('/api/verification/mine/file/id_image/').status_code, 404)
        self.v.status = 'reviewing'
        self.v.save()
        self.assertEqual(self.c.get('/api/verification/mine/file/id_image/').status_code, 404)
        self.assertIsNone(self.c.get('/api/verification/').data['verified_at'])

    def test_the_status_says_whether_the_name_and_the_face_matched(self):
        IDVerification.objects.filter(pk=self.v.pk).update(ai_name_match=True, ai_face_match=True, decision_flags=['face_fair'], auto_approved=True)
        self.c.force_authenticate(User.objects.get(pk=self.person.pk))  # a fresh copy: the first one cached the old row
        data = self.c.get('/api/verification/').data
        self.assertTrue(data['ai_name_match'])
        self.assertTrue(data['ai_face_match'])
        self.assertEqual(data['decision_flags'], ['face_fair'])
        self.assertTrue(data['auto_approved'])


class MyAvatarTests(APITestCase):
    def test_returns_my_own_photo_and_nobody_else_s(self):
        import shutil, tempfile
        from io import BytesIO
        from PIL import Image
        from django.core.files.base import ContentFile
        from django.test import override_settings
        tmp = tempfile.mkdtemp()
        try:
            with override_settings(MEDIA_ROOT=tmp):
                me = get_user_model().objects.create_user(email='av@t.local', password='x', role='youth', is_active=True, is_email_verified=True)
                b = BytesIO(); Image.new('RGB', (4, 4), 'red').save(b, 'PNG')
                me.avatar.save('a.png', ContentFile(b.getvalue()))
                self.client.force_authenticate(get_user_model().objects.get(pk=me.pk))
                r = self.client.get('/api/verification/mine/avatar/')
                self.assertEqual(r.status_code, 200)
                self.assertEqual(r['Content-Type'], 'image/png')
                self.assertIn('no-store', r['Cache-Control'])
                b''.join(r.streaming_content)
                # a person without a photo gets 404; nobody can ask for another person's photo (there is no id in the address)
                other = get_user_model().objects.create_user(email='av2@t.local', password='x', role='youth', is_active=True, is_email_verified=True)
                self.client.force_authenticate(get_user_model().objects.get(pk=other.pk))
                self.assertEqual(self.client.get('/api/verification/mine/avatar/').status_code, 404)
                self.client.force_authenticate(None)
                self.assertIn(self.client.get('/api/verification/mine/avatar/').status_code, (401, 403))
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
