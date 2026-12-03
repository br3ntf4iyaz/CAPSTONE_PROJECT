from datetime import datetime

from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.programs.models import ProgramSubmission, SubmissionReviewLog

URL = '/api/programs/submissions/report/'


def at(month, day=15):
    return timezone.make_aware(datetime(2026, month, day, 10, 0))


class LydoReportTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(email='ad@t.local', password='x', role='lgu_admin')
        self.sk = User.objects.create_user(email='sk@t.local', password='x', role='youth', youth_type='sk')
        self.client.force_authenticate(self.admin)

    def make(self, title, created, sent=None, **extra):
        data = {'title': title, 'submitter_type': 'sk', 'submitted_by': self.sk, 'barangay': 'Cotta', 'submission_type': 'ppa', 'status': 'pending', **extra}
        sub = ProgramSubmission.objects.create(**data)
        ProgramSubmission.objects.filter(pk=sub.pk).update(submitted_at=created)
        if sent:
            log = SubmissionReviewLog.objects.create(submission=sub, action='submitted')
            SubmissionReviewLog.objects.filter(pk=log.pk).update(created_at=sent)
        return sub

    def read(self, **params):
        res = self.client.get(URL, {'period': 'monthly', 'year': 2026, 'month': 6, **params})
        self.assertEqual(res.status_code, 200, res.data)
        return res.data

    def titles(self, **params):
        return sorted(i['title'] for i in self.read(**params)['items'])

    def test_a_report_counts_in_the_month_it_reached_lydo(self):
        self.make('Typed in May, sent in June', at(5), sent=at(6))
        self.make('PPA proposed in March, reported in June', at(3), submission_type='proposal', status='approved',
                  implementation_status='completed', completion_submitted_at=at(6))
        self.make('Proposal without a report yet', at(6), submission_type='proposal', status='approved', implementation_status='ongoing')
        self.make('Draft', at(6), status='draft')
        self.make('Rejected', at(6), status='rejected')
        self.assertEqual(self.titles(), ['PPA proposed in March, reported in June', 'Typed in May, sent in June'])
        self.assertEqual(self.titles(month=3), [])

    def test_totals_count_every_participant_and_what_still_waits(self):
        people = dict(male_participants=3, female_participants=4, lgbtq_participants=2, prefer_not_say_participants=1)
        self.make('Accepted', at(6), status='approved', actual_disbursement=500, **people)
        self.make('Sent again', at(6), status='resubmitted', male_participants=5)
        self.make('Waiting verification', at(6), submission_type='proposal', status='approved', implementation_status='awaiting_verification',
                  completion_submitted_at=at(6), female_participants=1)
        self.make('A policy', at(6), submission_type='policy', status='approved', male_participants=99)
        s = self.read()['summary']
        self.assertEqual((s['total'], s['activity_reports'], s['policy_reports'], s['accepted'], s['waiting']), (4, 3, 1, 2, 2))
        self.assertEqual((s['participants'], s['spent'], s['barangays_reached']), (16, 500.0, 1))

    def test_filters_use_the_real_categories_and_the_exact_barangay(self):
        self.make('One', at(6), barangay='Barangay 1', category='social_inclusion')
        self.make('Ten', at(6), barangay='Barangay 10', category='economic')
        self.assertEqual(self.titles(barangay='Barangay 1'), ['One'])
        self.assertEqual(self.titles(category='economic'), ['Ten'])
        data = self.read()
        self.assertIn({'value': 'social_inclusion', 'label': 'Social Inclusion and Equity'}, data['options']['categories'])
        self.assertEqual(data['options']['barangays'], ['Barangay 1', 'Barangay 10'])

    def test_periods_and_wrong_values(self):
        self.make('June', at(6))
        self.assertEqual(len(self.read(period='quarterly', quarter=2)['items']), 1)
        self.assertEqual(len(self.read(period='annual')['items']), 1)
        for bad in ({'month': 13}, {'year': 'x'}, {'period': 'daily'}, {'period': 'quarterly', 'quarter': 9}):
            self.assertEqual(self.client.get(URL, bad).status_code, 400, bad)

    def test_only_lydo_may_read_it(self):
        self.client.force_authenticate(self.sk)
        self.assertEqual(self.client.get(URL).status_code, 403)
