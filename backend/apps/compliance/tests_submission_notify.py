"""Every SK compliance submission notifies each LYDO administrator once, with what is needed to open it."""
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone

from apps.notifications.models import Notification

from . import sk_compliance as sk
from .models import SKComplianceRecord
from .tests_sk_compliance import SKComplianceBase, pdf


class SubmissionNotificationTests(SKComplianceBase):
    def submit(self, user, **extra):
        self.client.force_authenticate(user)
        body = {'category': 'quarterly_cash', 'year': 2026, 'quarter': 1, 'file': pdf(), **extra}
        return self.client.post('/api/compliance/sk/records/', body, format='multipart')

    def mine(self):
        return Notification.objects.filter(user=self.admin, notification_type='sk_compliance')

    def test_a_submission_notifies_the_admin_with_ids_in_the_link(self):
        r = self.submit(self.sk_a)
        self.assertEqual(r.status_code, 201, r.data)
        n = self.mine().get()
        rec = SKComplianceRecord.objects.get()
        self.assertEqual(n.submission_key, f'rec:{rec.id}')
        self.assertIn(f'record={rec.id}', n.link)
        self.assertIn(f'barangay={self.a.id}', n.link)
        self.assertIn('category=quarterly_cash', n.link)
        self.assertIn('year=2026', n.link)
        self.assertIn('Barangay A', n.message)
        self.assertIn('Quarterly Register of Cash in Bank', n.message)
        self.assertIn('Q1 2026', n.message)
        self.assertIn('Status: Submitted', n.message)
        self.assertFalse(n.is_read)

    def test_two_barangays_make_two_separate_notifications(self):
        self.submit(self.sk_a)
        self.submit(self.sk_b)
        self.assertEqual(self.mine().count(), 2)
        self.assertEqual(len({n.link for n in self.mine()}), 2)

    def test_the_same_submission_never_notifies_twice(self):
        self.submit(self.sk_a)
        rec = SKComplianceRecord.objects.get()
        self.assertEqual(sk.notify_submission(rec, self.sk_a), 0)  # a retry or a second listener
        self.assertEqual(self.mine().count(), 1)

    def test_a_resubmission_after_a_return_is_a_new_notification(self):
        self.submit(self.sk_a)
        rec = SKComplianceRecord.objects.get()
        rec.status = 'returned'
        rec.save()
        self.submit(self.sk_a)
        self.assertEqual(SKComplianceRecord.objects.count(), 2)
        self.assertEqual(self.mine().count(), 2)

    def test_unread_count_by_type_and_mark_read_keep_the_history(self):
        self.submit(self.sk_a)
        self.submit(self.sk_b)
        Notification.objects.create(user=self.admin, title='x', message='y', notification_type='system')
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.get('/api/notifications/unread_count/?type=sk_compliance').data['count'], 2)
        self.assertEqual(self.client.get('/api/notifications/unread_count/').data['count'], 3)
        key = self.mine().first().submission_key
        self.assertEqual(self.client.post('/api/notifications/mark_submission_read/', {'key': key}, format='json').data['updated'], 1)
        self.assertEqual(self.client.get('/api/notifications/unread_count/?type=sk_compliance').data['count'], 1)
        self.assertEqual(self.mine().count(), 2)  # nothing was deleted
        listed = self.client.get('/api/notifications/?type=sk_compliance&unread=1').data
        rows = listed['results'] if isinstance(listed, dict) else listed
        self.assertEqual(len(rows), 1)

    def test_reviewing_the_record_reads_its_notification(self):
        self.submit(self.sk_a)
        rec = SKComplianceRecord.objects.get()
        self.client.force_authenticate(self.admin)
        r = self.client.post(f'/api/compliance/sk/records/{rec.id}/review/', {'action': 'start'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertTrue(self.mine().get().is_read)

    def test_other_users_do_not_get_the_admin_notifications(self):
        self.submit(self.sk_a)
        self.assertFalse(Notification.objects.filter(user=self.sk_a, notification_type='sk_compliance').exists())
