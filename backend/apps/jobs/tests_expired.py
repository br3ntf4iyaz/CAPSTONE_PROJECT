import datetime as dt

from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.resources.models import Scholarship

from .models import JobOpportunity


class ExpiredPostingsAreHiddenTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(email='ad@t.local', password='x', role='lgu_admin', is_active=True)
        self.today = timezone.localdate()

    def job(self, title, deadline):
        return JobOpportunity.objects.create(title=title, company_or_org='Co', location='Lucena', job_type='full_time', industry='other',
                                             description='d', application_deadline=deadline, posted_by=self.admin, is_active=True)

    def scholarship(self, title, deadline='', **extra):
        return Scholarship.objects.create(title=title, provider='P', provider_type='government', coverage='c', amount='a', slots='1', deadline=deadline, **extra)

    def titles(self, url, admin=False):
        self.client.force_authenticate(self.admin if admin else None)
        data = self.client.get(url).data
        return sorted(r['title'] for r in (data['results'] if isinstance(data, dict) else data))

    def test_a_job_is_hidden_from_youth_after_its_deadline_but_not_from_lydo(self):
        self.job('Open', self.today + dt.timedelta(days=3))
        self.job('Today', self.today)
        self.job('No deadline', None)
        self.job('Over', self.today - dt.timedelta(days=1))
        self.assertEqual(self.titles('/api/jobs/'), ['No deadline', 'Open', 'Today'])
        self.assertEqual(self.titles('/api/jobs/', admin=True), ['No deadline', 'Open', 'Over', 'Today'])

    def test_a_scholarship_is_hidden_after_its_deadline_and_rolling_ones_stay(self):
        self.scholarship('Dated', (self.today + dt.timedelta(days=9)).isoformat())
        self.scholarship('Rolling', 'Rolling')
        self.scholarship('Blank')
        self.scholarship('Over', (self.today - dt.timedelta(days=2)).isoformat())
        self.scholarship('Closed on', closes_on=self.today - dt.timedelta(days=1))
        self.assertEqual(self.titles('/api/scholarships/'), ['Blank', 'Dated', 'Rolling'])
        self.assertEqual(self.titles('/api/scholarships/', admin=True), ['Blank', 'Closed on', 'Dated', 'Over', 'Rolling'])
