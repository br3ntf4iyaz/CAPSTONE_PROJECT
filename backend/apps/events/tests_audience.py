from datetime import timedelta

from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.events.models import Poll, Survey, SurveyQuestion
from apps.sk_requirements.models import SKBarangay
from apps.verification.models import IDVerification

POLLS = '/api/events/polls/'
SURVEYS = '/api/events/surveys/'


def person(email, barangay='', role='youth', youth_type='general_youth'):
    u = User.objects.create_user(email=email, password='x', role=role, youth_type=youth_type, first_name='Test', last_name=email.split('@')[0].title(), is_active=True)
    if barangay:
        u.profile.barangay = barangay
        u.profile.save()
    if role == 'youth':
        IDVerification.objects.create(user=u, id_type='umid', status='approved')
    return u


class AudienceTests(APITestCase):
    def setUp(self):
        self.cotta = SKBarangay.objects.create(barangay_name='Cotta')
        SKBarangay.objects.create(barangay_name='Domoit')
        self.admin = person('ad@t.local', role='lgu_admin')
        self.rep = person('rep@t.local', 'Cotta', youth_type='sk')
        self.sk2 = person('sk2@t.local', 'Cotta', youth_type='sk')
        self.cotta.representative = self.rep
        self.cotta.save()
        self.here = person('here@t.local', 'Cotta')
        self.there = person('there@t.local', 'Domoit')

    def as_(self, user):
        self.client.force_authenticate(user)
        return self.client

    def poll(self, user, **extra):
        r = self.as_(user).post(POLLS, {'question': 'Best day?', 'choices': ['Sat', 'Sun'], **extra}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        return r.data

    def ids(self, user, url=POLLS):
        data = self.as_(user).get(url).data
        return {row['id'] for row in (data['results'] if isinstance(data, dict) else data)}

    def test_lydo_chooses_who_a_poll_is_for(self):
        everyone = self.poll(self.admin)
        barangay = self.poll(self.admin, audience='barangay', audience_barangay='cotta')
        only_sk = self.poll(self.admin, audience='sk')
        self.assertEqual(barangay['audience_barangay'], 'Cotta')
        self.assertEqual(self.ids(self.here), {everyone['id'], barangay['id']})
        self.assertEqual(self.ids(self.there), {everyone['id']})
        self.assertEqual(self.ids(self.sk2), {everyone['id'], barangay['id'], only_sk['id']})
        self.assertEqual(self.ids(self.admin), {everyone['id'], barangay['id'], only_sk['id']})

    def test_someone_outside_the_audience_cannot_open_or_vote(self):
        p = self.poll(self.admin, audience='barangay', audience_barangay='Cotta')
        self.assertEqual(self.as_(self.there).get(f"{POLLS}{p['id']}/").status_code, 404)
        self.assertEqual(self.as_(self.there).post(f"{POLLS}{p['id']}/vote/", {'option': p['options'][0]['id']}, format='json').status_code, 404)
        self.assertEqual(self.as_(self.here).post(f"{POLLS}{p['id']}/vote/", {'option': p['options'][0]['id']}, format='json').status_code, 201)

    def test_a_barangay_audience_needs_a_real_barangay(self):
        r = self.as_(self.admin).post(POLLS, {'question': 'Q?', 'choices': ['a', 'b'], 'audience': 'barangay', 'audience_barangay': 'Nowhere'}, format='json')
        self.assertEqual(r.status_code, 400)

    def test_the_sk_representative_makes_polls_and_surveys_for_their_own_barangay_only(self):
        p = self.poll(self.rep, audience='all')   # asking for everyone is ignored
        self.assertEqual((p['audience'], p['audience_barangay']), ('barangay', 'Cotta'))
        r = self.as_(self.rep).post(SURVEYS, {'title': 'Our plans', 'audience': 'sk'}, format='json')
        self.assertEqual((r.status_code, r.data['audience'], r.data['audience_barangay']), (201, 'barangay', 'Cotta'))
        self.assertEqual(self.ids(self.there), set())
        self.assertIn(p['id'], self.ids(self.here))
        # the other SK officials, and young people, cannot make them
        self.assertEqual(self.as_(self.sk2).post(POLLS, {'question': 'Q?', 'choices': ['a', 'b']}, format='json').status_code, 403)
        self.assertEqual(self.as_(self.here).post(SURVEYS, {'title': 'x'}, format='json').status_code, 403)

    def test_the_representative_changes_only_their_own_and_closes_it(self):
        mine = self.poll(self.rep)
        lydo = self.poll(self.admin)
        self.assertEqual(self.as_(self.rep).patch(f"{POLLS}{mine['id']}/", {'is_active': False}, format='json').status_code, 200)
        self.assertEqual(self.as_(self.rep).patch(f"{POLLS}{lydo['id']}/", {'is_active': False}, format='json').status_code, 404)
        self.assertEqual(self.as_(self.rep).delete(f"{POLLS}{lydo['id']}/").status_code, 404)
        self.assertEqual(self.as_(self.rep).delete(f"{POLLS}{mine['id']}/").status_code, 204)

    def test_a_representative_who_lost_the_role_can_no_longer_make_or_change_them(self):
        mine = self.poll(self.rep)
        self.cotta.representative = None
        self.cotta.save()
        self.assertEqual(self.as_(self.rep).post(POLLS, {'question': 'Q?', 'choices': ['a', 'b']}, format='json').status_code, 403)
        self.assertEqual(self.as_(self.rep).patch(f"{POLLS}{mine['id']}/", {'is_active': False}, format='json').status_code, 403)

    def test_a_survey_can_end_on_a_date_or_be_closed_by_hand(self):
        s = Survey.objects.create(title='Short', created_by=self.admin, ends_at=timezone.now() - timedelta(minutes=1))
        SurveyQuestion.objects.create(survey=s, question='Q?')
        r = self.as_(self.here).post(f'{SURVEYS}{s.pk}/submit/', {'answers': {}}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertIn('ended', str(r.data))
        past = self.as_(self.admin).post(SURVEYS, {'title': 'Bad', 'ends_at': (timezone.now() - timedelta(days=1)).isoformat()}, format='json')
        self.assertEqual(past.status_code, 400)

    def test_the_public_list_of_surveys_only_shows_the_ones_for_everyone(self):
        Survey.objects.create(title='Open to all', created_by=self.admin)
        Survey.objects.create(title='Cotta only', created_by=self.admin, audience='barangay', audience_barangay='Cotta')
        self.client.force_authenticate(None)
        data = self.client.get(SURVEYS).data
        titles = [s['title'] for s in (data['results'] if isinstance(data, dict) else data)]
        self.assertEqual(titles, ['Open to all'])
