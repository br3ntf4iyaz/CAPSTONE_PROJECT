from datetime import timedelta

from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import AuditLog, User
from apps.events.models import Poll, PollOption, PollResponse
from apps.notifications.models import Notification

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


class LydoEditsAClosedPollTests(APITestCase):
    def setUp(self):
        self.admin = person('boss@example.com', 'lgu_admin')
        self.youth = person('mark@example.com')
        self.client.force_authenticate(self.admin)
        self.poll = self.client.post(URL, {'question': 'Best day?', 'choices': ['Saturday', 'Sunday', 'Monday']}, format='json').data
        self.sat, self.sun, self.mon = self.poll['options']
        self.client.force_authenticate(self.youth)
        self.client.post(f"{URL}{self.poll['id']}/vote/", {'option': self.sat['id']}, format='json')
        self.client.force_authenticate(self.admin)

    def patch(self, **data):
        return self.client.patch(f"{URL}{self.poll['id']}/", data, format='json')

    def rows(self, *items):
        return [{'id': o['id'], 'text': t} if o else {'text': t} for o, t in items]

    def test_an_open_poll_cannot_be_edited(self):
        res = self.patch(question='Changed?')
        self.assertEqual(res.status_code, 400)
        self.assertIn('Close the poll', str(res.data))
        self.assertEqual(Poll.objects.get(pk=self.poll['id']).question, 'Best day?')

    def test_a_closed_poll_is_edited_and_keeps_its_votes(self):
        self.patch(is_active=False)
        end = (timezone.now() + timedelta(days=5)).isoformat()
        res = self.patch(question='Best day for the assembly?', ends_at=end,
                         edited_options=self.rows((self.sat, 'Saturday morning'), (self.sun, 'Sunday'), (None, 'Friday')))
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['question'], 'Best day for the assembly?')
        self.assertEqual([(o['text'], o['vote_count']) for o in res.data['options']], [('Saturday morning', 1), ('Sunday', 0), ('Friday', 0)])
        self.assertFalse(res.data['is_active'])

    def test_a_voted_choice_cannot_be_removed(self):
        self.patch(is_active=False)
        res = self.patch(question='New?', edited_options=self.rows((self.sun, 'Sunday'), (self.mon, 'Monday')))
        self.assertEqual(res.status_code, 400)
        self.assertIn('already has votes', str(res.data))
        after = self.client.get(f"{URL}{self.poll['id']}/").data
        self.assertEqual((after['question'], len(after['options']), after['total_votes']), ('Best day?', 3, 1))

    def test_bad_edits_are_refused(self):
        self.patch(is_active=False)
        other = self.client.post(URL, {'question': 'Other?', 'choices': ['a', 'b']}, format='json').data['options'][0]
        for rows in (self.rows((self.sat, 'Saturday')), self.rows((self.sat, 'Same'), (None, 'same')),
                     self.rows((self.sat, ' '), (None, 'x')), self.rows((self.sat, 'x'), (other, 'y')),
                     self.rows((self.sat, 'x'), (self.sat, 'y'))):
            self.assertEqual(self.patch(edited_options=rows).status_code, 400, rows)

    def test_youth_cannot_edit(self):
        self.patch(is_active=False)
        self.client.force_authenticate(self.youth)
        self.assertIn(self.patch(question='Hacked?').status_code, (403, 404))


class LydoDeletesPollsTests(APITestCase):
    def setUp(self):
        self.admin = person('boss@example.com', 'lgu_admin')
        self.youth = person('mark@example.com')
        self.client.force_authenticate(self.admin)
        self.poll, self.other = (self.client.post(URL, {'question': q, 'choices': ['a', 'b']}, format='json').data for q in ('Sample?', 'Keep?'))
        self.client.force_authenticate(self.youth)
        for p in (self.poll, self.other):
            self.client.post(f"{URL}{p['id']}/vote/", {'option': p['options'][0]['id']}, format='json')

    def test_the_admin_deletes_one_poll_with_its_votes_and_notices(self):
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.delete(f"{URL}{self.poll['id']}/").status_code, 204)
        self.assertEqual(list(Poll.objects.values_list('question', flat=True)), ['Keep?'])
        self.assertEqual((PollOption.objects.count(), PollResponse.objects.count()), (2, 1))
        self.assertEqual(list(Notification.objects.filter(title='New poll vote').values_list('link', flat=True)), [f"/admin/polls?poll={self.other['id']}"])
        log = AuditLog.objects.get(action='poll_deleted')
        self.assertEqual((log.user, log.details['question'], log.details['votes_removed']), (self.admin, 'Sample?', 1))

    def test_youth_cannot_delete(self):
        self.assertEqual(self.client.delete(f"{URL}{self.poll['id']}/").status_code, 403)
        self.assertEqual(Poll.objects.count(), 2)
        self.assertFalse(AuditLog.objects.filter(action='poll_deleted').exists())
