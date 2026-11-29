from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

User = get_user_model()


class IdCardDetailsTests(TestCase):
    def setUp(self):
        self.u = User.objects.create_user(email='p@t.local', password='x', role='youth', is_active=True)
        self.c = APIClient()
        self.c.force_authenticate(self.u)

    def test_a_person_can_say_their_blood_type_civil_status_and_place_of_birth(self):
        r = self.c.patch('/api/auth/me/profile/', {'blood_type': 'O+', 'civil_status': 'single', 'place_of_birth': 'City of Lucena'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.c.force_authenticate(User.objects.get(pk=self.u.pk))  # a fresh copy: the first one cached the old profile
        me = self.c.get('/api/auth/me/').data['profile']
        self.assertEqual((me['blood_type'], me['civil_status'], me['place_of_birth']), ('O+', 'single', 'City of Lucena'))

    def test_they_start_empty_so_the_card_never_shows_something_nobody_said(self):
        me = self.c.get('/api/auth/me/').data['profile']
        self.assertEqual((me['blood_type'], me['civil_status'], me['place_of_birth']), ('', '', ''))

    def test_only_real_blood_types_and_civil_statuses_are_accepted(self):
        self.assertEqual(self.c.patch('/api/auth/me/profile/', {'blood_type': 'Z+'}, format='json').status_code, 400)
        self.assertEqual(self.c.patch('/api/auth/me/profile/', {'civil_status': 'complicated'}, format='json').status_code, 400)
