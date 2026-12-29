from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from .models import YouthOrganization

User = get_user_model()


class OrgRejectionTests(TestCase):
    """LYDO can reject an organization: it leaves the public directory, and returns when LYDO approves it again."""

    def setUp(self):
        self.admin = User.objects.create_user(email='ad@t.local', password='x', role='lgu_admin', is_active=True)
        self.youth = User.objects.create_user(email='s@t.local', password='x', role='youth', is_active=True)
        self.org = YouthOrganization.objects.create(name='Kaya Natin Test', classification='community_based', sub_classification='youth_org',
                                                    is_active=True, status='approved')

    def _client(self, user):
        c = APIClient()
        if user:
            c.force_authenticate(User.objects.get(pk=user.pk))
        return c

    def reject(self, note='Not confirmed yet.'):
        return self._client(self.admin).post(f'/api/youth-orgs/{self.org.pk}/reject/', {'admin_notes': note}, format='json')

    def ids(self, user):
        data = self._client(user).get('/api/youth-orgs/').json()
        return [o['id'] for o in (data['results'] if isinstance(data, dict) else data)]

    def test_a_rejected_organization_is_not_in_the_public_directory(self):
        self.assertIn(self.org.pk, self.ids(self.youth))
        self.assertEqual(self.reject().status_code, 200)
        self.assertNotIn(self.org.pk, self.ids(self.youth))
        self.assertNotIn(self.org.pk, self.ids(None))
        self.assertEqual(self._client(self.youth).get(f'/api/youth-orgs/{self.org.pk}/').status_code, 404)
        self.assertIn(self.org.pk, self.ids(self.admin))   # LYDO still sees it

    def test_a_rejection_needs_a_reason(self):
        r = self._client(self.admin).post(f'/api/youth-orgs/{self.org.pk}/reject/', {}, format='json')
        self.assertEqual(r.status_code, 400)

    def test_approving_again_brings_it_back_to_everyone(self):
        self.reject()
        ok = self._client(self.admin).post(f'/api/youth-orgs/{self.org.pk}/approve/', {'registration_category': 'lydo'}, format='json')
        self.assertEqual(ok.status_code, 200)
        self.assertIn(self.org.pk, self.ids(self.youth))
