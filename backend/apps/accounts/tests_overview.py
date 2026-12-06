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

    def test_each_waiting_record_says_what_it_is_and_where_it_is_reviewed(self):
        ProgramSubmission.objects.all().delete()
        mk = lambda title, **kw: ProgramSubmission.objects.create(title=title, submitter_type='sk', submitted_by=self.youth, barangay='Cotta', **kw)
        mk('Proposal', submission_type='proposal', status='pending')
        mk('Proposal sent again', submission_type='proposal', status='resubmitted')
        mk('Its report', submission_type='proposal', status='approved', implementation_status='completion_submitted')
        mk('Approved, ongoing', submission_type='proposal', status='approved', implementation_status='ongoing')   # nothing to review
        mk('Sent back', submission_type='proposal', status='revision_requested')                                    # waits for the sender
        mk('Activity', submission_type='ppa', status='pending')
        mk('Policy', submission_type='policy', status='pending')
        mk('Policy accepted', submission_type='policy', status='approved')
        self.client.force_authenticate(self.admin)
        s = self.client.get(URL).data['submissions']
        self.assertEqual(s['needs_review'], 5)
        self.assertEqual(s['by_kind'], {'proposal': 2, 'accomplishment': 1, 'activity': 1, 'policy': 1})
        self.assertEqual(sum(s['by_kind'].values()), s['needs_review'])   # one record is never counted twice
        by_title = {r['title']: r for r in s['recent']}
        self.assertEqual((by_title['Its report']['kind'], by_title['Its report']['section']), ('accomplishment', 'accomplishment'))
        self.assertEqual((by_title['Policy']['section'], by_title['Activity']['section'], by_title['Proposal']['section']), ('policy', 'other', 'review'))
        self.assertEqual(by_title['Proposal']['submitter'], 'SK Cotta')
