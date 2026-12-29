from datetime import timedelta

from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import AccountSanction, AuditLog, User
from apps.notifications.models import Notification
from apps.sk_requirements.identity import same_person
from apps.sk_requirements.models import FeedbackReport, SKBarangay, SKFeedback, SKMember
from apps.verification.models import IDVerification
from apps.youth_orgs.models import OrgOfficer, YouthOrganization

URL = '/api/sk-requirements/feedback/'
REPORTS = '/api/sk-requirements/feedback-reports/'
MODERATION = '/api/auth/admin/moderation/'
PW = 'Tmp-Audit-5521!'


class Base(APITestCase):
    def setUp(self):
        cache.clear()
        self.here, _ = SKBarangay.objects.get_or_create(barangay_name='Cotta')
        self.there, _ = SKBarangay.objects.get_or_create(barangay_name='Domoit')
        self.admin = self.make('admin@example.com', role='lgu_admin', first='Ada', last='Admin')
        self.boss = self.make('boss@example.com', role='super_admin')
        self.youth = self.make('maria@example.com', 'Cotta', first='Maria', last='Santos')
        self.leader = self.make('leo@example.com', 'Cotta', youth_type='youth_org_leader', first='Leo', last='Cruz')
        self.sk = self.make('mark@example.com', 'Cotta', youth_type='sk', first='Mark Jayson', last='Ramilo')
        self.sk2 = self.make('ana@example.com', 'Cotta', youth_type='sk', first='Ana', last='Reyes')
        self.far_sk = self.make('far@example.com', 'Domoit', youth_type='sk', first='Far', last='Away')
        self.kagawad = SKMember.objects.create(barangay=self.here, position='kagawad', name='Hon. Mark Jayson D. Ramilo')
        self.org = YouthOrganization.objects.create(name='Youth Circle', status='approved', is_active=True, barangay='Cotta', submitted_by=self.leader)
        OrgOfficer.objects.create(organization=self.org, position='president', name='Leo Cruz', user=self.leader)

    def make(self, email, barangay='', first='A', last='B', verified=True, **kw):
        u = User.objects.create_user(email=email, password=PW, first_name=first, last_name=last, is_email_verified=True, **kw)
        if barangay:
            u.profile.barangay = barangay
            u.profile.save()
        if verified and u.role == 'youth':
            IDVerification.objects.create(user=u, status='approved', id_type='national_id')
        return User.objects.get(pk=u.pk)

    def as_(self, user):
        self.client.force_authenticate(user)
        return self.client

    def send(self, user, expect=201, **data):
        body = {'recipient': 'sk', 'category': 'concern', 'subject': 'Street lights', 'message': 'It is dark', **data}
        r = self.as_(user).post(URL, body, format='json')
        self.assertEqual(r.status_code, expect, r.data)
        return r.data.get('id') if expect == 201 else r.data

    def ids(self, user, url=URL, **params):
        return [row['id'] for row in self.as_(user).get(url, params).data['results']]

    def one(self, user, pk):
        r = self.as_(user).get(f'{URL}{pk}/')
        self.assertEqual(r.status_code, 200, r.data)
        return r.data

    def report(self, user, pk, **data):
        return self.as_(user).post(f'{URL}{pk}/report/', {'reason': 'harassment', 'description': 'This message harasses a person.', **data}, format='json')


class SenderIdentityTests(Base):
    def test_sk_official_is_identified_from_the_records(self):
        pk = self.send(self.sk, recipient='org_leader', organization=self.org.pk)
        got = self.one(self.admin, pk)
        self.assertEqual((got['sender_name'], got['sender_email'], got['sender_type_display']), ('Mark Jayson Ramilo', 'mark@example.com', 'SK Official'))
        self.assertEqual((got['sender_position'], got['sender_position_source'], got['sender_barangay']), ('SK Kagawad', 'records', 'Cotta'))
        self.assertEqual((got['recipient'], got['organization_name'], got['sender_ref']), ('org_leader', 'Youth Circle', self.sk.pk))

    def test_chairperson_and_a_position_only_written_in_the_profile(self):
        self.here.sk_chairperson = 'Ana Reyes'
        self.here.save()
        self.assertEqual(self.one(self.admin, self.send(self.sk2))['sender_position'], 'SK Chairperson')
        self.far_sk.profile.sk_position = 'SK Secretary'
        self.far_sk.profile.save()
        got = self.one(self.admin, self.send(self.far_sk))
        self.assertEqual((got['sender_position'], got['sender_position_source']), ('SK Secretary', 'profile'))

    def test_leader_and_general_youth(self):
        got = self.one(self.admin, self.send(self.leader))
        self.assertEqual((got['sender_organization'], got['sender_position'], got['sender_type_display']), ('Youth Circle', 'President', 'Youth Organization Leader'))
        got = self.one(self.admin, self.send(self.youth, recipient='general_youth', category='other'))
        self.assertEqual((got['sender_name'], got['sender_email'], got['sender_type_display'], got['sender_barangay']),
                         ('Maria Santos', 'maria@example.com', 'General Youth', 'Cotta'))
        self.assertEqual((got['recipient'], got['barangay_name']), ('general_youth', ''))

    def test_the_official_it_is_about_comes_from_the_records(self):
        pk = self.send(self.youth, barangay=self.here.pk, official=str(self.kagawad.pk))
        got = self.one(self.admin, pk)
        self.assertEqual((got['barangay_name'], got['target_official'], got['target_official_position']), ('Cotta', 'Hon. Mark Jayson D. Ramilo', 'SK Kagawad'))
        self.assertIn('official', str(self.send(self.youth, expect=400, barangay=self.there.pk, official=str(self.kagawad.pk), subject='x')['detail']))
        other = self.send(self.youth, barangay=self.there.pk, subject='About Domoit')
        self.assertEqual(self.ids(self.far_sk), [other])
        councils = self.as_(self.youth).get(URL + 'targets/').data['barangays']
        mine = next(c for c in councils if c['name'] == 'Cotta')
        self.assertEqual(mine['officials'][0]['position'], 'SK Kagawad')
        self.assertNotIn('email', str(mine))

    def test_nothing_about_the_sender_comes_from_the_form(self):
        pk = self.send(self.youth, sender_name='Somebody Else', sender_email='x@example.com', sender_type='sk', sender_ref=1, submitted_by=self.sk.pk, status='resolved')
        row = SKFeedback.objects.get(pk=pk)
        self.assertEqual((row.sender_name, row.sender_email, row.sender_type, row.submitted_by, row.status),
                         ('Maria Santos', 'maria@example.com', 'general_youth', self.youth, 'received'))

    def test_the_identity_stays_when_the_account_changes(self):
        pk = self.send(self.sk)
        self.sk.first_name, self.sk.email = 'Changed', 'new@example.com'
        self.sk.save()
        self.sk.profile.barangay = 'Domoit'
        self.sk.profile.save()
        self.kagawad.delete()
        got = self.one(self.admin, pk)
        self.assertEqual((got['sender_name'], got['sender_email'], got['sender_barangay'], got['sender_position']),
                         ('Mark Jayson Ramilo', 'mark@example.com', 'Cotta', 'SK Kagawad'))
        self.assertEqual(got['sender_account']['email'], 'new@example.com')

    def test_only_verified_members_send(self):
        for user, code in ((self.make('p@example.com', 'Cotta', verified=False), 'verify_first'), (self.admin, 'staff')):
            self.assertEqual(self.send(user, expect=403)['code'], code)
        pending = self.make('q@example.com', 'Cotta', verified=False)
        IDVerification.objects.create(user=pending, status='pending', id_type='national_id')
        self.send(User.objects.get(pk=pending.pk), expect=403)
        unconfirmed = self.make('r@example.com', 'Cotta')
        unconfirmed.is_email_verified = False
        unconfirmed.save()
        self.assertEqual(self.send(unconfirmed, expect=403)['code'], 'verify_email')
        self.youth.is_active = False
        self.assertEqual(self.send(self.youth, expect=403)['code'], 'inactive')
        self.client.force_authenticate(None)
        self.assertEqual(self.client.post(URL, {}, format='json').status_code, 401)
        self.assertFalse(SKFeedback.objects.exists())

    def test_the_same_message_is_not_saved_twice(self):
        self.send(self.youth)
        self.send(self.youth, expect=400)
        self.assertEqual(SKFeedback.objects.count(), 1)

    def test_names_in_the_records(self):
        self.assertTrue(same_person(('Juan', 'Dela Cruz'), 'Hon. Juan P. Dela Cruz Jr.'))
        for other in ('Juana Dela Cruz', 'Juan Santos', ''):
            self.assertFalse(same_person(('Juan', 'Dela Cruz'), other), other)


class PrivacyAndAccessTests(Base):
    def private(self, got):
        self.assertNotIn('@example.com', str(got))
        for key in ('sender_email', 'sender_ref', 'sender_username', 'sender_account', 'sender_details', 'reports'):
            self.assertNotIn(key, got)

    def test_the_sk_it_is_for_never_gets_the_email(self):
        got = self.one(self.sk, self.send(self.youth))
        self.assertEqual((got['submitter_name'], got['sender_barangay'], got['sender_type_display']), ('Maria Santos', 'Cotta', 'General Youth'))
        self.private(got)
        self.private(self.as_(self.sk).get(URL).data['results'][0])

    def test_the_leader_of_the_organization_reads_what_is_about_it(self):
        pk = self.send(self.sk, recipient='org_leader', organization=self.org.pk)
        loose = self.send(self.youth, recipient='org_leader', subject='No organization named')
        self.assertEqual(self.ids(self.leader), [pk])
        got = self.one(self.leader, pk)
        self.assertEqual((got['submitter_name'], got['sender_position'], got['sender_barangay']), ('Mark Jayson Ramilo', 'SK Kagawad', 'Cotta'))
        self.private(got)
        self.assertTrue(Notification.objects.filter(user=self.leader, title='New feedback for your organization').exists())
        self.assertEqual(self.as_(self.leader).patch(f'{URL}{pk}/', {'status': 'resolved'}, format='json').status_code, 403)
        self.assertEqual(self.as_(self.leader).get(f'{URL}{loose}/').status_code, 404)

    def test_a_hidden_name_is_hidden_from_recipients_but_not_from_lydo(self):
        pk = self.send(self.youth, is_anonymous=True)
        got = self.one(self.sk, pk)
        self.assertEqual((got['submitter_name'], got['sender_barangay'], got['submitter_type']), ('Name hidden', '', ''))
        self.assertNotIn('Maria', str(got))
        self.assertEqual(self.ids(self.sk, search='Maria'), [])
        self.assertEqual(self.one(self.admin, pk)['submitter_name'], 'Maria Santos')
        self.assertEqual(self.ids(self.admin, search='maria@example.com'), [pk])
        self.assertNotIn('Maria', Notification.objects.get(user=self.sk).message)
        self.assertIn('Maria', Notification.objects.get(user=self.admin).message)

    def test_who_reads_what(self):
        for_sk = self.send(self.youth)
        general = self.send(self.youth, recipient='general_youth', subject='General')
        self.assertEqual(self.ids(self.sk), [for_sk])
        self.assertEqual(self.ids(self.far_sk), [])
        self.assertEqual(self.ids(self.leader), [])
        self.assertEqual(self.ids(self.admin), [general, for_sk])
        unverified = self.make('u@example.com', 'Cotta', youth_type='sk', verified=False)
        self.assertEqual(self.ids(unverified), [])
        for stranger in (self.leader, self.far_sk, unverified):
            self.assertEqual(self.as_(stranger).get(f'{URL}{for_sk}/').status_code, 404)
        self.assertEqual(self.as_(self.sk).get(f'{URL}{general}/').status_code, 404)
        self.assertEqual(self.as_(self.youth).get(f'{URL}summary/').status_code, 403)
        self.assertEqual(self.as_(self.sk).get(f'{URL}filters/').status_code, 403)
        self.assertEqual(self.as_(self.sk).get(REPORTS).status_code, 403)


class DeletingTests(Base):
    def test_the_sender_takes_it_out_of_their_inbox_and_nothing_is_lost(self):
        pk = self.send(self.youth)
        self.report(self.sk, pk)
        for other in (self.leader, self.sk, self.admin):
            self.assertEqual(self.as_(other).delete(f'{URL}{pk}/').status_code, 404)
        self.assertEqual(self.as_(self.youth).delete(f'{URL}{pk}/').status_code, 204)
        self.assertEqual(self.ids(self.youth, URL + 'mine/'), [])
        self.assertEqual(self.as_(self.youth).get(f'{URL}{pk}/').status_code, 404)
        got = self.one(self.admin, pk)
        self.assertIsNotNone(got['deleted_by_sender_at'])
        self.assertEqual((got['sender_name'], got['report_count'], got['reports'][0]['status']), ('Maria Santos', 1, 'pending'))
        self.assertTrue(AuditLog.objects.filter(action='feedback_deleted_by_sender', object_id=pk).exists())

    def test_only_lydo_erases_it_for_good(self):
        pk = self.send(self.youth)
        self.report(self.sk, pk)
        keep = self.send(self.leader, subject='Another one')
        for other in (self.youth, self.sk, self.leader):
            self.assertEqual(self.as_(other).delete(f'{URL}{pk}/purge/').status_code, 403)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.delete(f'{URL}{pk}/purge/').status_code, 401)
        self.assertEqual(self.as_(self.admin).delete(f'{URL}{pk}/purge/').status_code, 204)
        self.assertEqual(self.ids(self.admin), [keep])
        self.assertEqual(self.ids(self.youth, URL + 'mine/'), [])
        self.assertFalse(FeedbackReport.objects.filter(feedback_id=pk).exists())
        self.assertFalse(Notification.objects.filter(link=f'/admin/user-feedback?feedback={pk}').exists())
        self.assertTrue(Notification.objects.filter(link=f'/admin/user-feedback?feedback={keep}').exists())
        entry = AuditLog.objects.get(action='feedback_deleted_permanently')
        self.assertEqual((entry.user, entry.object_id, entry.details['sender'], entry.details['reports']), (self.admin, pk, 'Maria Santos', 1))
        self.assertEqual(self.as_(self.boss).delete(f'{URL}{pk}/purge/').status_code, 404)

    def test_deleting_the_account_keeps_the_record_of_who_sent_it(self):
        pk = self.send(self.youth)
        self.youth.delete()
        got = self.one(self.admin, pk)
        self.assertEqual((got['sender_name'], got['sender_email'], got['sender_account']), ('Maria Santos', 'maria@example.com', None))


class StatusTests(Base):
    def test_status_and_response_reach_the_sender_once(self):
        pk = self.send(self.youth)
        url = f'{URL}{pk}/'
        for _ in range(2):
            self.assertEqual(self.as_(self.admin).patch(url, {'status': 'acknowledged'}, format='json').status_code, 200)
        self.as_(self.admin).patch(url, {'status': 'resolved', 'response': 'The lights are fixed.'}, format='json')
        self.as_(self.admin).patch(url, {'response': 'The lights are fixed.', 'status': 'resolved'}, format='json')
        titles = list(Notification.objects.filter(user=self.youth).order_by('pk').values_list('title', flat=True))
        self.assertEqual(titles, ['Your feedback was acknowledged', 'LYDO responded to your feedback'])
        mine = self.as_(self.youth).get(URL + 'mine/').data['results'][0]
        self.assertEqual((mine['status'], mine['response']), ('resolved', 'The lights are fixed.'))
        self.assertEqual(SKFeedback.objects.count(), 1)
        self.assertEqual(Notification.objects.filter(title='New user feedback', user=self.admin).count(), 1)
        self.assertFalse(Notification.objects.filter(user=self.youth, title='New user feedback').exists())

    def test_who_may_change_it(self):
        pk = self.send(self.youth)
        self.here.representative = self.sk
        self.here.save()
        self.assertEqual(self.as_(self.youth).patch(f'{URL}{pk}/', {'status': 'resolved'}, format='json').status_code, 404)
        # only the representative of the barangay answers; the other SK officials read
        self.assertEqual(self.as_(self.sk2).patch(f'{URL}{pk}/', {'response': 'hi'}, format='json').status_code, 403)
        self.assertEqual(self.as_(self.sk2).patch(f'{URL}{pk}/', {'status': 'acknowledged'}, format='json').status_code, 403)
        self.assertEqual(self.as_(self.sk).patch(f'{URL}{pk}/', {'status': 'acknowledged'}, format='json').status_code, 200)
        self.assertEqual(self.as_(self.far_sk).patch(f'{URL}{pk}/', {'status': 'resolved'}, format='json').status_code, 404)

    def test_the_sk_representative_answers_and_the_sender_is_told_who(self):
        pk = self.send(self.youth)
        self.here.representative = self.sk
        self.here.save()
        r = self.as_(self.sk).patch(f'{URL}{pk}/', {'response': 'We will fix the lights this week.', 'status': 'acknowledged'}, format='json')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(Notification.objects.filter(user=self.youth, title='Your SK responded to your feedback').count(), 1)
        mine = self.as_(self.youth).get(URL + 'mine/').data['results'][0]
        self.assertEqual((mine['response'], mine['responder']), ('We will fix the lights this week.', 'SK'))
        self.as_(self.admin).patch(f'{URL}{pk}/', {'response': 'LYDO follows up.'}, format='json')
        self.assertEqual(self.as_(self.youth).get(URL + 'mine/').data['results'][0]['responder'], 'LYDO')

    def test_an_anonymous_feedback_hides_the_sender_from_the_sk_but_not_from_lydo(self):
        pk = self.send(self.youth, is_anonymous=True)
        seen_by_sk = self.one(self.sk, pk)
        self.assertEqual(seen_by_sk['submitter_name'], 'Name hidden')
        self.assertNotIn('Maria', str(seen_by_sk))
        self.assertIn('Maria', str(self.one(self.admin, pk)))


class FilterTests(Base):
    def test_filters_together_and_counts(self):
        a = self.send(self.youth)
        b = self.send(self.leader, recipient='org_leader', category='praise', subject='Thank you', message='Good job')
        c = self.send(self.sk, recipient='general_youth', category='complaint', subject='Noise', message='Too loud')
        self.report(self.sk, a)
        self.assertEqual(self.ids(self.admin, recipient='org_leader'), [b])
        self.assertEqual(self.ids(self.admin, sender_type='sk'), [c])
        self.assertEqual(self.ids(self.admin, category='complaint'), [c])
        self.assertEqual(self.ids(self.admin, report='pending'), [a])
        self.assertEqual(self.ids(self.admin, report='any'), [a])
        self.assertEqual(self.ids(self.admin, report='none'), [c, b])
        self.assertEqual(self.ids(self.admin, report='dismissed'), [])
        self.assertEqual(self.ids(self.admin, organization='Youth Circle'), [b])
        self.assertEqual(self.ids(self.admin, search='youth circle'), [b])
        self.assertEqual(self.ids(self.admin, search='Ramilo'), [c])
        self.assertEqual(self.ids(self.admin, search='kagawad'), [c])
        self.assertEqual(self.ids(self.admin, barangay='Domoit'), [])
        today = timezone.localdate()
        self.assertEqual(len(self.ids(self.admin, date_from=today.isoformat(), date_to=today.isoformat())), 3)
        self.assertEqual(self.ids(self.admin, date_to=(today - timedelta(days=1)).isoformat()), [])
        self.assertEqual(len(self.ids(self.admin, date_from='2026-13-45')), 3)
        self.assertEqual(self.ids(self.admin, sender_type='youth_org_leader', recipient='org_leader', status='received'), [b])
        s = self.as_(self.admin).get(URL + 'summary/').data
        self.assertEqual((s['total'], s['by_status'], s['reported'], s['reports_waiting']), (3, {'received': 3}, 1, 1))

    def test_more_than_one_page(self):
        for i in range(23):
            SKFeedback.objects.create(barangay=self.here, submitted_by=self.youth, subject=f's{i}', message='m')
        r = self.as_(self.admin).get(URL)
        self.assertEqual((r.data['count'], len(r.data['results'])), (23, 20))


class ReportTests(Base):
    def test_a_report_links_everything_and_changes_nothing_by_itself(self):
        pk = self.send(self.youth)
        self.assertEqual(self.report(self.sk, pk).status_code, 201)
        self.assertEqual(self.report(self.sk, pk).status_code, 409)           # still open
        self.assertEqual(self.report(self.sk2, pk, reason='repeated').status_code, 201)
        row = FeedbackReport.objects.get(reporter=self.sk)
        self.assertEqual((row.feedback_id, row.feedback.sender_ref, row.status, row.reporter_email), (pk, self.youth.pk, 'pending', 'mark@example.com'))
        self.assertFalse(AccountSanction.objects.exists())
        self.assertTrue(Notification.objects.filter(user=self.admin, title='Feedback reported').exists())
        self.assertFalse(Notification.objects.filter(user=self.youth).exists())
        got = self.one(self.admin, pk)
        self.assertEqual({r['reporter_name'] for r in got['reports']}, {'Mark Jayson Ramilo', 'Ana Reyes'})
        self.assertEqual({r['reported_user_name'] for r in got['reports']}, {'Maria Santos'})

    def test_who_cannot_report_and_a_forged_reporter(self):
        pk = self.send(self.sk)
        self.assertEqual(self.report(self.sk, pk).status_code, 400)           # own
        self.assertEqual(self.report(self.youth, pk).status_code, 404)        # cannot read it
        self.assertEqual(self.report(self.far_sk, pk).status_code, 404)
        self.assertEqual(self.report(self.sk2, pk, description='x').status_code, 400)
        self.assertEqual(self.report(self.sk2, pk, reason='boring').status_code, 400)
        self.assertEqual(self.report(self.sk2, pk, reporter=self.youth.pk, reporter_name='Maria', status='action_taken').status_code, 201)
        row = FeedbackReport.objects.get()
        self.assertEqual((row.reporter, row.reporter_name, row.status), (self.sk2, 'Ana Reyes', 'pending'))
        Notification.objects.all().delete()
        self.assertEqual(self.report(self.admin, pk).status_code, 201)
        self.assertFalse(Notification.objects.filter(user=self.admin).exists())   # not told of their own report
        self.assertTrue(Notification.objects.filter(user=self.boss).exists())

    def test_moving_a_report_through_review(self):
        pk = self.send(self.youth)
        self.report(self.sk, pk)
        url = f'{REPORTS}{FeedbackReport.objects.get().pk}/'
        self.assertEqual(self.as_(self.sk).patch(url, {'status': 'dismissed'}, format='json').status_code, 403)
        for state in ('investigating', 'dismissed'):
            r = self.as_(self.admin).patch(url, {'status': state, 'admin_note': 'Looked at it.'}, format='json')
            self.assertEqual((r.status_code, r.data['status'], r.data['handled_by_name']), (200, state, 'Ada Admin'))
        self.assertFalse(Notification.objects.filter(user=self.youth).exists())
        self.assertEqual(self.report(self.sk, pk).status_code, 409)           # the very same report again
        self.assertEqual(self.report(self.sk, pk, description='It happened again today.').status_code, 201)
        self.assertEqual(len(self.ids(self.admin, report='dismissed')), 1)
        newest = f'{REPORTS}{FeedbackReport.objects.order_by("-pk").first().pk}/'
        for _ in range(2):
            self.as_(self.admin).patch(newest, {'status': 'action_taken'}, format='json')
        told = Notification.objects.filter(user=self.youth, title='LYDO took action on your feedback')
        self.assertEqual(told.count(), 1)
        self.assertNotIn('Ramilo', told.get().message)
        self.assertTrue(AuditLog.objects.filter(action='feedback_report_updated').count() >= 3)


class ModerationTests(Base):
    def act(self, actor, target, **data):
        return self.as_(actor).post(f'{MODERATION}{target.pk}/', {'reason': 'Repeated abusive messages.', **data}, format='json')

    def test_a_restriction_blocks_only_what_was_chosen(self):
        r = self.act(self.admin, self.youth, action='restrict', features=['feedback'], duration_days=7)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data['previous_status'], r.data['new_status']), ('Active', 'Restricted: sending feedback'))
        self.assertEqual(self.send(self.youth, expect=403)['code'], 'account_restricted')
        self.assertFalse(self.as_(self.youth).get(URL + 'me/').data['can_send'])
        post = self.as_(self.youth).post('/api/community/posts/', {'content': 'Hello'}, format='multipart')
        self.assertEqual(post.status_code, 201, post.data)
        self.act(self.admin, self.youth, action='restrict', features=['post', 'comment'])
        self.assertEqual(self.as_(self.youth).post('/api/community/posts/', {'content': 'Again'}, format='multipart').status_code, 403)
        base = f"/api/community/posts/{post.data['id']}/"
        self.assertEqual(self.as_(self.youth).post(base + 'comments/', {'content': 'x'}, format='json').status_code, 403)
        self.assertEqual(self.as_(self.youth).post(base + 'share/', {}, format='json').status_code, 403)
        self.assertEqual(self.as_(self.youth).patch(base, {'content': 'edit'}, format='json').status_code, 403)
        self.assertEqual(self.as_(self.youth).get(base + 'comments/').status_code, 200)
        self.send(self.youth)     # the newer restriction replaced the older one: feedback is free again
        note = Notification.objects.filter(user=self.youth, title='Your account was restricted').first()
        self.assertIn('Repeated abusive messages.', note.message)

    def test_a_restriction_ends_by_itself(self):
        self.act(self.admin, self.youth, action='restrict', features=['feedback'], duration_days=1)
        AccountSanction.objects.update(ends_at=timezone.now() - timedelta(minutes=1))
        self.send(self.youth)

    def test_suspension_review_and_restore(self):
        self.assertEqual(self.act(self.admin, self.youth, action='suspend', duration_days=3, feedback=77).status_code, 201)
        self.client.force_authenticate(None)
        signed = self.client.post('/api/auth/login/', {'email': 'maria@example.com', 'password': PW}, format='json')
        self.assertEqual(signed.status_code, 200)
        self.assertTrue(signed.data['user']['account_notice']['suspended'])
        self.client.credentials(HTTP_AUTHORIZATION='Bearer ' + signed.data['access'])
        blocked = self.client.get('/api/notifications/')
        self.assertEqual((blocked.status_code, blocked.data['code']), (403, 'account_suspended'))
        self.assertEqual(self.client.post(URL, {}, format='json').status_code, 403)
        self.assertEqual(self.client.get('/api/auth/me/').status_code, 200)
        mine = self.client.get('/api/auth/me/account-status/').data
        ref = mine['active'][0]['id']
        self.assertNotIn('by', mine['active'][0])
        ask = {'sanction': ref, 'message': 'Please look again, this was a mistake.'}
        self.assertEqual(self.client.post('/api/auth/me/account-status/', ask, format='json').status_code, 201)
        self.assertEqual(self.client.post('/api/auth/me/account-status/', ask, format='json').status_code, 400)
        self.client.credentials()
        self.assertTrue(Notification.objects.filter(user=self.admin, title='Account review requested').exists())
        over = self.as_(self.admin).get(MODERATION).data
        self.assertEqual((over['reviews_waiting'], over['in_force'][0]['account']['email']), (1, 'maria@example.com'))
        self.assertEqual(self.as_(self.admin).post(f'{MODERATION}reviews/{ref}/', {'answer': 'We looked again.'}, format='json').status_code, 200)
        r = self.act(self.admin, self.youth, action='restore')
        self.assertEqual((r.status_code, r.data['new_status']), (201, 'Active'))
        self.client.force_authenticate(None)
        self.client.credentials(HTTP_AUTHORIZATION='Bearer ' + signed.data['access'])
        self.assertEqual(self.client.get('/api/notifications/').status_code, 200)
        self.client.credentials()
        history = self.as_(self.admin).get(f'{MODERATION}{self.youth.pk}/').data['history']
        self.assertEqual([h['action'] for h in history], ['restore', 'suspend'])
        self.assertEqual((history[1]['by'], history[1]['duration_days'], history[1]['lifted_by'], history[1]['feedback_ref']), ('Ada Admin', 3, 'Ada Admin', 77))
        self.assertEqual(AuditLog.objects.filter(action__in=['account_suspend', 'account_restore']).count(), 2)
        titles = set(Notification.objects.filter(user=self.youth).values_list('title', flat=True))
        self.assertTrue({'Your account was suspended', 'Your account was restored', 'LYDO answered your review request'} <= titles)

    def test_who_may_moderate(self):
        for actor in (self.youth, self.sk, self.leader):
            self.assertEqual(self.act(actor, self.far_sk, action='suspend').status_code, 403)
            self.assertEqual(self.as_(actor).get(f'{MODERATION}{self.far_sk.pk}/').status_code, 403)
        self.assertEqual(self.act(self.admin, self.admin, action='suspend').status_code, 403)
        self.assertEqual(self.act(self.admin, self.boss, action='suspend').status_code, 403)
        self.assertEqual(self.act(self.boss, self.admin, action='suspend').status_code, 201)
        self.assertEqual(self.as_(self.youth).get(MODERATION).status_code, 403)

    def test_the_history_can_be_deleted_for_good_but_never_what_is_in_force(self):
        self.act(self.admin, self.youth, action='restrict', features=['feedback'], duration_days=7)
        self.act(self.admin, self.youth, action='restore')
        self.act(self.admin, self.youth, action='suspend', duration_days=3)    # still in force
        url = f'{MODERATION}{self.youth.pk}/'
        history = self.as_(self.admin).get(url).data['history']
        self.assertEqual(len(history), 3)
        old = next(h['id'] for h in history if h['action'] == 'restrict')
        # one line, chosen
        r = self.as_(self.admin).delete(url, {'ids': [old]}, format='json')
        self.assertEqual((r.status_code, r.data), (200, {'deleted': 1, 'kept_in_force': 0}))
        self.assertEqual(sorted(h['action'] for h in self.as_(self.admin).get(url).data['history']), ['restore', 'suspend'])
        # everything else: the suspension in force stays
        r = self.as_(self.admin).delete(url, {}, format='json')
        self.assertEqual((r.status_code, r.data), (200, {'deleted': 1, 'kept_in_force': 1}))
        self.assertEqual([h['action'] for h in self.as_(self.admin).get(url).data['history']], ['suspend'])
        self.assertEqual(AuditLog.objects.filter(action='account_history_deleted').count(), 2)
        self.assertEqual(self.as_(self.admin).delete(url, {'ids': ['x']}, format='json').status_code, 400)

    def test_who_may_delete_the_history(self):
        self.act(self.admin, self.youth, action='suspend')
        url = f'{MODERATION}{self.youth.pk}/'
        for actor in (self.youth, self.sk, self.leader):
            self.assertEqual(self.as_(actor).delete(url, {}, format='json').status_code, 403)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.delete(url, {}, format='json').status_code, 401)
        self.assertEqual(self.as_(self.admin).delete(f'{MODERATION}{self.admin.pk}/', {}, format='json').status_code, 403)   # not on one's own account
        self.assertEqual(self.as_(self.admin).delete(f'{MODERATION}{self.boss.pk}/', {}, format='json').status_code, 403)    # a staff account is for a Super Admin
        self.assertEqual(AccountSanction.objects.count(), 1)

    def test_deleting_a_feedback_deletes_the_history_that_came_from_it_but_not_what_is_in_force(self):
        pk = self.send(self.youth)
        other = self.send(self.youth, subject='Another one')
        self.act(self.admin, self.youth, action='restrict', features=['feedback'], feedback=pk)
        self.act(self.admin, self.youth, action='restore', feedback=pk)
        self.act(self.admin, self.youth, action='restrict', features=['post'], feedback=other)      # decided from another feedback, still in force
        self.act(self.admin, self.youth, action='suspend', feedback=pk)                              # from this one, still in force
        self.assertEqual(AccountSanction.objects.filter(user=self.youth).count(), 4)
        self.assertEqual(self.as_(self.admin).delete(f'{URL}{pk}/purge/').status_code, 204)
        left = sorted(AccountSanction.objects.filter(user=self.youth).values_list('action', 'feedback_ref'))
        self.assertEqual(left, [('restrict', other), ('suspend', pk)])

    def test_a_reason_is_required(self):
        for body in ({'action': 'suspend', 'reason': ''}, {'action': 'restrict', 'features': []}, {'action': 'restrict', 'features': ['login']},
                     {'action': 'suspend', 'duration_days': 999}, {'action': 'delete'}, {'action': 'restore'}):
            self.assertEqual(self.act(self.admin, self.youth, **body).status_code, 400, body)
        self.assertFalse(AccountSanction.objects.exists())


class OldFeedbackTests(Base):
    def test_the_migration_fills_older_records(self):
        from importlib import import_module

        from django.apps import apps
        old = SKFeedback.objects.create(barangay=self.here, submitted_by=self.sk, subject='old', message='m', is_anonymous=True)
        import_module('apps.sk_requirements.migrations.0018_feedback_sender_backfill').fill(apps, None)
        old.refresh_from_db()
        self.assertEqual((old.sender_name, old.sender_email, old.sender_position, old.recipient), ('Mark Jayson Ramilo', 'mark@example.com', 'SK Kagawad', 'sk'))
        self.assertTrue(old.sender_details['copied_later'])
        self.assertEqual(self.one(self.sk2, old.pk)['submitter_name'], 'Name hidden')
