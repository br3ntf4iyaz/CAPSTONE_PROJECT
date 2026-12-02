from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

from apps.notifications.models import Notification

from .auto import record_participation
from .models import ComplianceRecord

User = get_user_model()
MINE = '/api/compliance/records/mine/'


class MyParticipationTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(email='ad@t.local', password='x', role='lgu_admin')
        self.pat = User.objects.create_user(email='pat@t.local', password='x', role='youth', first_name='Pat')
        self.ana = User.objects.create_user(email='ana@t.local', password='x', role='youth', first_name='Ana')

    def told(self, user):
        return Notification.objects.filter(user=user, title='Participation credits added')

    def test_a_record_typed_by_lydo_tells_the_youth(self):
        self.client.force_authenticate(self.admin)
        res = self.client.post('/api/compliance/records/', {'user': self.pat.pk, 'record_type': 'governance_participation', 'value': 3, 'description': 'Council meeting'}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        note = self.told(self.pat).get()
        self.assertEqual((note.message, note.link), ('+3 credits: Council meeting', '/my-participation'))
        self.assertFalse(self.told(self.ana).exists())

    def test_automatic_credits_tell_the_youth_once(self):
        record_participation(self.pat, 'event_attendance', 7, 'Attended "Summit"')
        record_participation(self.pat, 'event_attendance', 7, 'Attended "Summit"')
        self.assertEqual(self.told(self.pat).count(), 1)

    def test_everyone_reads_only_their_own_totals(self):
        record_participation(self.pat, 'event_attendance', 1, 'Attended "A"')
        record_participation(self.pat, 'course_completion', 2, 'Completed B')
        ComplianceRecord.objects.create(user=self.ana, record_type='volunteer_activity', value=50, description='Ana only')
        self.client.force_authenticate(self.pat)
        data = self.client.get(MINE).data
        self.assertEqual((data['count'], data['total_credits']), (2, 15))
        self.assertEqual([(r['record_type'], r['credits']) for r in data['by_type']], [('course_completion', 10), ('event_attendance', 5)])
        self.assertNotIn('Ana only', str(data))
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.get(MINE).data['total_credits'], 0)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(MINE).status_code, 401)
