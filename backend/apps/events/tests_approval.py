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

    def test_an_event_with_approval_waits_and_never_says_you_are_registered(self):
        r = self._reg(self.gated)
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.data['status'], 'pending')
        self.assertFalse(Notification.objects.filter(user=self.person, title='Event registration confirmed').exists())
        # nothing is sent to the person while the request only waits: the card already says so
        self.assertFalse(Notification.objects.filter(user=self.person, title__in=['Registration request sent', 'Event registration confirmed']).exists())
        lydo = Notification.objects.get(user=self.admin, title='Event registration to approve')
        self.assertEqual(lydo.link, f'/admin/calendar?event={self.gated.pk}')

    def test_a_pending_person_is_not_shown_as_registered_and_cannot_check_in(self):
        self._reg(self.gated)
        ev = self.c.get(f'/api/events/{self.gated.pk}/').data
        self.assertFalse(ev['is_registered'])
        self.assertEqual(ev['registration_status'], 'pending')
        self.gated.check_in_active = True
        self.gated.check_in_code = '123456'
        self.gated.save()
        r = self.c.post(f'/api/events/{self.gated.pk}/checkin/', {'code': '123456'}, format='json')
        self.assertEqual(r.status_code, 400)

    def test_approving_confirms_it_and_tells_the_person(self):
        self._reg(self.gated)
        reg = EventRegistration.objects.get(event=self.gated, user=self.person)
        r = self.a.post(f'/api/events/{self.gated.pk}/registrations/{reg.pk}/review/', {'decision': 'approve'}, format='json')
        self.assertEqual(r.status_code, 200)
        reg.refresh_from_db()
        self.assertEqual(reg.status, 'approved')
        self.assertTrue(self.c.get(f'/api/events/{self.gated.pk}/').data['is_registered'])
        self.assertTrue(Notification.objects.filter(user=self.person, title='Event registration approved').exists())

    def test_declining_tells_the_person_and_frees_the_seat(self):
        self._reg(self.gated)
        reg = EventRegistration.objects.get(event=self.gated, user=self.person)
        r = self.a.post(f'/api/events/{self.gated.pk}/registrations/{reg.pk}/review/', {'decision': 'decline'}, format='json')
        self.assertEqual(r.status_code, 200)
        self.assertTrue(Notification.objects.filter(user=self.person, title='Event registration declined').exists())
        self.assertEqual(self.a.get(f'/api/events/{self.gated.pk}/').data['registration_count'], 0)
        self.assertEqual(self._reg(self.gated).status_code, 201)  # a declined person may try again while there are slots

    def test_only_an_admin_can_review_and_only_once(self):
        self._reg(self.gated)
        reg = EventRegistration.objects.get(event=self.gated, user=self.person)
        url = f'/api/events/{self.gated.pk}/registrations/{reg.pk}/review/'
        self.assertEqual(self.c.post(url, {'decision': 'approve'}, format='json').status_code, 403)
        self.assertEqual(self.a.post(url, {'decision': 'approve'}, format='json').status_code, 200)
        self.assertEqual(self.a.post(url, {'decision': 'decline'}, format='json').status_code, 400)
        self.assertEqual(self.a.post(url, {'decision': 'maybe'}, format='json').status_code, 400)

    def test_a_pending_request_holds_a_seat(self):
        for i in range(2):
            u = User.objects.create_user(email=f'q{i}@t.local', password='x', role='youth', is_active=True)
            IDVerification.objects.create(user=u, id_type='umid', status='approved')
            c = APIClient()
            c.force_authenticate(u)
            self.assertEqual(c.post(f'/api/events/{self.gated.pk}/register/', DETAILS, format='json').status_code, 201)
        self.assertEqual(self._reg(self.gated).status_code, 400)

    def test_cancelling_a_pending_request_sends_no_notice_to_anyone_new(self):
        self._reg(self.gated)
        before = Notification.objects.count()
        self.c.post(f'/api/events/{self.gated.pk}/unregister/')
        self.assertEqual(Notification.objects.count(), before)

    def test_a_person_can_cancel_a_pending_request(self):
        self._reg(self.gated)
        r = self.c.post(f'/api/events/{self.gated.pk}/unregister/')
        self.assertEqual(r.status_code, 200)
        self.assertFalse(EventRegistration.objects.filter(event=self.gated, user=self.person).exists())

    def test_the_event_list_says_how_many_registrations_wait(self):
        self._reg(self.gated)
        rows = {e['title']: e for e in self.a.get('/api/events/', {'page_size': 50}).data['results']}
        self.assertEqual(rows['Gated Event']['pending_count'], 1)
        self.assertEqual(rows['Open Event']['pending_count'], 0)

    def test_the_admin_list_shows_the_status_of_each_registration(self):
        self._reg(self.gated)
        rows = self.a.get(f'/api/events/{self.gated.pk}/attendance/').data
        self.assertEqual(rows[0]['status'], 'pending')


class UpcomingEventsApprovalMigrationTests(TestCase):
    def test_only_events_that_have_not_ended_are_switched_on(self):
        from importlib import import_module
        from django.apps import apps as real_apps
        now = timezone.now()
        soon = Event.objects.create(title='Soon', description='d', start_datetime=now + timedelta(days=2), end_datetime=now + timedelta(days=2, hours=2), is_published=True)
        running = Event.objects.create(title='Running', description='d', start_datetime=now - timedelta(hours=1), end_datetime=now + timedelta(hours=1), is_published=True)
        gone = Event.objects.create(title='Gone', description='d', start_datetime=now - timedelta(days=3), end_datetime=now - timedelta(days=3) + timedelta(hours=2), is_published=True)
        import_module('apps.events.migrations.0007_require_approval_for_upcoming_events').turn_on(real_apps, None)
        soon.refresh_from_db(); running.refresh_from_db(); gone.refresh_from_db()
        self.assertTrue(soon.requires_approval)
        self.assertTrue(running.requires_approval)
        self.assertFalse(gone.requires_approval)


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


class DeclinedCanTryAgainTests(TestCase):
    def test_a_declined_person_registers_again_while_there_are_slots_and_is_told_when_full(self):
        admin = User.objects.create_user(email='a2@t.local', password='x', role='lgu_admin', is_active=True)
        people = []
        for i in range(2):
            u = User.objects.create_user(email=f'q{i}@t.local', password='x', role='youth', is_active=True)
            IDVerification.objects.update_or_create(user=u, defaults={'status': 'approved'})
            people.append(u)
        ev = Event.objects.create(title='Cap', description='d', event_type='workshop', start_datetime=timezone.now() + timedelta(days=3),
                                  end_datetime=timezone.now() + timedelta(days=3, hours=2), location='x', organizer=admin, is_published=True,
                                  requires_approval=True, capacity=1)
        url = f'/api/events/{ev.pk}/register/'
        a, b = APIClient(), APIClient()
        a.force_authenticate(people[0]); b.force_authenticate(people[1])
        self.assertEqual(a.post(url, DETAILS, format='json').status_code, 201)
        reg = EventRegistration.objects.get(user=people[0])
        # the event is full: the other person is told so
        r = b.post(url, DETAILS, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.json()['code'], 'event_full')
        # LYDO does not approve the first person: the slot is free and they may try again
        adm = APIClient(); adm.force_authenticate(admin)
        self.assertEqual(adm.post(f'/api/events/{ev.pk}/registrations/{reg.pk}/review/', {'decision': 'decline'}, format='json').status_code, 200)
        self.assertEqual(a.post(url, {**DETAILS, 'age': 23}, format='json').status_code, 201)
        reg.refresh_from_db()
        self.assertEqual((reg.status, reg.reg_age), ('pending', 23))
        self.assertEqual(EventRegistration.objects.filter(user=people[0]).count(), 1)
