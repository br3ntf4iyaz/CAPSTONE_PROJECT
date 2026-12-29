import datetime as dt

from django.core.cache import cache

from apps.notifications.models import Notification
from apps.sk_requirements.models import SKDeadline, SKRequirement

from .due_reminders import due_items, remind
from .tests_sk_compliance import SKComplianceBase, pdf

TODAY = dt.date(2026, 9, 10)


class DueReminderTests(SKComplianceBase):
    def keys(self, today=TODAY):
        return {k.rsplit(':', 1)[0]: m for k, _, m, _ in due_items(self.a, today)}

    def test_what_is_due_and_what_is_not(self):
        keys = self.keys()
        self.assertIn('due:monthly_pr:2026-08', keys)          # August has ended, September has not
        self.assertIn('due:quarterly_cash:2026-Q2', keys)
        for code in ('cbydp', 'abyip', 'annual_budget', 'linggo_kabataan'):
            self.assertIn(f'due:{code}:2026', keys)
        for code in ('annex_h', 'policies', 'minutes', 'kk_assembly'):
            self.assertNotIn(f'due:{code}:2026', keys)          # no schedule and no deadline: no notice
        self.assertNotIn('due:linggo_kabataan:2026', self.keys(dt.date(2026, 3, 1)))

    def test_a_deadline_from_lydo_makes_a_new_notice(self):
        self.assertEqual(remind([self.sk_a], self.a, TODAY), len(due_items(self.a, TODAY)))
        self.assertEqual(remind([self.sk_a], self.a, TODAY), 0)   # never twice
        SKDeadline.objects.create(code='minutes', year=2026, deadline=dt.date(2026, 9, 20))
        self.assertEqual(remind([self.sk_a], self.a, TODAY), 1)
        note = Notification.objects.get(user=self.sk_a, submission_key__startswith='due:minutes')
        self.assertIn('due on September 20, 2026', note.message)

    def test_a_submitted_document_is_not_asked_for(self):
        req, _ = SKRequirement.objects.get_or_create(barangay=self.a, requirement_type='abyip')
        self.client.force_authenticate(self.sk_a)
        r = self.client.post(f'/api/sk-requirements/requirements/{req.pk}/upload/', {'file': pdf('a.pdf')}, format='multipart')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertFalse([k for k in self.keys(dt.date.today()) if k.startswith('due:abyip')])

    def test_the_sk_is_told_when_the_app_asks_for_notifications_and_nobody_else_is(self):
        cache.clear()
        self.client.force_authenticate(self.sk_a)
        self.assertEqual(self.client.get('/api/notifications/').status_code, 200)
        mine = Notification.objects.filter(user=self.sk_a, submission_key__startswith='due:')
        self.assertTrue(mine.exists())
        count = mine.count()
        cache.clear()
        self.client.get('/api/notifications/')
        self.assertEqual(mine.count(), count)
        self.client.force_authenticate(self.general)
        self.client.get('/api/notifications/')
        self.assertFalse(Notification.objects.filter(user=self.general, submission_key__startswith='due:').exists())
