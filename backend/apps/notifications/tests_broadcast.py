from datetime import timedelta
from importlib import import_module

from django.apps import apps as real_apps
from django.core import mail
from django.test import override_settings
from rest_framework.test import APITestCase

from apps.accounts.models import AuditLog, User
from .models import BroadcastNotification, Notification


def person(email, role='youth', youth_type='general_youth', **extra):
    return User.objects.create_user(email=email, password='p', role=role, youth_type=youth_type, first_name=email.split('@')[0], **extra)


class Base(APITestCase):
    def setUp(self):
        self.admin = person('boss@x.com', 'super_admin', '')
        self.staff = person('staff@x.com', 'lgu_admin', '')
        self.staff2 = person('staff2@x.com', 'lgu_admin', '')
        self.sk = person('sk@x.com', youth_type='sk')
        self.sk2 = person('sk2@x.com', youth_type='sk')
        self.leader = person('lead@x.com', youth_type='youth_org_leader')
        self.youth = person('gen@x.com')
        self.gone = person('gone@x.com', youth_type='sk', is_active=False)

    def send(self, user, audience='all', **extra):
        self.client.force_authenticate(user)
        return self.client.post('/api/notifications/', {'title': 'Accomplishment Reports', 'message': 'Please submit.', 'target_audience': audience, **extra}, format='json')

    def got(self):
        return {n.user.email.split('@')[0] for n in Notification.objects.all()}


class SenderIsExcludedTests(Base):
    def test_every_audience_leaves_the_sender_out_and_has_no_duplicates(self):
        expected = {
            'all': {'staff', 'staff2', 'sk', 'sk2', 'lead', 'gen'},
            'sk': {'sk', 'sk2'}, 'youth_leaders': {'lead'}, 'general': {'gen'}, 'lgu_admin': {'staff', 'staff2'},
        }
        for audience, people in expected.items():
            Notification.objects.all().delete()
            res = self.send(self.admin, audience)
            self.assertEqual(res.status_code, 201, res.data)
            self.assertEqual(self.got(), people, audience)
            self.assertEqual((Notification.objects.count(), res.data['recipient_count']), (len(people), len(people)))
            self.assertEqual(Notification.objects.exclude(broadcast_id=res.data['id']).count(), 0)

    @override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
    def test_the_sender_is_not_emailed_either(self):
        self.send(self.staff, 'lgu_admin', send_email=True)
        self.assertEqual(sorted(m.to[0] for m in mail.outbox), ['boss@x.com', 'staff2@x.com'])

    def test_nobody_else_in_the_audience_sends_nothing(self):
        User.objects.filter(pk__in=[self.staff.pk, self.staff2.pk]).update(is_active=False)
        res = self.send(self.admin, 'lgu_admin')
        self.assertEqual(res.status_code, 400)
        self.assertFalse(BroadcastNotification.objects.exists())

    def test_youth_cannot_broadcast(self):
        self.assertEqual(self.send(self.sk).status_code, 403)


class DeleteSentReminderTests(Base):
    def setUp(self):
        super().setUp()
        self.first = self.send(self.staff, 'sk').data['id']
        self.second = self.send(self.staff, 'sk').data['id']   # same words: still its own broadcast
        self.other = Notification.objects.create(user=self.sk, title='Accomplishment Reports', message='Please submit.', notification_type='system')

    def delete(self, user, pk):
        self.client.force_authenticate(user)
        return self.client.delete(f'/api/notifications/broadcasts/{pk}/')

    def test_it_leaves_every_inbox_and_nothing_else(self):
        res = self.delete(self.staff, self.first)
        self.assertEqual((res.status_code, res.data['inbox_copies_removed']), (200, 2))
        self.assertEqual(list(BroadcastNotification.objects.values_list('pk', flat=True)), [self.second])
        self.assertEqual(Notification.objects.filter(broadcast_id=self.second).count(), 2)
        self.assertTrue(Notification.objects.filter(pk=self.other.pk).exists())
        self.client.force_authenticate(self.sk)
        self.assertEqual(self.client.get('/api/notifications/unread_count/').data['count'], 2)
        self.assertEqual(AuditLog.objects.get(action='broadcast_deleted').details['inbox_copies_removed'], 2)
        self.assertEqual(self.delete(self.staff, self.first).status_code, 404)

    def test_only_the_sender_or_a_super_admin(self):
        self.assertEqual(self.delete(self.staff2, self.first).status_code, 403)
        self.assertEqual(self.delete(self.sk, self.first).status_code, 403)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.delete(f'/api/notifications/broadcasts/{self.first}/').status_code, 401)
        self.assertEqual(BroadcastNotification.objects.count(), 2)
        self.client.force_authenticate(self.staff2)
        rows = self.client.get('/api/notifications/admin-history/').data
        self.assertEqual([(r['can_delete'], r['in_inboxes']) for r in rows], [(False, 2), (False, 2)])
        self.assertEqual(self.delete(self.admin, self.first).status_code, 200)

    def test_one_person_deleting_their_copy_keeps_the_history_and_the_others(self):
        mine = Notification.objects.get(user=self.sk, broadcast_id=self.first)
        self.client.force_authenticate(self.sk)
        self.assertEqual(self.client.delete(f'/api/notifications/{mine.pk}/').status_code, 204)
        self.assertEqual(Notification.objects.filter(broadcast_id=self.first).count(), 1)
        self.assertEqual(BroadcastNotification.objects.count(), 2)

    def test_delete_all_can_include_messages_and_only_mine(self):
        self.client.force_authenticate(self.sk)
        self.assertEqual(self.client.post('/api/notifications/delete_all/').data['deleted'], 1)
        self.assertEqual(self.client.post('/api/notifications/delete_all/', {'include_messages': True}, format='json').data['deleted'], 2)
        self.assertEqual(Notification.objects.filter(user=self.sk2).count(), 2)
        self.assertEqual(BroadcastNotification.objects.count(), 2)


class OldMessagesAreLinkedTests(Base):
    def test_copies_sent_before_the_link_existed_are_matched_to_their_broadcast(self):
        def old(minutes_ago, **extra):
            b = BroadcastNotification.objects.create(title='T', message='M', target_audience='sk')
            return b

        first, second = old(0), old(0)
        base = first.sent_at - timedelta(days=2)
        BroadcastNotification.objects.filter(pk=first.pk).update(sent_at=base)
        BroadcastNotification.objects.filter(pk=second.pk).update(sent_at=base + timedelta(days=1))

        def copy(when, title='T'):
            n = Notification.objects.create(user=self.sk, title=title, message='M', notification_type='announcement')
            Notification.objects.filter(pk=n.pk).update(created_at=when)
            return n

        a = copy(base + timedelta(seconds=2))
        b = copy(base + timedelta(days=1, seconds=3))
        stray = copy(base + timedelta(hours=5))
        other_title = copy(base + timedelta(seconds=2), title='Other')
        import_module('apps.notifications.migrations.0011_link_old_broadcast_copies').link(real_apps, None)
        found = {n.pk: n.broadcast_id for n in Notification.objects.all()}
        self.assertEqual((found[a.pk], found[b.pk], found[stray.pk], found[other_title.pk]), (first.pk, second.pk, None, None))
