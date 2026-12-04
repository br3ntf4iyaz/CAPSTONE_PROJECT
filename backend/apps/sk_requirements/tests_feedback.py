from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.notifications.models import Notification
from apps.sk_requirements.models import SKBarangay, SKFeedback

URL = '/api/sk-requirements/feedback/'


class SKFeedbackTests(APITestCase):
    def setUp(self):
        self.here, _ = SKBarangay.objects.get_or_create(barangay_name='Cotta')
        self.there, _ = SKBarangay.objects.get_or_create(barangay_name='Domoit')
        self.admin = self.make('a@example.com', role='lgu_admin')
        self.youth = self.make('y@example.com', 'Cotta', first='Maria', last='Santos')
        self.leader = self.make('l@example.com', 'Cotta', youth_type='youth_org_leader', first='Leo', last='Cruz')
        self.sk = self.make('sk@example.com', 'Cotta', youth_type='sk')
        self.other_sk = self.make('sk2@example.com', 'Domoit', youth_type='sk')

    def make(self, email, barangay='', first='A', last='B', **kw):
        u = User.objects.create_user(email=email, password='p', first_name=first, last_name=last, is_email_verified=True, **kw)
        if barangay:
            u.profile.barangay = barangay
            u.profile.save()
        return u

    def send(self, user, **data):
        self.client.force_authenticate(user)
        r = self.client.post(URL, {'category': 'concern', 'subject': 'Street lights', 'message': 'It is dark', **data}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        return r.data['id']

    def listed(self, user, **params):
        self.client.force_authenticate(user)
        return [row['id'] for row in self.client.get(URL, params).data['results']]

    def test_admin_and_the_right_sk_are_told(self):
        pk = self.send(self.youth)
        self.assertEqual(Notification.objects.get(user=self.admin, title='New SK feedback').link, f'/admin/sk-feedback?feedback={pk}')
        self.assertTrue(Notification.objects.filter(user=self.sk, title='New feedback for your SK').exists())
        self.assertFalse(Notification.objects.filter(user=self.other_sk).exists())

    def test_anonymous_stays_anonymous_everywhere(self):
        pk = self.send(self.youth, is_anonymous=True)
        self.client.force_authenticate(self.admin)
        row = self.client.get(f'{URL}{pk}/').data
        self.assertEqual((row['submitter_name'], row['submitter_type']), ('Anonymous', ''))
        for notice in Notification.objects.all():
            self.assertNotIn('Maria', notice.message)
        self.assertEqual(self.listed(self.admin, search='Maria'), [])
        self.assertEqual(self.listed(self.admin, account='general_youth'), [])
        self.assertEqual(self.listed(self.admin, search='Street'), [pk])

    def test_filters_and_search(self):
        a = self.send(self.youth)
        b = self.send(self.leader, category='praise', subject='Thank you', message='Good job')
        self.assertEqual(self.listed(self.admin), [b, a])
        self.assertEqual(self.listed(self.admin, category='praise'), [b])
        self.assertEqual(self.listed(self.admin, account='youth_org_leader'), [b])
        self.assertEqual(self.listed(self.admin, search='maria santos'), [a])
        self.assertEqual(self.listed(self.admin, barangay=self.there.pk), [])
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.patch(f'{URL}{a}/', {'status': 'resolved'}, format='json').status_code, 200)
        self.assertEqual(self.listed(self.admin, status='resolved'), [a])
        s = self.client.get(f'{URL}summary/').data
        self.assertEqual((s['total'], s['by_status']), (2, {'received': 1, 'resolved': 1}))

    def test_more_than_one_page(self):
        for i in range(23):
            SKFeedback.objects.create(barangay=self.here, submitted_by=self.youth, subject=f's{i}', message='m')
        self.client.force_authenticate(self.admin)
        r = self.client.get(URL)
        self.assertEqual((r.data['count'], len(r.data['results'])), (23, 20))

    def test_who_may_not_look(self):
        pk = self.send(self.youth)
        self.assertEqual(self.listed(self.youth), [])
        self.assertEqual(self.listed(self.other_sk), [])
        self.assertEqual(self.listed(self.sk), [pk])
        self.client.force_authenticate(self.youth)
        self.assertEqual(self.client.get(f'{URL}summary/').status_code, 403)
        self.assertEqual(self.client.patch(f'{URL}{pk}/', {'status': 'resolved'}, format='json').status_code, 403)
        self.client.force_authenticate(self.other_sk)
        self.assertEqual(self.client.patch(f'{URL}{pk}/', {'status': 'resolved'}, format='json').status_code, 404)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(URL).status_code, 401)
