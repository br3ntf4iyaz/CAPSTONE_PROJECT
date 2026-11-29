import io
import shutil
import tempfile
from pathlib import Path

from django.core.files.base import ContentFile
from django.core.management import call_command
from django.test import override_settings
from rest_framework.test import APITestCase

from apps.accounts.models import AuditLog, User
from apps.verification.models import IDVerification

TMP = tempfile.mkdtemp()


@override_settings(PRIVATE_MEDIA_ROOT=Path(TMP) / 'private', MEDIA_ROOT=Path(TMP) / 'media')
class UserRemovalTests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(TMP, ignore_errors=True)

    def setUp(self):
        self.super = User.objects.create_user(email='s@t.local', password='x', role='super_admin', is_active=True)
        self.lgu = User.objects.create_user(email='l@t.local', password='x', role='lgu_admin', is_active=True)
        self.lgu2 = User.objects.create_user(email='l2@t.local', password='x', role='lgu_admin', is_active=True)
        self.youth = User.objects.create_user(email='y@t.local', password='x', role='youth', is_active=True)

    def _with_photos(self, user):
        v = IDVerification.objects.create(user=user, id_type='national_id')
        v.id_image.save('a.jpg', ContentFile(b'id'))
        v.selfie_image.save('b.jpg', ContentFile(b'me'))
        return [Path(v.id_image.path), Path(v.selfie_image.path)]

    def test_admin_deletes_a_youth_and_the_id_photos_go_too(self):
        paths = self._with_photos(self.youth)
        self.assertTrue(all(p.exists() for p in paths))
        self.client.force_authenticate(User.objects.get(pk=self.lgu.pk))
        r = self.client.delete(f'/api/auth/admin/users/{self.youth.pk}/')
        self.assertEqual(r.status_code, 204)
        self.assertFalse(User.objects.filter(pk=self.youth.pk).exists())
        self.assertFalse(any(p.exists() for p in paths))
        log = AuditLog.objects.filter(action='user_deleted').latest('id')
        self.assertEqual(log.details['target_email'], 'y@t.local')
        self.assertEqual(log.details['files_removed'], 2)

    def test_cannot_delete_yourself(self):
        self.client.force_authenticate(User.objects.get(pk=self.lgu.pk))
        self.assertEqual(self.client.delete(f'/api/auth/admin/users/{self.lgu.pk}/').status_code, 403)

    def test_an_lgu_admin_cannot_suspend_or_delete_another_staff_account(self):
        self.client.force_authenticate(User.objects.get(pk=self.lgu.pk))
        self.assertEqual(self.client.post(f'/api/auth/admin/users/{self.lgu2.pk}/deactivate/').status_code, 403)
        self.assertEqual(self.client.delete(f'/api/auth/admin/users/{self.lgu2.pk}/').status_code, 403)
        self.assertEqual(self.client.delete(f'/api/auth/admin/users/{self.super.pk}/').status_code, 403)
        self.assertTrue(User.objects.filter(pk=self.lgu2.pk, is_active=True).exists())

    def test_super_admin_can_suspend_and_the_suspended_cannot_use_the_api(self):
        self.client.force_authenticate(User.objects.get(pk=self.super.pk))
        self.assertEqual(self.client.post(f'/api/auth/admin/users/{self.youth.pk}/deactivate/').status_code, 200)
        self.assertFalse(User.objects.get(pk=self.youth.pk).is_active)
        self.assertEqual(self.client.post(f'/api/auth/admin/users/{self.youth.pk}/activate/').status_code, 200)
        self.assertTrue(User.objects.get(pk=self.youth.pk).is_active)

    def test_purge_lists_first_and_keeps_staff_and_active(self):
        ghost = User.objects.create_user(email='ghost@t.local', password='x', role='youth', is_active=False)
        self.lgu2.is_active = False
        self.lgu2.save()
        paths = self._with_photos(ghost)
        out = io.StringIO()
        call_command('purge_inactive_users', stdout=out)   # no --yes: only a list
        self.assertTrue(User.objects.filter(pk=ghost.pk).exists())
        self.assertIn('ghost@t.local', out.getvalue())
        call_command('purge_inactive_users', yes=True, stdout=io.StringIO())
        self.assertFalse(User.objects.filter(pk=ghost.pk).exists())
        self.assertFalse(any(p.exists() for p in paths))
        self.assertTrue(User.objects.filter(pk=self.lgu2.pk).exists())   # an inactive staff account is never purged
        self.assertTrue(User.objects.filter(pk=self.youth.pk).exists())
