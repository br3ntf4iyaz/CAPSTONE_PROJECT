from datetime import date

from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.events.models import Event, EventRegistration
from apps.programs.models import ProgramSubmission, YouthProgram

URL = '/api/programs/submissions/participants-monthly/'


class ParticipantsByMonthTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(email='ad@t.local', password='x', role='lgu_admin')
        self.sk = User.objects.create_user(email='sk@t.local', password='x', role='youth', youth_type='sk')
        self.client.force_authenticate(self.admin)

    def report(self, title, held, **extra):
        data = {'title': title, 'submitter_type': 'sk', 'submitted_by': self.sk, 'barangay': 'Cotta', 'submission_type': 'ppa',
                'status': 'approved', 'actual_start_date': held, 'male_participants': 2, 'female_participants': 3, **extra}
        return ProgramSubmission.objects.create(**data)

    def read(self, year=2026):
        res = self.client.get(URL, {'year': year})
        self.assertEqual(res.status_code, 200, res.data)
        return res.data

    def test_each_activity_counts_in_the_month_it_was_held(self):
        self.report('March drive', date(2026, 3, 10), lgbtq_participants=1)
        self.report('March talk', date(2026, 3, 28), status='pending', category='health')
        self.report('Old', date(2025, 3, 1))
        self.report('Draft', date(2026, 4, 1), status='draft')
        self.report('Rejected', date(2026, 4, 1), status='rejected')
        self.report('A policy', date(2026, 4, 1), submission_type='policy')
        d = self.read()
        self.assertEqual([m['label'] for m in d['months']][:3], ['January', 'February', 'March'])
        self.assertEqual(len(d['months']), 12)
        march = d['months'][2]
        self.assertEqual((march['total'], march['male'], march['female'], march['lgbtq'], march['activities'], march['waiting']), (11, 4, 6, 1, 2, 5))
        self.assertEqual([r['title'] for r in march['rows']], ['March drive', 'March talk'])
        self.assertEqual((d['months'][3]['total'], d['totals']['total'], d['years'][-1]), (0, 11, 2025))
        self.assertEqual(self.read(2025)['months'][2]['total'], 5)

    def test_an_approved_proposal_is_counted_once_and_lydo_programs_are_included(self):
        program = YouthProgram.objects.create(title='From proposal', description='d', category='health', status='completed',
                                              start_date=date(2026, 6, 1), male_participants=2, female_participants=3)
        self.report('From proposal', date(2026, 6, 2), submission_type='proposal', implementation_status='completed',
                    registry_program=program, completion_submitted_at=timezone.now())
        YouthProgram.objects.create(title='LYDO fair', description='d', category='education', status='completed',
                                    start_date=date(2026, 7, 5), male_participants=10, female_participants=10)
        d = self.read()
        self.assertEqual((d['months'][5]['total'], d['months'][6]['total'], d['totals']['total']), (5, 20, 25))
        self.assertIsNone(d['months'][6]['rows'][0]['id'])

    def test_filters_by_program_and_participant_category(self):
        a = self.report('Drive', date(2026, 3, 10))
        self.report('Talk', date(2026, 3, 12), male_participants=0, female_participants=7)
        d = self.client.get(URL, {'year': 2026, 'participant': 'female'}).data
        self.assertEqual((d['totals']['total'], d['totals']['male'], d['months'][2]['activities']), (10, 0, 2))
        d = self.client.get(URL, {'year': 2026, 'participant': 'male'}).data
        self.assertEqual((d['totals']['total'], d['months'][2]['activities']), (2, 1))
        d = self.client.get(URL, {'year': 2026, 'activity': f's{a.pk}'}).data
        self.assertEqual((d['totals']['total'], [o['title'] for o in d['activity_options']]), (5, ['Drive', 'Talk']))
        self.assertEqual(self.client.get(URL, {'participant': 'aliens'}).status_code, 400)

    def test_unique_people_are_told_apart_from_check_ins(self):
        mark = User.objects.create_user(email='m@t.local', password='x', role='youth', youth_type='general_youth')

        def event(month, day):
            when = timezone.make_aware(timezone.datetime(2026, month, day, 9))
            return Event.objects.create(title=f'e{month}-{day}', description='d', start_datetime=when, end_datetime=when)

        for who, e in ((mark, event(3, 1)), (mark, event(3, 2)), (self.sk, event(3, 3)), (mark, event(5, 1))):
            EventRegistration.objects.create(user=who, event=e, status='approved', attended=True)
        EventRegistration.objects.create(user=self.sk, event=event(6, 1), status='approved', attended=False)
        a = self.read()['attendance']
        self.assertEqual((a['participations'], a['unique']), (4, 2))
        self.assertEqual((a['months'][2]['participations'], a['months'][2]['unique'], a['months'][5]['participations']), (3, 2, 0))
        only_sk = self.client.get(URL, {'year': 2026, 'account': 'sk'}).data['attendance']
        self.assertEqual((only_sk['participations'], only_sk['unique']), (1, 1))

    def test_only_lydo_and_a_real_year(self):
        self.assertEqual(self.client.get(URL, {'year': 'x'}).status_code, 400)
        self.client.force_authenticate(self.sk)
        self.assertEqual(self.client.get(URL).status_code, 403)
