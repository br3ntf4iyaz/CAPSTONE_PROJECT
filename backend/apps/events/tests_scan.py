from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.compliance.models import ComplianceRecord
from apps.verification.models import IDVerification

from .models import Event, EventRegistration

User = get_user_model()
TOKEN = 'abcdefghijklmnopqrstuvwx1'


class ScanDigitalIdTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(email='ad@t.local', password='x', role='lgu_admin', is_active=True)
        self.person = User.objects.create_user(email='p@t.local', password='x', first_name='Pat', last_name='Cruz', role='youth', is_active=True)
        self.card = IDVerification.objects.create(user=self.person, id_type='umid', status='approved', check_token=TOKEN)
        start = timezone.now() + timedelta(hours=1)
        self.event = Event.objects.create(title='Summit', description='d', start_datetime=start, end_datetime=start + timedelta(hours=3), is_published=True)
        self.a = APIClient()
        self.a.force_authenticate(self.admin)

    def _scan(self, token=TOKEN):
        return self.a.post(f'/api/events/{self.event.pk}/scan/', {'token': token}, format='json').data

    def test_a_registered_person_is_checked_in_once_and_gets_credits(self):
        reg = EventRegistration.objects.create(event=self.event, user=self.person, status='approved')
        self.assertEqual(self._scan()['result'], 'checked_in')
        reg.refresh_from_db()
        self.assertTrue(reg.attended)
        self.assertEqual(ComplianceRecord.objects.filter(user=self.person, record_type='event_attendance').count(), 1)
        self.assertEqual(self._scan()['result'], 'already')
        self.assertEqual(ComplianceRecord.objects.filter(user=self.person, record_type='event_attendance').count(), 1)

    def test_the_whole_link_in_the_qr_works_too(self):
        EventRegistration.objects.create(event=self.event, user=self.person, status='approved')
        self.assertEqual(self._scan(f'https://lydop.example/verified/{TOKEN}')['result'], 'checked_in')

    def test_someone_who_did_not_register_is_not_checked_in(self):
        out = self._scan()
        self.assertEqual(out['result'], 'not_registered')
        self.assertEqual(out['name'], 'Pat Cruz')
        self.assertFalse(EventRegistration.objects.filter(event=self.event, user=self.person).exists())

    def test_an_old_unknown_or_suspended_id_is_not_valid(self):
        self.assertEqual(self._scan('nope')['result'], 'invalid')
        self.assertEqual(self._scan('z' * 25)['result'], 'invalid')
        self.card.status = 'revoked'
        self.card.save()
        self.assertEqual(self._scan()['result'], 'invalid')

    def test_only_staff_can_scan(self):
        c = APIClient()
        c.force_authenticate(self.person)
        self.assertEqual(c.post(f'/api/events/{self.event.pk}/scan/', {'token': TOKEN}, format='json').status_code, 403)
