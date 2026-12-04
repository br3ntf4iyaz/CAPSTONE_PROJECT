from datetime import timedelta

from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.youth_orgs.models import YouthOrganization

URL = '/api/youth-orgs/registry/stats/?scope=actual'


class OrganizationKindStatsTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(email='ad@t.local', password='x', role='lgu_admin')
        later = timezone.localdate() + timedelta(days=400)

        def org(name, kind, state, **extra):
            return YouthOrganization.objects.create(name=name, org_kind=kind, app_status=state, barangay='Cotta', registration_valid_until=later, **extra)

        org('Youth A', 'yo', 'approved', lifecycle='active')
        org('Youth B', 'yo', 'submitted')
        org('Serving A', 'yso', 'approved', lifecycle='active')
        org('Serving B', 'yso', 'returned')
        org('Draft', 'yso', 'draft')
        org('Demo', 'yo', 'approved', is_demo=True)
        org('Old entry', '', 'approved')

    def test_the_two_kinds_are_counted_apart_without_drafts_or_demonstrations(self):
        self.client.force_authenticate(self.admin)
        k = self.client.get(URL).data['kinds']
        self.assertEqual((k['yo']['registered'], k['yo']['waiting'], k['yo']['active']), (1, 1, 1))
        self.assertEqual((k['yso']['registered'], k['yso']['returned'], k['yso']['waiting']), (1, 1, 0))
        self.assertEqual([o['name'] for o in k['yso']['organizations']], ['Serving A', 'Serving B'])
        self.assertEqual(k['unclassified'], 1)

    def test_only_lydo(self):
        self.assertEqual(self.client.get(URL).status_code, 401)
