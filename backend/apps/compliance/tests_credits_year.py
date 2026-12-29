import datetime as dt

from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.events.models import Survey, SurveyQuestion

from .auto import CERTIFICATE_AT, CREDITS
from .models import ComplianceRecord

URL = '/api/compliance/records'


def person(email, role='youth'):
    return User.objects.create_user(email=email, password='x', role=role, first_name='Ana', last_name='Cruz', is_active=True)


class PollAndSurveyCreditsTests(APITestCase):
    def setUp(self):
        self.admin = person('ad@t.local', 'lgu_admin')
        self.youth = person('y@t.local')

    def test_a_poll_vote_and_a_survey_answer_each_earn_credits_once(self):
        self.client.force_authenticate(self.admin)
        poll = self.client.post('/api/events/polls/', {'question': 'Best day?', 'choices': ['Sat', 'Sun']}, format='json').data
        survey = Survey.objects.create(title='Feedback', created_by=self.admin)
        SurveyQuestion.objects.create(survey=survey, question='Q?')
        self.client.force_authenticate(self.youth)
        self.assertEqual(self.client.post(f"/api/events/polls/{poll['id']}/vote/", {'option': poll['options'][0]['id']}, format='json').status_code, 201)
        self.assertEqual(self.client.post(f'/api/events/surveys/{survey.pk}/submit/', {'answers': {}}, format='json').status_code, 201)
        got = dict(ComplianceRecord.objects.filter(user=self.youth).values_list('record_type', 'value'))
        self.assertEqual(got, {'poll_vote': CREDITS['poll_vote'], 'survey_response': CREDITS['survey_response']})
        mine = self.client.get(f'{URL}/mine/').data
        self.assertEqual(mine['total_credits'], CREDITS['poll_vote'] + CREDITS['survey_response'])


class YearlyTotalAndCertificateTests(APITestCase):
    def setUp(self):
        self.youth = person('y@t.local')
        self.client.force_authenticate(self.youth)
        this_year = timezone.localdate().year
        old = ComplianceRecord.objects.create(user=self.youth, record_type='event_attendance', value=5, description='Attended an old event')
        ComplianceRecord.objects.filter(pk=old.pk).update(recorded_at=timezone.make_aware(dt.datetime(this_year - 1, 6, 1)))
        ComplianceRecord.objects.create(user=self.youth, record_type='course_completion', value=10, description='A course')
        self.year = this_year

    def test_the_total_is_for_one_year_and_the_history_stays(self):
        now = self.client.get(f'{URL}/mine/').data
        self.assertEqual((now['year'], now['total_credits'], now['lifetime_credits'], now['count']), (self.year, 10, 15, 1))
        self.assertEqual(now['years'], [self.year, self.year - 1])
        before = self.client.get(f'{URL}/mine/', {'year': self.year - 1}).data
        self.assertEqual((before['total_credits'], before['count']), (5, 1))

    def test_the_certificate_needs_enough_credits_in_that_year(self):
        r = self.client.get(f'{URL}/certificate/')
        self.assertEqual(r.status_code, 400)
        self.assertIn(str(CERTIFICATE_AT), r.data['detail'])
        ComplianceRecord.objects.create(user=self.youth, record_type='event_attendance', value=CERTIFICATE_AT, description='A lot of events')
        self.assertTrue(self.client.get(f'{URL}/mine/').data['certificate_ready'])
        ok = self.client.get(f'{URL}/certificate/')
        self.assertEqual(ok.status_code, 200)
        self.assertTrue(ok['Content-Type'].startswith('application/pdf') and ok.content.startswith(b'%PDF'))
        self.assertEqual(self.client.get(f'{URL}/certificate/', {'year': self.year - 1}).status_code, 400)   # last year only had 5

    def test_the_certificate_is_private_to_a_signed_in_person(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(f'{URL}/certificate/').status_code, 401)
