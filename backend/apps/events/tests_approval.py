from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.notifications.models import Notification
from apps.verification.models import IDVerification

from .models import Event, EventRegistration

User = get_user_model()


DETAILS = {'full_name': 'Test Person', 'age': 22, 'barangay': 'Cotta', 'gender': 'Female'}


class EventApprovalTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(email='ad@t.local', password='x', role='lgu_admin', is_active=True)
        self.person = User.objects.create_user(email='p@t.local', password='x', first_name='Pat', last_name='Cruz', role='youth', is_active=True)
        IDVerification.objects.create(user=self.person, id_type='umid', status='approved')
        start = timezone.now() + timedelta(days=5)
        self.open_event = Event.objects.create(title='Open Event', description='d', start_datetime=start, end_datetime=start + timedelta(hours=2),
                                               capacity=2, is_published=True)
        self.gated = Event.objects.create(title='Gated Event', description='d', start_datetime=start, end_datetime=start + timedelta(hours=2),
                                          capacity=2, is_published=True, requires_approval=True)
        self.c = APIClient()
        self.c.force_authenticate(self.person)
        self.a = APIClient()
        self.a.force_authenticate(self.admin)

    def _reg(self, event):
        return self.c.post(f'/api/events/{event.pk}/register/', DETAILS, format='json')

    def test_an_event_without_approval_confirms_at_once_as_before(self):
        r = self._reg(self.open_event)
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.data['status'], 'approved')
        self.assertTrue(Notification.objects.filter(user=self.person, title='Event registration confirmed').exists())

    def test_registration_is_automatic_even_when_an_old_event_still_says_approval(self):
        r = self._reg(self.gated)
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.data['status'], 'approved')
        self.assertTrue(self.c.get(f'/api/events/{self.gated.pk}/').data['is_registered'])
        self.assertFalse(Notification.objects.filter(user=self.admin, title='Event registration to approve').exists())

    def test_a_full_event_refuses_more_people(self):
        for i in range(2):
            u = User.objects.create_user(email=f'q{i}@t.local', password='x', role='youth', is_active=True)
            IDVerification.objects.create(user=u, id_type='umid', status='approved')
            c = APIClient()
            c.force_authenticate(u)
            self.assertEqual(c.post(f'/api/events/{self.open_event.pk}/register/', DETAILS, format='json').status_code, 201)
        self.assertEqual(self._reg(self.open_event).status_code, 400)


class WaitingRegistrationsMigrationTests(TestCase):
    def test_those_who_were_waiting_are_registered_and_no_event_asks_for_approval(self):
        from importlib import import_module
        from django.apps import apps as real_apps
        person = User.objects.create_user(email='w@t.local', password='x', role='youth', is_active=True)
        now = timezone.now()
        ev = Event.objects.create(title='Gated', description='d', start_datetime=now + timedelta(days=2), end_datetime=now + timedelta(days=2, hours=2), is_published=True, requires_approval=True)
        reg = EventRegistration.objects.create(event=ev, user=person, status='pending')
        import_module('apps.events.migrations.0016_registration_is_automatic').confirm_waiting(real_apps, None)
        reg.refresh_from_db(); ev.refresh_from_db()
        self.assertEqual(reg.status, 'approved')
        self.assertFalse(ev.requires_approval)


class RegistrationDetailsTests(TestCase):
    """Registering needs the person's full name, age, barangay and gender, and LYDO sees them."""

    def test_the_details_are_required_and_shown_to_lydo(self):
        from django.utils import timezone as tz
        from datetime import timedelta
        from apps.verification.models import IDVerification
        u = User.objects.create_user(email='p@t.local', password='x', role='youth', is_active=True)
        IDVerification.objects.update_or_create(user=u, defaults={'status': 'approved'})
        admin = User.objects.create_user(email='a@t.local', password='x', role='lgu_admin', is_active=True)
        ev = Event.objects.create(title='E', description='d', event_type='workshop', start_datetime=tz.now() + timedelta(days=3),
                                  end_datetime=tz.now() + timedelta(days=3, hours=2), location='x', organizer=admin, is_published=True, requires_approval=True)
        c = APIClient()
        c.force_authenticate(u)
        url = f'/api/events/{ev.pk}/register/'
        for bad in ({}, {**DETAILS, 'full_name': 'Single'}, {**DETAILS, 'age': 'abc'}, {**DETAILS, 'age': 3}, {**DETAILS, 'barangay': ''}, {**DETAILS, 'gender': 'x'}):
            self.assertEqual(c.post(url, bad, format='json').status_code, 400, bad)
        self.assertEqual(c.post(url, DETAILS, format='json').status_code, 201)
        a = APIClient()
        a.force_authenticate(admin)
        row = a.get(f'/api/events/{ev.pk}/attendance/').json()[0]
        self.assertEqual((row['reg_full_name'], row['reg_age'], row['reg_barangay'], row['reg_gender']), ('Test Person', 22, 'Cotta', 'Female'))
