from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.notifications.models import Notification

URL = '/api/events/feedback/'


def person(email, role='youth', **extra):
    return User.objects.create_user(email=email, password='Tmp-Audit-5521!', role=role, first_name=email.split('@')[0].title(), last_name='Test', **extra)


class FeedbackReachesLydoTests(APITestCase):
    def setUp(self):
        self.youth = person('mark@example.com')
        self.other = person('ana@example.com')
        self.admin = person('boss@example.com', 'lgu_admin')
        self.super = person('top@example.com', 'super_admin')
        self.gone = person('old@example.com', 'lgu_admin', is_active=False)

    def send(self, user, **data):
        self.client.force_authenticate(user)
        return self.client.post(URL, {'rating': 5, 'comment': 'Fantastic', **data}, format='json')

    def test_every_active_admin_is_notified_and_nobody_else(self):
        res = self.send(self.youth)
        self.assertEqual(res.status_code, 201, res.data)
        notes = Notification.objects.filter(title='New youth feedback')
        self.assertEqual({n.user for n in notes}, {self.admin, self.super})
        note = notes.get(user=self.admin)
        self.assertEqual(note.link, f"/admin/feedback?feedback={res.data['id']}")
        self.assertIn('Mark Test rated the portal (general feedback) 5/5.', note.message)
        self.assertIn('Fantastic', note.message)
        seen = self.as_user(self.admin, '/api/notifications/?target=admin')
        self.assertIn('New youth feedback', str(seen.data))

    def test_a_rejected_feedback_notifies_nobody(self):
        self.assertEqual(self.send(self.youth, rating=9).status_code, 400)
        self.assertFalse(Notification.objects.exists())

    def as_user(self, user, url):
        self.client.force_authenticate(user)
        return self.client.get(url)

    def test_admin_reads_everything_with_the_sender_and_can_filter(self):
        mine = self.send(self.youth).data['id']
        self.send(self.other, rating=2, comment='Slow page')
        rows = self.as_user(self.admin, URL).data
        self.assertEqual(rows['count'], 2)
        self.assertEqual(rows['results'][-1]['sender_name'], 'Mark Test')
        self.assertEqual(self.as_user(self.admin, URL + '?rating=2').data['count'], 1)
        self.assertEqual(self.as_user(self.admin, URL + '?event=general').data['count'], 2)
        self.assertEqual(self.as_user(self.admin, f'{URL}{mine}/').data['comment'], 'Fantastic')
        total = self.as_user(self.admin, URL + 'summary/').data
        self.assertEqual((total['total'], total['average'], total['by_rating']['5'], total['general']), (2, 3.5, 1, 2))

    def test_youth_see_only_their_own_and_not_the_totals(self):
        mine = self.send(self.youth).data['id']
        self.assertEqual(self.as_user(self.other, URL).data['count'], 0)
        self.assertEqual(self.as_user(self.other, f'{URL}{mine}/').status_code, 404)
        self.assertEqual(self.as_user(self.other, URL + 'summary/').status_code, 403)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(URL).status_code, 401)
