from rest_framework.test import APITestCase

from apps.accounts.models import User
from .models import BroadcastNotification, Notification


class DeleteNotificationTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='a@x.com', password='p', role='youth', is_active=True)
        self.other = User.objects.create_user(email='b@x.com', password='p', role='youth', is_active=True)
        self.mine = [Notification.objects.create(user=self.user, title=f'n{i}', message='m', notification_type='event') for i in range(3)]
        self.theirs = Notification.objects.create(user=self.other, title='theirs', message='m', notification_type='event')
        self.announcement = Notification.objects.create(user=self.user, title='ann', message='m', notification_type='announcement')

    def url(self, n):
        return f'/api/notifications/{n.id}/'

    def test_deletes_only_the_selected_one(self):
        self.client.force_authenticate(self.user)
        r = self.client.delete(self.url(self.mine[0]))
        self.assertEqual(r.status_code, 204)
        self.assertFalse(Notification.objects.filter(id=self.mine[0].id).exists())
        # the other four of mine and the other user's one stay, and keep their read state
        self.assertEqual(Notification.objects.filter(user=self.user).count(), 3)
        self.assertTrue(Notification.objects.filter(id=self.theirs.id).exists())
        self.assertEqual(Notification.objects.filter(user=self.user, is_read=True).count(), 0)

    def test_persists_after_reload(self):
        self.client.force_authenticate(self.user)
        self.client.delete(self.url(self.mine[1]))
        ids = [n['id'] for n in self.client.get('/api/notifications/?page_size=50').data['results']]
        self.assertNotIn(self.mine[1].id, ids)

    def test_cannot_delete_someone_elses(self):
        self.client.force_authenticate(self.user)
        r = self.client.delete(self.url(self.theirs))
        self.assertEqual(r.status_code, 404)
        self.assertTrue(Notification.objects.filter(id=self.theirs.id).exists())

    def test_requires_login(self):
        r = self.client.delete(self.url(self.mine[0]))
        self.assertIn(r.status_code, (401, 403))
        self.assertTrue(Notification.objects.filter(id=self.mine[0].id).exists())

    def test_a_message_can_be_deleted_and_the_broadcast_stays(self):
        sent = BroadcastNotification.objects.create(title='b', message='m', target_audience='all')
        Notification.objects.filter(pk=self.announcement.pk).update(broadcast=sent)
        copy = Notification.objects.create(user=self.other, title='ann', message='m', notification_type='announcement', broadcast=sent)
        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.delete(self.url(copy)).status_code, 404)
        self.assertEqual(self.client.delete(self.url(self.announcement)).status_code, 204)
        self.assertFalse(Notification.objects.filter(id=self.announcement.id).exists())
        self.assertTrue(Notification.objects.filter(id=copy.id).exists())
        self.assertEqual(BroadcastNotification.objects.count(), 1)

    def test_unread_count_follows(self):
        self.client.force_authenticate(self.user)
        before = self.client.get('/api/notifications/unread_count/').data['count']
        self.client.delete(self.url(self.mine[0]))
        self.assertEqual(self.client.get('/api/notifications/unread_count/').data['count'], before - 1)

    def test_other_methods_still_blocked(self):
        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.put(self.url(self.mine[0]), {'title': 'x'}).status_code, 405)
        self.assertEqual(self.client.patch(self.url(self.mine[0]), {'title': 'x'}).status_code, 405)


class AdminDeleteNotificationTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(email='ad@x.com', password='p', role='lgu_admin', is_active=True)
        self.other_admin = User.objects.create_user(email='ad2@x.com', password='p', role='lgu_admin', is_active=True)
        self.note = Notification.objects.create(user=self.admin, title='New event registration', message='m', notification_type='system', link='/admin/calendar?event=1')
        self.theirs = Notification.objects.create(user=self.other_admin, title='x', message='m', notification_type='system')

    def test_an_admin_deletes_only_their_own_notification(self):
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.delete(f'/api/notifications/{self.theirs.id}/').status_code, 404)
        self.assertEqual(self.client.delete(f'/api/notifications/{self.note.id}/').status_code, 204)
        self.assertFalse(Notification.objects.filter(id=self.note.id).exists())
        self.assertTrue(Notification.objects.filter(id=self.theirs.id).exists())


class DeleteAllNotificationTests(APITestCase):
    def test_delete_all_removes_only_my_updates_and_keeps_messages_and_other_peoples(self):
        me = User.objects.create_user(email='m@x.com', password='p', role='youth', is_active=True)
        other = User.objects.create_user(email='o@x.com', password='p', role='youth', is_active=True)
        for i in range(3):
            Notification.objects.create(user=me, title=f'n{i}', message='m', notification_type='event')
        Notification.objects.create(user=me, title='ann', message='m', notification_type='announcement')
        Notification.objects.create(user=other, title='theirs', message='m', notification_type='event')
        self.assertEqual(self.client.post('/api/notifications/delete_all/').status_code, 401)
        self.client.force_authenticate(me)
        r = self.client.post('/api/notifications/delete_all/')
        self.assertEqual((r.status_code, r.data['deleted']), (200, 3))
        self.assertEqual(list(Notification.objects.filter(user=me).values_list('title', flat=True)), ['ann'])
        self.assertEqual(Notification.objects.filter(user=other).count(), 1)
