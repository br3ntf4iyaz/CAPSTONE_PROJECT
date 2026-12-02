from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

User = get_user_model()


class MeCannotChangeProtectedFieldsTests(TestCase):
    """A person edits their own name and photo through /auth/me/. Role, type, email and verification are never theirs to change."""

    def setUp(self):
        self.user = User.objects.create_user(email='me@t.local', password='x', role='youth', first_name='Me', last_name='T',
                                             is_active=True, is_email_verified=False)
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def test_role_type_email_and_verification_cannot_be_changed(self):
        r = self.client.patch('/api/auth/me/', {
            'role': 'super_admin', 'youth_type': 'sk', 'email': 'new@t.local', 'is_email_verified': True,
        }, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.user.refresh_from_db()
        self.assertEqual(self.user.role, 'youth')
        self.assertEqual(self.user.youth_type, 'general_youth')
        self.assertEqual(self.user.email, 'me@t.local')
        self.assertFalse(self.user.is_email_verified)

    def test_the_name_can_still_be_changed(self):
        r = self.client.patch('/api/auth/me/', {'first_name': 'Maria', 'last_name': 'Santos'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.user.refresh_from_db()
        self.assertEqual((self.user.first_name, self.user.last_name), ('Maria', 'Santos'))

    def test_an_admin_cannot_raise_their_own_role_here_either(self):
        admin = User.objects.create_user(email='ad@t.local', password='x', role='lgu_admin', is_active=True)
        c = APIClient()
        c.force_authenticate(admin)
        c.patch('/api/auth/me/', {'role': 'super_admin'}, format='json')
        admin.refresh_from_db()
        self.assertEqual(admin.role, 'lgu_admin')
