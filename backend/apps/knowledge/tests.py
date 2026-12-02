"""Acceptance tests of the central retrieval service, through the real API on a real (test) database."""
import datetime as dt
from unittest import mock

from django.core.cache import cache
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import Profile, User
from apps.chatbot.models import RecordVersion
from apps.verification.models import IDVerification
from apps.sk_requirements.models import SKBarangay, SKMember, SKOfficialTerm

from .models import RetrievalLog
from .sources import SOURCES

PASSWORD = 'Tmp-Audit-5521!'


def at(year, month=6, day=15):
    moment = timezone.make_aware(dt.datetime(year, month, day, 9, 0))
    return mock.patch('django.utils.timezone.now', return_value=moment)


class Base(APITestCase):
    def setUp(self):
        cache.clear()
        self.admin = self.user('tmp.admin@example.com', role='lgu_admin')
        self.youth = self.user('tmp.youth@example.com')
        self.sk = self.user('tmp.sk@example.com', youth_type='sk')
        self.leader = self.user('tmp.leader@example.com', youth_type='youth_org_leader', first_name='Lia', last_name='Ramos')
        Profile.objects.update_or_create(user=self.sk, defaults={'barangay': 'Ilayang Talim'})
        self.sk = User.objects.get(pk=self.sk.pk)   # as a request would load it
        with at(2026, 3, 1):
            self.talim = SKBarangay.objects.create(barangay_name='Ilayang Talim', sk_chairperson='Alma Reyes', address='Purok 1')
            self.cotta = SKBarangay.objects.create(barangay_name='Cotta', sk_chairperson='Ben Cruz')
            self.jobert = SKMember.objects.create(barangay=self.talim, position='kagawad', name='Jobert Lim', order=1)

    def user(self, email, role='youth', **extra):
        return User.objects.create_user(email=email, password=PASSWORD, role=role, **extra)

    def get(self, url, user=None, expect=200):
        cache.clear()
        self.client.force_authenticate(user)
        r = self.client.get(url)
        self.client.force_authenticate(None)
        self.assertEqual(r.status_code, expect, (url, getattr(r, 'data', None)))
        return r.data

    def admin_call(self, method, url, data=None):
        self.client.force_authenticate(self.admin)
        r = getattr(self.client, method)(url, data or {}, format='json')
        self.client.force_authenticate(None)
        self.assertLess(r.status_code, 300, getattr(r, 'data', r.status_code))
        return r

    def titles(self, query, user=None):
        return [r['title'] for r in self.get(f'/api/knowledge/search/?{query}', user)['results']]

    def event(self, title='Leadership Summit', venue='City Hall', start=None):
        start = start or timezone.now() + dt.timedelta(days=10)
        return self.admin_call('post', '/api/events/', {'title': title, 'description': 'x', 'event_type': 'training', 'location': venue,
                                                         'start_datetime': start.isoformat(), 'end_datetime': (start + dt.timedelta(hours=3)).isoformat(),
                                                         'is_published': True, 'is_active': True}).data['id']


class AcceptanceTests(Base):
    def test_1_records_from_several_modules_in_one_shape(self):
        from apps.jobs.models import JobOpportunity

        self.event('Talim Cleanup Day')
        JobOpportunity.objects.create(title='Talim Encoder', company_or_org='City', location='Lucena', job_type='full_time', description='x')
        found = self.get('/api/knowledge/search/?q=talim')
        sources = {r['source'] for r in found['results']}
        self.assertTrue({'events', 'jobs', 'barangays', 'sk_officials'} <= sources, sources)
        for record in found['results']:
            for key in ('id', 'source', 'source_label', 'title', 'reference', 'publication_status', 'verification_status', 'access', 'effective_from', 'date_basis', 'url'):
                self.assertIn(key, record)
        one = next(r for r in found['results'] if r['source'] == 'jobs')
        self.assertEqual(self.get(f'/api/knowledge/records/jobs/{one["id"]}/')['reference'], one['reference'])

    def test_2_3_and_9_new_changed_and_removed_records_show_on_the_next_request(self):
        self.assertEqual(self.titles('source=events'), [])
        pk = self.event()
        self.assertEqual(self.titles('source=events'), ['Leadership Summit'])
        self.admin_call('patch', f'/api/events/{pk}/', {'location': 'Convention Center'})
        self.assertEqual(self.get(f'/api/knowledge/records/events/{pk}/')['content']['venue'], 'Convention Center')
        self.assertEqual(self.titles('q=City Hall&source=events'), [])
        history = self.get(f'/api/knowledge/records/events/{pk}/history/', self.admin)
        self.assertEqual([h['data']['location'] for h in history], ['City Hall', 'Convention Center'])
        self.admin_call('patch', f'/api/events/{pk}/', {'is_published': False})
        self.get(f'/api/knowledge/records/events/{pk}/', expect=404)

    def test_4_and_5_positions_and_years(self):
        with at(2027, 1, 10):
            self.admin_call('patch', f'/api/sk-requirements/members/{self.jobert.pk}/', {'position': 'secretary'})
            self.talim.sk_chairperson = 'Elmo Garcia'
            self.talim.save()
            now = self.get('/api/knowledge/search/?source=sk_officials&barangay=Ilayang Talim&position=chairperson')['results']
            self.assertEqual([r['title'] for r in now], ['Elmo Garcia'])
            then = self.get('/api/knowledge/search/?source=sk_officials&barangay=Ilayang Talim&position=chairperson&year=2026')['results']
            self.assertEqual([(r['title'], r['status'], r['effective_to'], r['date_basis']) for r in then], [('Alma Reyes', 'previous', '2027-01-10', 'recorded')])
            old = self.titles('source=sk_officials&history=1&position=kagawad')
            self.assertEqual(old, ['Jobert Lim'])
            self.assertEqual(self.titles('source=sk_officials&year=2020'), [])
        self.event('Old Fair', start=timezone.make_aware(dt.datetime(2025, 5, 1, 9)))
        self.event('New Fair', start=timezone.make_aware(dt.datetime(2027, 5, 1, 9)))
        self.assertEqual(self.titles('source=events&year=2025'), ['Old Fair'])
        self.assertEqual(self.titles('source=events&date_from=2027-01-01&date_to=2027-12-31'), ['New Fair'])

    def test_organizations_with_officers_can_be_read(self):
        from apps.youth_orgs.models import OrgOfficer, YouthOrganization

        org = YouthOrganization.objects.create(name='Talim Circle', status='approved', is_active=True, barangay='Cotta')
        OrgOfficer.objects.create(organization=org, position='president', name='Pia Cruz', user=self.leader)
        OrgOfficer.objects.create(organization=org, position='treasurer', name='Tess Uy')
        IDVerification.objects.create(user=self.leader, status='approved', id_type='national_id')
        found = self.get('/api/knowledge/search/?source=organizations')['results']
        self.assertEqual(found[0]['content']['public_officers'], [{'position': 'President', 'name': 'Pia Cruz'}])
        leaders = self.get('/api/knowledge/search/?source=org_leaders', self.admin)['results']
        self.assertEqual(leaders[0]['content']['positions'], ['President, Talim Circle'])
        self.client.force_authenticate(None)
        cache.clear()
        reply = self.client.post('/api/chatbot/', {'message': 'Tell me about the youth organization Talim Circle'}, format='json')
        self.assertEqual(reply.status_code, 200, getattr(reply, 'data', None))
        self.assertIn('President: Pia Cruz', str(reply.data))
        self.assertNotIn('Tess Uy', str(reply.data))

    def test_a_start_date_is_never_assumed(self):
        term = SKOfficialTerm.objects.get(name='Alma Reyes')
        self.assertIsNone(term.start_date)
        record = self.get(f'/api/knowledge/records/sk_officials/term-{term.pk}/')
        self.assertEqual(record['date_basis'], 'recorded')
        self.assertFalse(record['content']['start_date_known'])

    def test_6_unpublished_pending_and_expired_are_not_passed_off(self):
        from apps.events.models import FeaturedPost
        from apps.resources.models import Scholarship
        from apps.youth_orgs.models import YouthOrganization

        FeaturedPost.objects.create(title='Draft News', content='x', is_published=False)
        YouthOrganization.objects.create(name='Pending Club', status='pending', is_active=True)
        base = dict(provider='LYDO', provider_type='local_government', coverage='x', amount='x', slots='1', is_published=True)
        Scholarship.objects.create(title='Old Grant', deadline='2020-01-01', **base)
        Scholarship.objects.create(title='Sample Grant', is_sample=True, **base)
        self.assertEqual(self.titles('source=news,organizations'), [])
        self.assertEqual(self.titles('source=scholarships&status=open'), ['Sample Grant'])
        self.assertEqual(self.titles('source=scholarships&status=expired'), ['Old Grant'])
        sample = self.get('/api/knowledge/search/?source=scholarships&status=open')['results'][0]
        self.assertEqual(sample['verification_status'], 'unverified_sample')

    def test_7_each_account_type_gets_only_its_own(self):
        from apps.compliance.models import SKComplianceRecord
        from apps.recognition.models import Announcement

        for barangay in (self.talim, self.cotta):
            SKComplianceRecord.objects.create(barangay=barangay, category='monthly_pr', year=2026, month=1, status='returned', title='x',
                                              submitted_at=timezone.now(), review_remarks='SECRET REMARK')
        IDVerification.objects.create(user=self.leader, status='approved', id_type='national_id')
        Announcement.objects.create(title='For SK only', content='x', is_published=True, target_roles=['lgu_admin'])
        Announcement.objects.create(title='For members', content='x', is_published=True)
        count = lambda user: self.get('/api/knowledge/search/?source=compliance', user)['total']
        self.assertEqual([count(None), count(self.youth), count(self.leader), count(self.sk), count(self.admin)], [0, 0, 0, 1, 2])
        self.assertNotIn('SECRET', str(self.get('/api/knowledge/search/?source=compliance', self.admin)))
        self.get('/api/knowledge/search/?source=announcements', expect=401)
        self.assertEqual(self.titles('source=announcements', self.youth), ['For members'])
        for user, code in ((None, 401), (self.youth, 403), (self.sk, 403), (self.leader, 403)):
            self.get('/api/knowledge/search/?source=org_leaders', user, expect=code)
            self.get('/api/knowledge/status/', user, expect=code)
            self.get(f'/api/knowledge/records/events/1/history/', user, expect=code)
        leaders = self.get('/api/knowledge/search/?source=org_leaders', self.admin)['results']
        self.assertEqual([r['title'] for r in leaders], ['Lia Ramos'])
        everything = str(self.get('/api/knowledge/search/?q=lia'))
        self.assertNotIn('Lia Ramos', everything)
        self.assertNotIn('@example.com', str(leaders))
        self.assertNotIn('org_leaders', [s['key'] for s in self.get('/api/knowledge/sources/', self.youth)])

    def test_8_missing_records_and_bad_requests(self):
        self.assertEqual(self.get('/api/knowledge/search/?q=zzzz-nothing')['total'], 0)
        self.get('/api/knowledge/records/events/999999/', expect=404)
        self.get('/api/knowledge/records/events/abc/', expect=404)
        self.get('/api/knowledge/records/nothing/1/', expect=404)
        for query in ('', 'source=nothing', 'q=a&year=abc', 'q=a&date_from=tomorrow', 'q=a&limit=999', 'q=a&position=mayor', f'q={"a" * 200}'):
            self.get(f'/api/knowledge/search/?{query}', expect=400)

    def test_10_the_assistant_answers_with_the_same_records(self):
        pk = self.event('Leadership Summit', 'City Hall')

        def ask(message, key):
            cache.clear()
            with mock.patch.dict('os.environ', {'GROQ_API_KEY': ''}):
                return self.client.post('/api/chatbot/', {'message': message, 'session_key': key}, format='json').data['reply']

        self.assertIn(self.get(f'/api/knowledge/records/events/{pk}/')['content']['venue'], ask('Ano ang mga upcoming events?', 'a'))
        officials = self.get('/api/knowledge/search/?source=sk_officials&barangay=Ilayang Talim')['results']
        reply = ask('Sino ang mga SK officials ng Ilayang Talim?', 'b')
        for record in officials:
            self.assertIn(record['title'], reply)
        self.assertIn('Purok 1', ask('Saan ang barangay hall ng SK sa Ilayang Talim?', 'c'))
        self.talim.sk_chairperson = 'Elmo Garcia'
        self.talim.save()
        self.assertIn('Alma Reyes', ask('Kailan natapos ang termino ng dating SK chairperson ng Ilayang Talim?', 'd'))

    def test_10_records_without_a_ready_answer_are_handed_to_the_model(self):
        from apps.resources.models import Resource

        Resource.objects.create(title='Volunteerism Handbook', description='How to volunteer', resource_type='document', category='leadership', is_published=True)
        Resource.objects.create(title='Volunteerism Draft', resource_type='document', category='leadership', is_published=False)
        cache.clear()
        with mock.patch.dict('os.environ', {'GROQ_API_KEY': 'test-key'}), mock.patch('apps.chatbot.views.OpenAI') as client:
            client.return_value.chat.completions.create.return_value.choices = [mock.Mock(message=mock.Mock(content='ok'))]
            self.client.post('/api/chatbot/', {'message': 'tell me about volunteerism', 'session_key': 'v'}, format='json')
        system = client.return_value.chat.completions.create.call_args.kwargs['messages'][0]['content']
        self.assertIn('RECORDS FOR THIS QUESTION', system)
        self.assertIn('[Resources Library] Volunteerism Handbook', system)
        self.assertNotIn('Volunteerism Draft', system)


class MonitoringTests(Base):
    def test_every_module_reads_for_every_kind_of_account(self):
        for user in (None, self.youth, self.sk, self.leader, self.admin):
            for source in SOURCES.values():
                if source.allowed(user):
                    list(source.records(user, ['a']))
                    list(source.records(user))

    def test_status_shows_modules_use_and_failures_without_any_question(self):
        self.get('/api/knowledge/search/?source=events')
        with mock.patch.object(type(SOURCES['jobs']), 'queryset', side_effect=RuntimeError('boom')):
            found = self.get('/api/knowledge/search/?source=jobs,events')
            self.assertEqual(found['failed'], ['jobs'])
            status = self.get('/api/knowledge/status/', self.admin)
            self.assertFalse(next(m for m in status['modules'] if m['key'] == 'jobs')['ok'])
        self.assertEqual(status['failures'][0]['error'], 'RuntimeError')
        self.assertEqual(len(status['modules']), len(SOURCES))
        self.assertGreaterEqual(status['last_7_days']['not_found'], 1)
        fields = {f.name for f in RetrievalLog._meta.fields}
        self.assertFalse(fields & {'query', 'question', 'user'})

    def test_changes_made_around_the_models_are_found_and_recorded(self):
        SKBarangay.objects.filter(pk=self.cotta.pk).update(sk_chairperson='Quiet Change')   # skips every signal
        self.assertEqual(self.titles('source=sk_officials&barangay=Cotta'), ['Quiet Change'])   # reading is live anyway
        sync = self.get('/api/knowledge/status/', self.admin)['sync']
        self.assertEqual(sync['sk_seats_behind'], 1)
        self.assertEqual(sync['versions_behind'], {'sk_requirements.SKBarangay': 1})
        self.admin_call('post', '/api/knowledge/status/')
        sync = self.get('/api/knowledge/status/', self.admin)['sync']
        self.assertEqual((sync['sk_seats_behind'], sync['versions_behind']), (0, {}))
        self.assertTrue(SKOfficialTerm.objects.filter(name='Ben Cruz', closed=True).exists())
        call_command('reconcile_knowledge', '--check', verbosity=0)
        self.assertTrue(RecordVersion.objects.filter(model_label='sk_requirements.SKBarangay', data__sk_chairperson='Quiet Change').exists())
