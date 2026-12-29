import shutil
import tempfile
from importlib import import_module

from django.apps import apps as real_apps
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.notifications.models import Notification
from apps.verification.models import IDVerification

from .models import SKBarangay, SKRepresentativeRequest, SKRequirement

User = get_user_model()
TMP = tempfile.mkdtemp()


def pdf(name='doc.pdf'):
    return SimpleUploadedFile(name, b'%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF', content_type='application/pdf')


def sk_official(email, barangay='Barangay A', verified=True):
    u = User.objects.create_user(email=email, password='x', role='youth', youth_type='sk', first_name=email.split('@')[0].title(), last_name='Official', is_active=True)
    u.profile.barangay = barangay
    u.profile.save()
    if verified:
        IDVerification.objects.create(user=u, id_type='umid', status='approved')
    return u


def client(user):
    c = APIClient()
    c.force_authenticate(user)
    return c


@override_settings(MEDIA_ROOT=TMP, PRIVATE_MEDIA_ROOT=TMP)
class RepresentativeTests(TestCase):
    """One SK account submits for a barangay; LYDO decides who."""

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(TMP, ignore_errors=True)

    def setUp(self):
        self.b = SKBarangay.objects.create(barangay_name='Barangay A', sk_chairperson='Chair A')
        self.admin = User.objects.create_user(email='ad@t.local', password='x', role='lgu_admin', is_active=True)
        self.chair = sk_official('chair@t.local')
        self.kagawad = sk_official('kagawad@t.local')
        self.b.representative = self.chair
        self.b.save()
        self.req = SKRequirement.objects.create(barangay=self.b, requirement_type='annex_h')

    def upload(self, user):
        return client(user).post(f'/api/sk-requirements/requirements/{self.req.pk}/upload/', {'file': pdf()}, format='multipart')

    def test_only_the_representative_submits_and_the_others_can_look(self):
        self.assertEqual(self.upload(self.chair).status_code, 200)
        denied = self.upload(self.kagawad)
        self.assertEqual((denied.status_code, denied.data['code']), (403, 'not_representative'))
        mine = client(self.kagawad).get('/api/sk-requirements/requirements/mine/').data
        self.assertTrue(all(not r['can_submit'] for r in mine['requirements']))
        self.assertEqual(mine['representative']['representative']['name'], 'Chair Official')
        self.assertFalse(mine['representative']['representative']['is_me'])
        self.assertTrue(any(r['can_submit'] for r in client(self.chair).get('/api/sk-requirements/requirements/mine/').data['requirements']))

    def test_the_others_cannot_withdraw_or_delete_a_draft_either(self):
        self.assertEqual(self.upload(self.chair).status_code, 200)
        self.assertEqual(client(self.kagawad).post(f'/api/sk-requirements/requirements/{self.req.pk}/withdraw/').status_code, 403)
        self.assertEqual(client(self.kagawad).post(f'/api/sk-requirements/requirements/{self.req.pk}/discard-draft/').status_code, 403)

    def test_the_rcb_and_the_mil_follow_the_same_rule(self):
        data = {'category': 'quarterly_cash', 'year': 2026, 'quarter': 1, 'file': pdf()}
        r = client(self.kagawad).post('/api/compliance/sk/records/', data, format='multipart')
        self.assertEqual((r.status_code, r.data['code']), (403, 'not_representative'))
        data['file'] = pdf()
        self.assertEqual(client(self.chair).post('/api/compliance/sk/records/', data, format='multipart').status_code, 201)

    def test_a_barangay_with_no_representative_cannot_be_submitted_for(self):
        self.b.representative = None
        self.b.save()
        self.assertEqual(self.upload(self.chair).status_code, 403)
        self.assertIsNone(client(self.chair).get('/api/sk-requirements/representative/').data['representative'])

    def test_an_sk_asks_and_lydo_approves_and_the_role_moves(self):
        c = client(self.kagawad)
        card = c.get('/api/sk-requirements/representative/').data
        self.assertTrue(card['can_request'])
        self.assertEqual(c.post('/api/sk-requirements/representative/', {'position': 'SK Secretary'}, format='json').status_code, 201)
        self.assertEqual(c.post('/api/sk-requirements/representative/', {}, format='json').status_code, 409)   # one request at a time
        self.assertTrue(Notification.objects.filter(user=self.admin, title='SK representative request').exists())
        a = client(self.admin)
        listed = a.get('/api/sk-requirements/representative/requests/').data
        self.assertEqual([(r['name'], r['barangay'], r['current_representative']) for r in listed['pending']], [('Kagawad Official', 'Barangay A', 'Chair Official')])
        rid = listed['pending'][0]['id']
        self.assertEqual(client(self.chair).post(f'/api/sk-requirements/representative/requests/{rid}/decide/', {'decision': 'approve'}, format='json').status_code, 403)
        self.assertEqual(a.post(f'/api/sk-requirements/representative/requests/{rid}/decide/', {'decision': 'approve'}, format='json').status_code, 200)
        self.b.refresh_from_db()
        self.assertEqual(self.b.representative, self.kagawad)
        self.assertEqual(self.upload(self.kagawad).status_code, 200)
        self.assertEqual(self.upload(self.chair).status_code, 403)
        self.assertTrue(Notification.objects.filter(user=self.kagawad, title='You are the SK representative').exists())
        self.assertTrue(Notification.objects.filter(user=self.chair, title='You are no longer the SK representative').exists())
        self.assertEqual(a.post(f'/api/sk-requirements/representative/requests/{rid}/decide/', {'decision': 'approve'}, format='json').status_code, 409)   # once

    def test_a_refusal_needs_a_reason_and_is_told(self):
        c = client(self.kagawad)
        c.post('/api/sk-requirements/representative/', {}, format='json')
        rid = SKRepresentativeRequest.objects.get().pk
        a = client(self.admin)
        self.assertEqual(a.post(f'/api/sk-requirements/representative/requests/{rid}/decide/', {'decision': 'reject'}, format='json').status_code, 400)
        self.assertEqual(a.post(f'/api/sk-requirements/representative/requests/{rid}/decide/', {'decision': 'reject', 'note': 'The chairperson submits.'}, format='json').status_code, 200)
        self.b.refresh_from_db()
        self.assertEqual(self.b.representative, self.chair)
        self.assertIn('The chairperson submits.', Notification.objects.get(user=self.kagawad, title='SK representative request not approved').message)
        self.assertEqual(c.get('/api/sk-requirements/representative/').data['my_request']['status'], 'rejected')
        self.assertTrue(c.get('/api/sk-requirements/representative/').data['can_request'])   # may ask again

    def test_an_unverified_account_cannot_ask_and_a_stranger_cannot_approve(self):
        unverified = sk_official('new@t.local', verified=False)
        self.assertEqual(client(unverified).post('/api/sk-requirements/representative/', {}, format='json').status_code, 403)
        self.assertEqual(client(self.kagawad).get('/api/sk-requirements/representative/requests/').status_code, 403)
        other = sk_official('other@t.local', barangay='Barangay B')
        self.assertEqual(client(other).get('/api/sk-requirements/representative/').status_code, 403)   # no council for that barangay yet

    def test_lydo_removes_the_representative(self):
        a = client(self.admin)
        self.assertEqual(a.post(f'/api/sk-requirements/representative/{self.b.pk}/remove/').status_code, 200)
        self.b.refresh_from_db()
        self.assertIsNone(self.b.representative)
        self.assertEqual(client(self.kagawad).post(f'/api/sk-requirements/representative/{self.b.pk}/remove/').status_code, 403)

    def test_approving_one_closes_the_other_requests_of_that_barangay(self):
        third = sk_official('third@t.local')
        for u in (self.kagawad, third):
            client(u).post('/api/sk-requirements/representative/', {}, format='json')
        first = SKRepresentativeRequest.objects.get(user=self.kagawad)
        client(self.admin).post(f'/api/sk-requirements/representative/requests/{first.pk}/decide/', {'decision': 'approve'}, format='json')
        self.assertEqual(SKRepresentativeRequest.objects.get(user=third).status, 'rejected')

    def test_a_barangay_with_one_verified_sk_gets_it_on_the_migration_and_one_with_several_does_not(self):
        solo = SKBarangay.objects.create(barangay_name='Barangay Solo')
        sk_official('solo@t.local', barangay='Barangay Solo')
        import_module('apps.sk_requirements.migrations.0021_assign_single_representatives').assign(real_apps, None)
        solo.refresh_from_db()
        self.b.representative = None
        self.b.save()
        import_module('apps.sk_requirements.migrations.0021_assign_single_representatives').assign(real_apps, None)
        self.b.refresh_from_db()
        self.assertEqual(solo.representative.email, 'solo@t.local')
        self.assertIsNone(self.b.representative)   # two verified SK accounts: they ask and LYDO decides

    def test_only_the_representative_is_reminded_of_what_is_due(self):
        from apps.compliance import due_reminders
        due = due_reminders.remind_on_visit
        from django.core.cache import cache
        cache.clear()
        self.assertEqual(due(self.kagawad), 0)
