from datetime import timedelta
from importlib import import_module

from django.apps import apps as real_apps
from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.courses.models import Enrollment
from apps.courses.progress import complete_lesson
from apps.courses.tests_lms import make_course
from apps.events.models import Event, EventRegistration
from apps.notifications.models import Notification
from apps.verification.models import IDVerification

from .models import ComplianceRecord

User = get_user_model()


class AutomaticParticipationTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(email='ad@t.local', password='x', role='lgu_admin', is_active=True)
        self.person = User.objects.create_user(email='p@t.local', password='x', first_name='Pat', last_name='Cruz', role='youth', is_active=True)
        IDVerification.objects.create(user=self.person, id_type='umid', status='approved')
        start = timezone.now() + timedelta(days=1)
        self.event = Event.objects.create(title='Clean-up Day', description='d', start_datetime=start, end_datetime=start + timedelta(hours=2),
                                          is_published=True)
        EventRegistration.objects.create(event=self.event, user=self.person, status='approved')
        self.c = APIClient()
        self.c.force_authenticate(self.person)
        self.a = APIClient()
        self.a.force_authenticate(self.admin)

    def _checkin(self):
        # LYDO staff scan the person's digital ID at the door
        v = IDVerification.objects.get(user=self.person)
        v.check_token = 'tokentokentokentokentoken1'
        v.save(update_fields=['check_token'])
        return self.a.post(f'/api/events/{self.event.pk}/scan/', {'token': f'https://lydop.test/verified/{v.check_token}'}, format='json')

    def test_checking_in_adds_credits_once_and_tells_lydo(self):
        self.assertEqual(self._checkin().status_code, 200)
        rec = ComplianceRecord.objects.get(user=self.person, record_type='event_attendance')
        self.assertEqual(rec.value, 5)
        self.assertIsNone(rec.recorded_by)
        self.assertEqual(rec.reference_id, self.event.pk)
        self._checkin()  # a second try changes nothing
        self.assertEqual(ComplianceRecord.objects.filter(user=self.person, record_type='event_attendance').count(), 1)
        note = Notification.objects.get(user=self.admin, title='New activity credits recorded')
        self.assertEqual(note.link, '/admin/participation')
        self.assertIn('Pat Cruz', note.message)

    def test_marking_attended_by_lydo_counts_and_unmarking_takes_it_back(self):
        reg = EventRegistration.objects.get(event=self.event, user=self.person)
        url = f'/api/events/{self.event.pk}/attendance/{reg.pk}/'
        self.a.patch(url, {'attended': True}, format='json')
        self.assertEqual(ComplianceRecord.objects.filter(user=self.person, record_type='event_attendance').count(), 1)
        self.a.patch(url, {'attended': False}, format='json')
        self.assertEqual(ComplianceRecord.objects.filter(user=self.person, record_type='event_attendance').count(), 0)

    def test_unmarking_never_touches_a_record_that_a_person_at_lydo_typed(self):
        ComplianceRecord.objects.create(user=self.person, record_type='event_attendance', value=7, description='typed by LYDO', reference_id=self.event.pk, recorded_by=self.admin)
        reg = EventRegistration.objects.get(event=self.event, user=self.person)
        self.a.patch(f'/api/events/{self.event.pk}/attendance/{reg.pk}/', {'attended': False}, format='json')
        self.assertTrue(ComplianceRecord.objects.filter(description='typed by LYDO').exists())

    def test_finishing_a_course_adds_credits_once(self):
        course, lessons = make_course(lessons_per_module=(1,))
        enrollment = Enrollment.objects.create(user=self.person, course=course, certificate_name='Pat Cruz')
        complete_lesson(enrollment, lessons[0])
        rec = ComplianceRecord.objects.get(user=self.person, record_type='course_completion')
        self.assertEqual(rec.value, 10)
        self.assertEqual(rec.reference_id, course.pk)
        complete_lesson(enrollment, lessons[0])
        self.assertEqual(ComplianceRecord.objects.filter(user=self.person, record_type='course_completion').count(), 1)


class RemoveDemoParticipationTests(TestCase):
    def test_only_the_exact_demo_records_are_deleted(self):
        admin = User.objects.create_user(email='ad@t.local', password='x', role='lgu_admin', is_active=True)
        youth = User.objects.create_user(email='y@t.local', password='x', role='youth', is_active=True)
        ComplianceRecord.objects.create(user=youth, record_type='volunteer_activity', value=5, description='Participated in Clean-up Drive', recorded_by=admin)
        ComplianceRecord.objects.create(user=youth, record_type='volunteer_activity', value=5, description='Helped at the barangay fair', recorded_by=admin)
        ComplianceRecord.objects.create(user=youth, record_type='volunteer_activity', value=8, description='Participated in Clean-up Drive', recorded_by=admin)
        import_module('apps.compliance.migrations.0006_remove_demo_participation').remove_demo(real_apps, None)
        left = sorted(ComplianceRecord.objects.values_list('description', 'value'))
        self.assertEqual(left, [('Helped at the barangay fair', 5), ('Participated in Clean-up Drive', 8)])
