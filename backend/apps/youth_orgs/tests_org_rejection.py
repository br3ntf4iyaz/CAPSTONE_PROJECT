from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.notifications.models import Notification
from apps.verification.models import IDVerification

from .models import OrgMembershipApplication, YouthOrganization

User = get_user_model()


class OrgRejectionTests(TestCase):
    """LYDO can reject an organization; the people tied to it keep seeing it, are told, and the notice opens it."""

    def setUp(self):
        self.admin = User.objects.create_user(email='ad@t.local', password='x', role='lgu_admin', is_active=True)
        self.member = User.objects.create_user(email='m@t.local', password='x', role='youth', is_active=True)
        self.waiting = User.objects.create_user(email='w@t.local', password='x', role='youth', is_active=True)
        self.stranger = User.objects.create_user(email='s@t.local', password='x', role='youth', is_active=True)
        for u in (self.member, self.waiting, self.stranger):
            IDVerification.objects.update_or_create(user=u, defaults={'status': 'approved'})
        self.org = YouthOrganization.objects.create(name='Kaya Natin Test', classification='community_based', sub_classification='youth_org',
                                                    is_active=True, status='approved')   # entered by LYDO: no officer account
        OrgMembershipApplication.objects.create(organization=self.org, applicant=self.member, status='accepted')
        OrgMembershipApplication.objects.create(organization=self.org, applicant=self.waiting, status='pending')
        self.client_for = lambda u: self._client(u)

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

    def test_the_directory_tells_each_person_where_they_stand(self):
        rows = {o['id']: o for o in self._client(self.member).get('/api/youth-orgs/').json()}
        self.assertEqual(rows[self.org.pk]['my_membership']['status'], 'accepted')
        self.assertEqual(self._client(self.waiting).get(f'/api/youth-orgs/{self.org.pk}/').json()['my_membership']['status'], 'pending')
        self.assertIsNone(self._client(self.stranger).get(f'/api/youth-orgs/{self.org.pk}/').json()['my_membership'])

    def test_a_rejected_organization_stays_visible_to_its_members_and_applicants_only(self):
        self.assertEqual(self.reject().status_code, 200)
        self.assertIn(self.org.pk, self.ids(self.member))
        self.assertIn(self.org.pk, self.ids(self.waiting))
        self.assertNotIn(self.org.pk, self.ids(self.stranger))      # the public does not see it
        self.assertNotIn(self.org.pk, self.ids(None))
        one = self._client(self.member).get(f'/api/youth-orgs/{self.org.pk}/').json()
        self.assertTrue(one['not_approved'])
        self.assertEqual(one['lydo_note'], 'Not confirmed yet.')    # they can read why
        self.assertEqual(self._client(self.stranger).get(f'/api/youth-orgs/{self.org.pk}/').status_code, 404)

    def test_members_and_applicants_are_notified_once_and_the_notice_opens_the_organization(self):
        self.reject()
        for u in (self.member, self.waiting):
            n = Notification.objects.get(user=u, title__contains='was not approved by LYDO')
            self.assertEqual(n.link, f'/organizations?org={self.org.pk}')
            self.assertIn('Not confirmed yet.', n.message)
        self.assertFalse(Notification.objects.filter(user=self.stranger).exists())
        self.reject('A second note.')   # "Reject again" does not repeat the notice
        self.assertEqual(Notification.objects.filter(user=self.member, title__contains='was not approved by LYDO').count(), 1)

    def test_nobody_can_apply_to_an_organization_that_is_not_approved(self):
        self.reject()
        r = self._client(self.waiting).post(f'/api/youth-orgs/{self.org.pk}/apply/', {'consent': 'true'}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.json()['code'], 'org_not_approved')

    def test_approving_again_tells_them_and_brings_it_back_to_everyone(self):
        self.reject()
        ok = self._client(self.admin).post(f'/api/youth-orgs/{self.org.pk}/approve/', {'registration_category': 'lydo'}, format='json')
        self.assertEqual(ok.status_code, 200)
        self.assertIn(self.org.pk, self.ids(self.stranger))
        self.assertTrue(Notification.objects.filter(user=self.member, title__contains='approved again').exists())

    def test_membership_decisions_open_the_organization_from_the_notice(self):
        from . import membership
        app = OrgMembershipApplication.objects.get(applicant=self.waiting)
        membership.decide(app, 'declined', self.admin, 'Please complete your details.')
        n = Notification.objects.get(user=self.waiting, title='Membership not approved')
        self.assertEqual(n.link, f'/organizations?org={self.org.pk}')
