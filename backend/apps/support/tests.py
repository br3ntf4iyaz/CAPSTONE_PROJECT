from rest_framework.test import APITestCase

from apps.accounts.models import AuditLog, User

from .models import SupportTicket

URL = '/api/support/tickets/'


class TicketDeletionTests(APITestCase):
    def setUp(self):
        def make(email, role, first):
            return User.objects.create_user(
                email=email, password='Tmp-Audit-5521!', role=role, first_name=first, last_name='Test')

        self.ana = make('tmp.ana@example.com', 'youth', 'Ana')
        self.ben = make('tmp.ben@example.com', 'youth', 'Ben')
        self.admin = make('tmp.admin@example.com', 'lgu_admin', 'Adela')
        self.a1 = self.ticket(self.ana, 'Ana one')
        self.a2 = self.ticket(self.ana, 'Ana two')
        self.b1 = self.ticket(self.ben, 'Ben one')

    def ticket(self, user, subject):
        return SupportTicket.objects.create(
            user=user, name=user.get_full_name(), email=user.email, subject=subject, message='private words')

    def subjects_seen_by(self, user):
        self.client.force_authenticate(user)
        return sorted(t['subject'] for t in self.client.get(URL).data['results'])

    def test_user_deletes_own_ticket(self):
        self.client.force_authenticate(self.ana)
        self.assertEqual(self.client.delete(f'{URL}{self.a1.pk}/').status_code, 204)
        self.assertEqual(self.subjects_seen_by(self.ana), ['Ana two'])
        self.assertEqual(self.subjects_seen_by(self.admin), ['Ana two', 'Ben one'])
        self.assertFalse(AuditLog.objects.filter(action='support_ticket_deleted').exists())

    def test_user_cannot_delete_another_users_ticket(self):
        self.client.force_authenticate(self.ana)
        self.assertEqual(self.client.delete(f'{URL}{self.b1.pk}/').status_code, 404)
        self.assertTrue(SupportTicket.objects.filter(pk=self.b1.pk).exists())

    def test_delete_mine_only_removes_own(self):
        self.client.force_authenticate(self.ana)
        r = self.client.post(f'{URL}delete-mine/', {'ids': [self.b1.pk], 'user': self.ben.pk}, format='json')
        self.assertEqual((r.status_code, r.data['deleted']), (200, 2))
        self.assertEqual(list(SupportTicket.objects.values_list('pk', flat=True)), [self.b1.pk])
        self.assertEqual(self.client.post(f'{URL}delete-mine/').data['deleted'], 0)

    def test_signed_out_cannot_delete(self):
        for r in (self.client.delete(f'{URL}{self.a1.pk}/'),
                  self.client.post(f'{URL}delete-mine/'),
                  self.client.post(f'{URL}bulk-delete/', {'ids': [self.a1.pk]}, format='json')):
            self.assertEqual(r.status_code, 401)
        self.assertEqual(SupportTicket.objects.count(), 3)

    def test_youth_cannot_bulk_delete_even_their_own(self):
        self.client.force_authenticate(self.ana)
        r = self.client.post(f'{URL}bulk-delete/', {'ids': [self.a1.pk, self.b1.pk]}, format='json')
        self.assertEqual(r.status_code, 403)
        self.assertEqual(SupportTicket.objects.count(), 3)

    def test_admin_single_delete_is_logged_and_leaves_my_concerns(self):
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.delete(f'{URL}{self.b1.pk}/').status_code, 204)
        self.assertEqual(self.subjects_seen_by(self.ben), [])
        log = AuditLog.objects.get(action='support_ticket_deleted')
        self.assertEqual(log.user, self.admin)
        self.assertEqual(log.details, {
            'deleted_by': 'Adela Test', 'ticket_subject': 'Ben one',
            'submitted_by': 'Ben Test', 'delete_type': 'Individual Delete',
        })
        self.assertIsNotNone(log.created_at)

    def test_admin_bulk_delete_only_the_given_tickets(self):
        self.client.force_authenticate(self.admin)
        r = self.client.post(f'{URL}bulk-delete/', {'ids': [self.a1.pk, self.b1.pk, 999999]}, format='json')
        self.assertEqual((r.status_code, r.data['deleted']), (200, 2))
        self.assertEqual(self.subjects_seen_by(self.ana), ['Ana two'])
        self.assertEqual(self.subjects_seen_by(self.ben), [])
        logs = AuditLog.objects.filter(action='support_ticket_deleted')
        self.assertEqual(logs.count(), 2)
        self.assertEqual({entry.details['delete_type'] for entry in logs}, {'Bulk Delete'})

    def test_bulk_delete_rejects_bad_input(self):
        self.client.force_authenticate(self.admin)
        for body in ({}, {'ids': []}, {'ids': 'all'}, {'ids': ['1']}, {'ids': [True]},
                     {'ids': [-1]}, {'ids': [10**30]}, {'ids': list(range(1, 102))}, [1, 2]):
            r = self.client.post(f'{URL}bulk-delete/', body, format='json')
            self.assertEqual(r.status_code, 400, body)
        self.assertEqual(self.client.post(f'{URL}bulk-delete/', {'ids': [999999]}, format='json').status_code, 404)
        self.assertEqual(SupportTicket.objects.count(), 3)
        self.assertFalse(AuditLog.objects.filter(action='support_ticket_deleted').exists())

    def test_audit_log_is_admin_only(self):
        self.client.force_authenticate(self.ana)
        self.assertEqual(self.client.get('/api/auth/admin/audit-logs/').status_code, 403)

    def test_my_summary_counts_all_own_tickets_beyond_one_page(self):
        for i in range(25):
            self.ticket(self.ana, f'More {i}')
        SupportTicket.objects.filter(pk=self.a1.pk).update(status='resolved', admin_response='Done')
        SupportTicket.objects.filter(pk=self.a2.pk).update(status='in_progress', admin_response='  \n ')
        self.client.force_authenticate(self.ana)
        self.assertEqual(self.client.get(f'{URL}my-summary/').data, {'total': 27, 'open': 26, 'replied': 1})
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.get(f'{URL}my-summary/').data, {'total': 0, 'open': 0, 'replied': 0})
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(f'{URL}my-summary/').status_code, 401)

    def test_reply_and_status_still_work(self):
        self.client.force_authenticate(self.admin)
        r = self.client.patch(f'{URL}{self.a1.pk}/', {'status': 'resolved', 'admin_response': 'Fixed'}, format='json')
        self.assertEqual(r.status_code, 200)
        self.a1.refresh_from_db()
        self.assertEqual((self.a1.status, self.a1.admin_response), ('resolved', 'Fixed'))
        self.assertIsNotNone(self.a1.resolved_at)
        self.client.force_authenticate(self.ana)
        self.assertEqual(self.client.patch(f'{URL}{self.a1.pk}/', {'status': 'open'}, format='json').status_code, 403)
