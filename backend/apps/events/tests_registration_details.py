from datetime import date

from django.test import SimpleTestCase, TestCase
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.verification.id_details import age_on, barangay_from, birthdate_from, gender_from
from apps.verification.models import IDVerification

CARD = """REPUBLIKA NG PILIPINAS PHILIPPINE IDENTIFICATION CARD
Petsa ng Kapanganakan/Date of Birth
JANUARY 05, 2003
Sex: F  Tirahan/Address PUROK 2, ILAYANG DUPAY, LUCENA CITY
Valid until 2030-12-31"""


class ReadingTheIdTests(SimpleTestCase):
    def test_reads_the_card(self):
        self.assertEqual(birthdate_from(CARD), date(2003, 1, 5))
        self.assertEqual(gender_from(CARD), 'Female')
        self.assertEqual(barangay_from(CARD), 'Ilayang Dupay')

    def test_other_ways_of_writing_a_birth_date(self):
        for text in ('DOB 2004-07-21', 'Date of Birth 07/21/2004', 'BIRTH DATE: 21 JUL 2004', 'Birthdate 21-07-2004'):
            self.assertEqual(birthdate_from(text), date(2004, 7, 21), text)

    def test_dates_without_a_birth_label_are_not_taken(self):
        self.assertIsNone(birthdate_from('Date issued 2004-07-21 Valid until 2030-12-31'))

    def test_barangay_numbers_are_not_mixed_up(self):
        self.assertEqual(barangay_from('Brgy, Barangay 11, Lucena'), 'Barangay 11 (Poblacion)')
        self.assertEqual(barangay_from('Barangay 1, Lucena'), 'Barangay 1 (Poblacion)')
        self.assertEqual(barangay_from('Somewhere else'), '')


class RegistrationDetailsTests(TestCase):
    def setUp(self):
        self.person = User.objects.create_user(email='card@test.com', password='Pass1234!x', role='youth', first_name='Ana', last_name='Cruz')
        self.api = APIClient()
        self.api.force_authenticate(self.person)

    def test_comes_from_the_approved_id(self):
        IDVerification.objects.create(user=self.person, id_type='national_id', status='approved', ocr_result={'ran': True, 'text': CARD})
        data = self.api.get('/api/events/registration-details/').json()
        self.assertEqual(data['full_name'], 'Ana Cruz')
        self.assertEqual(data['age'], age_on(date(2003, 1, 5)))
        self.assertEqual((data['gender'], data['barangay']), ('Female', 'Ilayang Dupay'))
        self.assertEqual(data['from_id'], ['full_name', 'age', 'gender', 'barangay'])

    def test_falls_back_to_the_profile_and_ignores_an_unapproved_id(self):
        IDVerification.objects.create(user=self.person, id_type='national_id', status='pending', ocr_result={'ran': True, 'text': CARD})
        profile = self.person.profile
        profile.gender, profile.barangay, profile.birthdate = 'Male', 'Cotta', date(2000, 3, 1)
        profile.save()
        data = self.api.get('/api/events/registration-details/').json()
        self.assertEqual((data['gender'], data['barangay'], data['from_id']), ('Male', 'Cotta', []))
