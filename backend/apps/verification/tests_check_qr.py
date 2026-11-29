from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

from .models import IDVerification

User = get_user_model()


class VerificationQrTests(TestCase):
    def setUp(self):
        cache.clear()
        self.person = User.objects.create_user(email='p@t.local', password='x', first_name='Pat', last_name='Cruz', role='youth', youth_type='sk', is_active=True)
        self.v = IDVerification.objects.create(user=self.person, id_type='national_id', status='approved', ocr_result={'id_number_norm': '1234567890123456'})
        self.c = APIClient()
        self.c.force_authenticate(self.person)
        self.anon = APIClient()

    def _token(self):
        return self.c.get('/api/verification/mine/check-link/').data['token']

    def test_a_verified_person_gets_an_unguessable_code_that_stays_the_same_until_renewed(self):
        t = self._token()
        self.assertGreaterEqual(len(t), 30)
        self.assertEqual(self._token(), t)

    def test_scanning_shows_only_the_name_the_kind_of_account_and_the_date_without_signing_in(self):
        t = self._token()
        r = self.anon.get(f'/api/verification/check/{t}/')
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.data['valid'])
        self.assertEqual(r.data['name'], 'Pat Cruz')
        self.assertEqual(r.data['account_type'], 'SK Official')
        self.assertEqual(set(r.data), {'valid', 'name', 'account_type', 'verified_at'})
        self.assertNotIn('1234', str(r.data))
        self.assertIn('no-store', r['Cache-Control'])

    def test_each_scan_is_counted_so_the_owner_can_see_how_often_it_was_used(self):
        t = self._token()
        for _ in range(3):
            self.anon.get(f'/api/verification/check/{t}/')
        data = self.c.get('/api/verification/mine/check-link/').data
        self.assertEqual(data['check_count'], 3)
        self.assertIsNotNone(data['last_checked_at'])

    def test_making_a_new_code_stops_the_old_one(self):
        old = self._token()
        new = self.c.post('/api/verification/mine/check-link/').data['token']
        self.assertNotEqual(old, new)
        self.assertFalse(self.anon.get(f'/api/verification/check/{old}/').data['valid'])
        self.assertTrue(self.anon.get(f'/api/verification/check/{new}/').data['valid'])

    def test_a_suspended_account_or_a_made_up_code_is_just_not_valid_with_nothing_about_anyone(self):
        t = self._token()
        IDVerification.objects.filter(pk=self.v.pk).update(status='suspended')
        self.assertEqual(self.anon.get(f'/api/verification/check/{t}/').data, {'valid': False})
        self.assertEqual(self.anon.get('/api/verification/check/abcdefghijklmnopqrstuvwxyz123456/').data, {'valid': False})
        self.assertEqual(self.anon.get('/api/verification/check/short/').data, {'valid': False})

    def test_an_account_that_is_not_verified_gets_no_code(self):
        IDVerification.objects.filter(pk=self.v.pk).update(status='reviewing')
        self.assertEqual(self.c.get('/api/verification/mine/check-link/').status_code, 404)
        other = User.objects.create_user(email='o@t.local', password='x', role='youth', is_active=True)
        oc = APIClient()
        oc.force_authenticate(other)
        self.assertEqual(oc.get('/api/verification/mine/check-link/').status_code, 404)

    def test_guessing_codes_in_bulk_is_slowed_down(self):
        codes = [self.anon.get(f'/api/verification/check/{"a" * 30}{i}/').status_code for i in range(70)]
        self.assertIn(429, codes)
