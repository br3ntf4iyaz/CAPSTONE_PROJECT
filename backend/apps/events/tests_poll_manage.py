from datetime import timedelta

from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.events.models import Poll

URL = '/api/events/polls/'


def person(email, role='youth'):
    return User.objects.create_user(email=email, password='Tmp-Audit-5521!', role=role, first_name='Test', last_name='User')


class LydoMakesAndClosesPollsTests(APITestCase):
    def setUp(self):
        self.admin = person('boss@example.com', 'lgu_admin')
        self.youth = person('mark@example.com')

    def make(self, user, **data):
        self.client.force_authenticate(user)
        return self.client.post(URL, {'question': 'Best day?', 'choices': ['Saturday', 'Sunday'], **data}, format='json')

    def test_the_admin_makes_a_poll_that_youth_can_vote_on(self):
        res = self.make(self.admin, ends_at=(timezone.now() + timedelta(days=3)).isoformat())
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual([(o['text'], o['vote_count']) for o in res.data['options']], [('Saturday', 0), ('Sunday', 0)])
        self.client.force_authenticate(self.youth)
        vote = self.client.post(f"{URL}{res.data['id']}/vote/", {'option': res.data['options'][1]['id']}, format='json')
        self.assertEqual(vote.status_code, 201, vote.data)

    def test_bad_polls_are_refused(self):
        for data in ({'choices': ['Only one']}, {'choices': ['Same', 'same']}, {'choices': ['a', ' ']}, {'question': '   '},
                     {'ends_at': (timezone.now() - timedelta(days=1)).isoformat()}):
            self.assertEqual(self.make(self.admin, **data).status_code, 400, data)
        self.assertEqual(self.client.post(URL, {'question': 'No choices?'}, format='json').status_code, 400)
        self.assertFalse(Poll.objects.exists())

    def test_closing_hides_it_from_youth_and_keeps_the_votes(self):
        made = self.make(self.admin).data
        self.client.force_authenticate(self.youth)
        self.client.post(f"{URL}{made['id']}/vote/", {'option': made['options'][0]['id']}, format='json')
        self.client.force_authenticate(self.admin)
        closed = self.client.patch(f"{URL}{made['id']}/", {'is_active': False}, format='json')
        self.assertEqual(closed.status_code, 200, closed.data)
        self.assertEqual((closed.data['is_active'], closed.data['total_votes']), (False, 1))
        changed = self.client.patch(f"{URL}{made['id']}/", {'choices': ['x', 'y']}, format='json')
        self.assertEqual(changed.status_code, 400)
        self.client.force_authenticate(self.youth)
        self.assertEqual(self.client.get(URL).data['count'], 0)
        self.client.force_authenticate(self.admin)
        self.assertTrue(self.client.patch(f"{URL}{made['id']}/", {'is_active': True}, format='json').data['is_active'])

    def test_youth_cannot_make_or_close_polls(self):
        self.assertEqual(self.make(self.youth).status_code, 403)
        made = self.make(self.admin).data
        self.client.force_authenticate(self.youth)
        self.assertEqual(self.client.patch(f"{URL}{made['id']}/", {'is_active': False}, format='json').status_code, 403)
        self.assertEqual(self.client.delete(f"{URL}{made['id']}/").status_code, 403)
