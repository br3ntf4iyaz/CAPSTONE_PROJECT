from datetime import timedelta

from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.events.models import Event
from apps.programs.models import ProgramSubmission, YouthProgram

URL = '/api/auth/admin/overview/'


class AdminOverviewTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(email='ad@t.local', password='x', role='super_admin')
        for i in range(25):
            self.youth = User.objects.create_user(email=f'y{i}@t.local', password='x', role='youth')
        for i, state in enumerate(['ongoing'] * 23 + ['upcoming', 'completed', 'cancelled']):
            YouthProgram.objects.create(title=f'p{i}', description='d', category='health', status=state)
        for i in range(24):
            ProgramSubmission.objects.create(title=f's{i}', submitter_type='sk', submitted_by=self.youth, status='pending')
        ProgramSubmission.objects.create(title='draft', submitter_type='sk', submitted_by=self.youth, status='draft')
        soon = timezone.now() + timedelta(days=2)
        Event.objects.create(title='next', description='d', start_datetime=soon, end_datetime=soon)
        Event.objects.create(title='past', description='d', start_datetime=soon - timedelta(days=9), end_datetime=soon - timedelta(days=9))

    def test_totals_do_not_stop_at_one_page(self):
        self.client.force_authenticate(self.admin)
        d = self.client.get(URL).data
        self.assertEqual((d['users']['total'], d['users']['by_role']), (26, {'super_admin': 1, 'youth': 25}))
        self.assertEqual((d['programs']['total'], d['programs']['active'], len(d['programs']['rows'])), (26, 23, 26))
        self.assertEqual((d['submissions']['needs_review'], len(d['submissions']['recent'])), (24, 6))
        self.assertEqual(d['upcoming_events'], 1)

    def test_only_lydo_may_read_it(self):
        self.assertEqual(self.client.get(URL).status_code, 401)
        self.client.force_authenticate(self.youth)
        self.assertEqual(self.client.get(URL).status_code, 403)
