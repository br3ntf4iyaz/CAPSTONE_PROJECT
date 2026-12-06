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
        # only what LYDO accepted is counted as done; the people of reports still waiting are shown apart
        self.assertEqual((s['participants'], s['spent'], s['barangays_reached']), (10, 500.0, 1))
        self.assertEqual(s['participants_waiting'], 6)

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

    def test_a_completion_report_waiting_for_lydo_is_not_accepted(self):
        self.make('Sender finished it', at(6), status='completion_submitted', male_participants=7)
        self.make('LYDO approved it', at(6), status='in_progress', male_participants=2)
        data = self.read()
        s = data['summary']
        self.assertEqual((s['accepted'], s['waiting'], s['participants']), (1, 1, 2))
        by_title = {i['title']: i for i in data['items']}
        self.assertEqual(by_title['Sender finished it']['state'], 'waiting')
        self.assertEqual(by_title['LYDO approved it']['state'], 'accepted')

    def test_revisions_are_shown_apart_and_never_counted_as_accepted(self):
        self.make('Sent back', at(6), status='revision_requested', male_participants=9)
        self.make('Proposal report sent back', at(6), submission_type='proposal', status='approved', implementation_status='revision_requested',
                  completion_submitted_at=at(6))
        self.make('A policy sent back', at(6), submission_type='policy', status='revision_requested')
        self.make('Cancelled', at(6), status='cancelled')
        s = self.read()['summary']
        self.assertEqual((s['accepted'], s['waiting'], s['revision'], s['total']), (0, 0, 3, 3))
        self.assertEqual(s['accomplishments']['revision'], 2)
        self.assertEqual(s['policies']['revision'], 1)
        self.assertEqual(s['participants'], 0)

    def test_resubmitting_never_makes_a_second_record(self):
        sub = self.make('Sent twice', at(6), status='resubmitted', sent=at(6))
        again = SubmissionReviewLog.objects.create(submission=sub, action='submitted')
        SubmissionReviewLog.objects.filter(pk=again.pk).update(created_at=at(6, 25))   # the second send never moves it, nor adds a record
        self.assertEqual(self.titles(), ['Sent twice'])
        self.assertEqual(self.read()['summary']['total'], 1)

    def test_policy_and_accomplishment_figures_are_kept_apart(self):
        self.make('Accomplishment', at(6), status='approved')
        self.make('Policy accepted', at(6), submission_type='policy', status='approved')
        self.make('Policy waiting', at(6), submission_type='policy', status='pending')
        s = self.read()['summary']
        self.assertEqual(s['accomplishments'], {'received': 1, 'accepted': 1, 'waiting': 0, 'revision': 0})
        self.assertEqual(s['policies'], {'received': 2, 'accepted': 1, 'waiting': 1, 'revision': 0})

    def test_the_participants_total_is_counted_once(self):
        self.make('Breakdown', at(6), status='approved', male_participants=3, female_participants=2, actual_participants=5)
        self.make('Only a total', at(6), status='approved', actual_participants=4)
        s = self.read()['summary']
        self.assertEqual((s['participants'], s['unspecified_participants']), (9, 4))

    def test_barangays_reached_counts_each_barangay_once_and_only_accepted_work(self):
        self.make('A', at(6), status='approved', barangay='Cotta')
        self.make('B', at(6), status='approved', barangay='Cotta')
        self.make('C', at(6), status='approved', barangay='Ilayang Dupay')
        self.make('Waiting there', at(6), status='pending', barangay='Mayao')
        self.assertEqual(self.read()['summary']['barangays_reached'], 2)

    def test_an_organization_without_a_barangay_on_the_report_uses_its_own(self):
        from apps.youth_orgs.models import YouthOrganization
        org = YouthOrganization.objects.create(name='Org One', barangay='Cotta', classification='community_based', sub_classification='community_based')
        self.make('Org report', at(6), status='approved', barangay='', submitter_type='youth_org', organization=org)
        self.make('Another place', at(6), status='approved', barangay='Mayao')
        self.assertEqual(self.titles(barangay='Cotta'), ['Org report'])
        data = self.read()
        self.assertEqual({i['title']: i['barangay'] for i in data['items']}['Org report'], 'Cotta')
        self.assertEqual(self.read(barangay='Nowhere')['summary']['total'], 0)

    def test_ppa_figures_match_project_monitoring_and_keep_each_stage_apart(self):
        from apps.programs import monitoring

        self.make('Just proposed', at(6), submission_type='proposal', status='pending')
        self.make('Approved, ongoing', at(6), submission_type='proposal', status='approved', implementation_status='ongoing')
        self.make('Verified', at(6), submission_type='proposal', status='approved', implementation_status='completed', completion_submitted_at=at(6),
                  expected_participants=20, actual_participants=18, male_participants=10, female_participants=8, estimated_budget=1000, actual_disbursement=900)
        self.make('Turned down', at(6), submission_type='proposal', status='rejected')
        self.make('Typed in May', at(5), submission_type='proposal', status='pending')
        ppa = self.read()['ppa']
        self.assertEqual((ppa['total_proposals'], ppa['pending_reviews'], ppa['approved'], ppa['ongoing'], ppa['completed'], ppa['rejected']), (4, 1, 2, 1, 1, 1))
        # the same figures as Project Monitoring gives for the same proposals
        june = [p for p in ProgramSubmission.objects.filter(submission_type='proposal') if p.submitted_at.month == 6]
        self.assertEqual(ppa, monitoring.card_counts(june))
        pva = self.read()['plan_vs_actual']
        self.assertEqual((pva['verified'], pva['expected_participants'], pva['actual_participants'], pva['actual_spent']), (1, 20, 18, 900.0))

    def test_each_item_carries_the_dates_and_state_of_the_table(self):
        self.make('Dated', at(6), status='approved', start_date='2026-06-10')
        item = self.read()['items'][0]
        for key in ('title', 'kind', 'category', 'submitter', 'barangay', 'reported_on', 'activity_on', 'accepted_on', 'status_label'):
            self.assertIn(key, item)
        self.assertEqual((item['activity_on'], item['status_label']), ('2026-06-10', 'Accepted by LYDO'))


class RecentGenderTests(APITestCase):
    URL = '/api/programs/submissions/gender-recent/'

    def setUp(self):
        self.admin = User.objects.create_user(email='ad@t.local', password='x', role='lgu_admin')
        self.sk = User.objects.create_user(email='sk@t.local', password='x', role='youth', youth_type='sk')
        self.client.force_authenticate(self.admin)

    def make(self, title, **extra):
        data = {'title': title, 'submitter_type': 'sk', 'submitted_by': self.sk, 'submission_type': 'ppa', 'status': 'approved', **extra}
        return ProgramSubmission.objects.create(**data)

    def test_only_accepted_accomplishment_reports_are_used(self):
        self.make('Accepted', male_participants=3, female_participants=4)
        self.make('Waiting', status='pending', male_participants=9)
        self.make('Sent back', status='revision_requested', male_participants=9)
        self.make('Rejected', status='rejected', male_participants=9)
        self.make('Proposal not done', submission_type='proposal', implementation_status='ongoing', male_participants=9)
        self.make('Proposal verified', submission_type='proposal', implementation_status='completed', completion_submitted_at=timezone.now(), female_participants=5)
        self.make('A policy', submission_type='policy', male_participants=9)
        self.make('Nobody counted', male_participants=0, female_participants=0)
        res = self.client.get(self.URL)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(sorted((r['title'], r['male'], r['female']) for r in res.data['rows']), [('Accepted', 3, 4), ('Proposal verified', 0, 5)])

    def test_only_lydo_may_read_it(self):
        self.client.force_authenticate(self.sk)
        self.assertEqual(self.client.get(self.URL).status_code, 403)
