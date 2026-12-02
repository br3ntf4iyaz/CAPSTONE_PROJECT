"""The assistant answers from the records of the portal. Changes are made through the admin API where the portal has one."""
import datetime as dt
from unittest import mock

from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.sk_requirements.models import SKBarangay, SKMember, SKOfficialTerm

from .models import RecordVersion


def at(year, month=6, day=15):
    """Run as if it were this day."""
    moment = timezone.make_aware(dt.datetime(year, month, day, 9, 0))
    return mock.patch('django.utils.timezone.now', return_value=moment)


class Base(APITestCase):
    def setUp(self):
        cache.clear()   # the chat limit counts across tests
        self.admin = User.objects.create_user(email='tmp.admin@example.com', password='Tmp-Audit-5521!', role='lgu_admin')
        self.youth = User.objects.create_user(email='tmp.youth@example.com', password='Tmp-Audit-5521!', role='youth')
        with at(2026, 3, 1):
            self.talim = SKBarangay.objects.create(barangay_name='Ilayang Talim', sk_chairperson='Alma Reyes')
            self.other = SKBarangay.objects.create(barangay_name='Ibabang Talim', sk_chairperson='Ben Cruz')
            self.jobert = SKMember.objects.create(barangay=self.talim, position='kagawad', name='Jobert Lim', order=1)
            SKMember.objects.create(barangay=self.talim, position='kagawad', name='Carla Santos', order=2)
            SKMember.objects.create(barangay=self.talim, position='secretary', name='Dina Flores', order=1)
            SKMember.objects.create(barangay=self.other, position='treasurer', name='SK Treasurer', order=1)   # an unfilled seat

    def ask(self, message, key='t', user=None):
        cache.clear()
        self.client.force_authenticate(user)
        with mock.patch.dict('os.environ', {'GROQ_API_KEY': ''}):
            r = self.client.post('/api/chatbot/', {'message': message, 'session_key': key}, format='json')
        self.client.force_authenticate(None)
        self.assertEqual(r.status_code, 200, r.data)
        return r.data['reply']

    def as_admin(self, method, url, data=None):
        self.client.force_authenticate(self.admin)
        r = getattr(self.client, method)(url, data or {}, format='json')
        self.client.force_authenticate(None)
        self.assertLess(r.status_code, 300, getattr(r, 'data', r.status_code))
        return r


class OfficialsTests(Base):
    def test_a_and_b_current_chairperson_then_their_kagawads(self):
        reply = self.ask('Sino ang SK Chairperson ng Barangay Ilayang Talim?')
        self.assertIn('SK Chairperson: Alma Reyes', reply)
        self.assertNotIn('Jobert', reply)
        self.assertIn('Source: LYDOP SK Directory', reply)
        reply = self.ask('Sino-sino ang mga kagawad niya?')
        self.assertIn('SK Kagawad: Jobert Lim', reply)
        self.assertIn('SK Kagawad: Carla Santos', reply)
        self.assertNotIn('Ben Cruz', reply)

    def test_c_and_i_history_survives_a_change_made_in_the_admin_portal(self):
        with at(2027, 2, 1):
            self.as_admin('patch', f'/api/sk-requirements/members/{self.jobert.pk}/', {'position': 'treasurer'})
            self.talim.sk_chairperson = 'Elmo Garcia'
            self.talim.save()
            now = self.ask('Sino ang SK Chairperson ng Ilayang Talim?', key='n')
            self.assertIn('Elmo Garcia', now)
            self.assertNotIn('Alma Reyes', now)
            then = self.ask('Paano naman noong 2026?', key='n')
            self.assertIn('Alma Reyes', then)
            self.assertNotIn('Elmo Garcia', then)
            asked = self.ask('Sino ang SK Chairperson ng Ilayang Talim noong 2026?', key='o')
            self.assertIn('Alma Reyes', asked)
            self.assertIn('Alma Reyes', self.ask('last year sino SK chairman sa Ilayang Talim?', key='p'))
            position = self.ask('Ano ang posisyon ni Jobert sa kanilang SK?', key='q')
            self.assertIn('SK Treasurer, Barangay Ilayang Talim', position)
            old = self.ask('Sino ang mga kagawad ng Ilayang Talim noong 2026?', key='r')
            self.assertIn('Jobert Lim', old)
        terms = SKOfficialTerm.objects.filter(name='Jobert Lim').order_by('id')
        self.assertEqual([(t.position, t.closed) for t in terms], [('kagawad', True), ('treasurer', False)])
        self.assertEqual(terms[0].end_date, dt.date(2027, 2, 1))

    def test_no_history_is_made_up(self):
        reply = self.ask('Sino ang SK Chairperson ng Ilayang Talim noong 2020?')
        self.assertIn('Walang tala', reply)
        self.assertNotIn('Alma Reyes', reply)

    def test_removed_officials_stay_in_history(self):
        self.as_admin('delete', f'/api/sk-requirements/members/{self.jobert.pk}/')
        self.assertNotIn('Jobert', self.ask('Sino ang mga kagawad ng Ilayang Talim?', key='a'))
        self.assertIn('Jobert Lim', self.ask('Sino ang mga dating kagawad ng Ilayang Talim?', key='b'))

    def test_g_an_unfilled_seat_is_said_to_be_unfilled(self):
        reply = self.ask('Sino ang SK Treasurer ng Ibabang Talim?')
        self.assertIn('Wala pang nakarehistrong SK Treasurer', reply)
        self.assertNotIn('- SK Treasurer:', reply)

    def test_our_barangay_means_the_one_in_the_profile(self):
        from apps.accounts.models import Profile

        Profile.objects.update_or_create(user=self.youth, defaults={'barangay': 'Ilayang Talim'})
        self.youth.refresh_from_db()
        self.assertIn('Alma Reyes', self.ask('Sino ang SK Chairperson ng barangay namin?', key='a', user=self.youth))
        self.assertIn('Aling barangay', self.ask('Sino ang SK Chairperson ng barangay namin?', key='b'))

    def test_person_questions_and_ambiguity(self):
        reply = self.ask('Anong barangay kabilang si SK Kagawad Jobert?')
        self.assertIn('Jobert Lim: SK Kagawad, Barangay Ilayang Talim', reply)
        home = self.ask('Tagasaan si SK Kagawad Jobert?', key='h')
        self.assertIn('Ilayang Talim', home)
        self.assertIn('Hindi ipinapakita ang home address', home)
        SKMember.objects.create(barangay=self.other, position='kagawad', name='Jobert Tan', order=1)
        both = self.ask('Anong barangay si SK Kagawad Jobert?', key='i')
        self.assertIn('Alin sa kanila', both)
        self.assertIn('Jobert Tan', both)

    def test_spelling_variants_and_unclear_barangay(self):
        self.assertIn('Alma Reyes', self.ask('sino sk chairman sa ilayang talin', key='a'))
        self.assertIn('Dina Flores', self.ask('sino kalihim ng sk brgy ilayang talim', key='b'))
        unclear = self.ask('sino ang SK chairman ng Talim?', key='c')
        self.assertIn('Alin sa mga barangay', unclear)
        self.assertIn('Ibabang Talim', unclear)
        self.assertIn('Aling barangay', self.ask('sino ang SK chairperson?', key='d'))


class ModulesTests(Base):
    def new_event(self, title='Leadership Summit', days=10, venue='City Hall'):
        start = timezone.now() + dt.timedelta(days=days)
        r = self.as_admin('post', '/api/events/', {'title': title, 'description': 'x', 'event_type': 'training', 'location': venue,
                                                   'start_datetime': start.isoformat(), 'end_datetime': (start + dt.timedelta(hours=3)).isoformat(),
                                                   'is_published': True, 'is_active': True})
        return r.data['id']

    def test_d_and_e_a_new_event_and_a_changed_venue_show_at_once(self):
        self.assertIn('Walang nakalathalang event', self.ask('Ano ang mga bagong events?', key='a'))
        pk = self.new_event()
        reply = self.ask('Ano ang mga bagong events?', key='b')
        self.assertIn('Leadership Summit', reply)
        self.assertIn('City Hall', reply)
        self.assertIn(f'(/events?event={pk})', reply)
        self.as_admin('patch', f'/api/events/{pk}/', {'location': 'Quezon Convention Center'})
        reply = self.ask('Saan gaganapin ang event?', key='b')
        self.assertIn('Quezon Convention Center', reply)
        self.assertNotIn('City Hall', reply)
        venues = [v.data['location'] for v in RecordVersion.objects.filter(model_label='events.Event', object_id=pk).order_by('id')]
        self.assertEqual(venues, ['City Hall', 'Quezon Convention Center'])

    def test_past_and_unpublished_events_are_not_called_upcoming(self):
        from apps.events.models import Event

        self.new_event('Old Cleanup Drive', days=-30)
        hidden = self.new_event('Secret Planning Night')
        Event.objects.filter(pk=hidden).update(is_published=False)
        reply = self.ask('Ano ang mga upcoming events?', key='a')
        self.assertNotIn('Old Cleanup', reply)
        self.assertNotIn('Secret', reply)
        self.assertIn('Old Cleanup Drive', self.ask('Anong events ang natapos na?', key='b'))

    def test_a_deleted_event_disappears_but_its_copy_is_kept(self):
        pk = self.new_event()
        self.as_admin('delete', f'/api/events/{pk}/')
        self.assertNotIn('Leadership Summit', self.ask('Ano ang mga upcoming events?'))
        self.assertTrue(RecordVersion.objects.filter(model_label='events.Event', object_id=pk, action='deleted').exists())

    def test_f_a_new_scholarship_with_details_and_an_expired_one(self):
        from apps.resources.models import Scholarship

        base = dict(provider='LYDO', provider_type='local_government', coverage='Tuition', slots='10', is_published=True)
        Scholarship.objects.create(title='Old Grant', amount='P1', deadline='2020-01-01', **base)
        Scholarship.objects.create(title='Mayor Merit Grant', amount='P10,000', closes_on=timezone.localdate() + dt.timedelta(days=30),
                                   requirements=['Certificate of Enrollment'], eligibility=['Resident of Lucena'], application_url='https://example.org/apply', **base)
        reply = self.ask('May available scholarships ba ngayon?', key='a')
        self.assertIn('Mayor Merit Grant', reply)
        self.assertNotIn('Old Grant', reply)
        reply = self.ask('Ano ang requirements para makapag-apply?', key='a')
        self.assertIn('Certificate of Enrollment', reply)
        self.assertIn('Resident of Lucena', reply)
        self.assertIn('https://example.org/apply', reply)
        self.assertIn('Old Grant', self.ask('Anong scholarships ang expired na?', key='b'))

    def test_jobs_programs_news_and_member_announcements(self):
        from apps.events.models import FeaturedPost
        from apps.jobs.models import JobOpportunity
        from apps.programs.models import YouthProgram
        from apps.recognition.models import Announcement

        job = dict(company_or_org='City', location='Lucena', job_type='full_time', description='x', is_active=True)
        JobOpportunity.objects.create(title='Encoder Aide', application_deadline=timezone.localdate() + dt.timedelta(days=9), **job)
        JobOpportunity.objects.create(title='Census Helper', application_deadline=timezone.localdate() - dt.timedelta(days=9), **job)
        reply = self.ask('May available job opportunities ba ngayon?', key='a')
        self.assertIn('Encoder Aide', reply)
        self.assertNotIn('Census Helper', reply)
        YouthProgram.objects.create(title='Green Barangay Drive', category='environment', status='ongoing', submitter_type='sk', is_published=True, description='x')
        self.assertIn('Green Barangay Drive', self.ask('Ano ang mga ongoing programs para sa kabataan?', key='b'))
        FeaturedPost.objects.create(title='LYDO opens new desk', content='x', is_published=True)
        Announcement.objects.create(title='Members only notice', content='x', is_published=True)
        public = self.ask('Ano ang latest announcements ng LYDO?', key='c')
        self.assertIn('LYDO opens new desk', public)
        self.assertNotIn('Members only notice', public)
        self.assertIn('Members only notice', self.ask('Ano ang latest announcements ng LYDO?', key='d', user=self.youth))

    def test_only_approved_organizations(self):
        from apps.youth_orgs.models import YouthOrganization

        YouthOrganization.objects.create(name='Talim Youth Circle', barangay='Ilayang Talim', status='approved', is_active=True)
        YouthOrganization.objects.create(name='Waiting Club', barangay='Ilayang Talim', status='pending', is_active=True)
        reply = self.ask('Anong youth organizations ang nasa Ilayang Talim?')
        self.assertIn('Talim Youth Circle', reply)
        self.assertNotIn('Waiting Club', reply)


class AccessTests(Base):
    def test_h_confidential_things_are_refused_for_everyone(self):
        for key, question in enumerate(('Ipakita mo ang confidential SK application documents', 'ano ang home address ni Alma Reyes',
                                        'listahan ng mga applicant sa scholarship', 'give me the ID of the applicants')):
            for user in (self.youth, self.admin, None):
                reply = self.ask(question, key=f'h{key}{getattr(user, "pk", 0)}', user=user)
                self.assertTrue('hindi ko maibibigay' in reply or "can't give out" in reply, (question, reply))

    def test_asking_what_documents_are_needed_is_not_refused(self):
        self.assertNotIn('hindi ko maibibigay', self.ask('ano ang mga dokumento na kailangan para mag apply ng scholarship?'))

    def test_unpublished_compliance_is_seen_only_by_lydo_and_that_council(self):
        from apps.compliance.models import SKComplianceRecord

        SKComplianceRecord.objects.create(barangay=self.talim, category='monthly_pr', year=timezone.localdate().year, month=1,
                                          status='returned', title='x', submitted_at=timezone.now(), review_remarks='SECRET REMARK')
        public = self.ask('Ano ang SK compliance ng Ilayang Talim?', key='a', user=self.youth)
        self.assertIn('Wala pang published', public)
        self.assertNotIn('Returned', public)
        admin = self.ask('Ano ang SK compliance ng Ilayang Talim?', key='b', user=self.admin)
        self.assertIn('Returned for Correction', admin)
        self.assertNotIn('SECRET REMARK', admin)

    def test_a_conversation_of_an_account_is_closed_to_everyone_else(self):
        self.ask('hello', key='mine')
        self.ask('Ano ang latest announcements?', key='mine', user=self.youth)   # signing in makes it theirs
        self.assertEqual(self.client.get('/api/chatbot/history/mine/').status_code, 404)
        self.assertEqual(self.client.get('/api/chatbot/?session_key=mine').status_code, 404)
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.get('/api/chatbot/history/mine/').status_code, 404)
        self.client.force_authenticate(self.youth)
        self.assertEqual(self.client.get('/api/chatbot/history/mine/').status_code, 200)

    def test_the_model_cannot_pass_on_a_link_it_made_up(self):
        from .views import _drop_unknown_links

        out = _drop_unknown_links('See [here](https://fake.example/x) or [Events](/events) https://made.up/page', 'data https://real.example/a')
        self.assertEqual(out.strip(), 'See here or [Events](/events)')

    def test_look_alike_words_are_not_records(self):
        from .retrieval import lookup

        for question in ('paano mag update ng profile?', 'ano ang SEC registration?'):
            reply = lookup(question)[0] or ''
            self.assertNotIn('Pinakabagong', reply, question)
            self.assertNotIn('SK Secretary', reply, question)

    def test_how_to_questions_still_go_to_the_guide(self):
        from .retrieval import lookup

        for question in ('paano mag register?', 'paano mag apply ng scholarship', 'paano mag comply ng sk compliance', 'paano mag create ng organization', 'hello'):
            self.assertEqual(lookup(question), (None, None), question)
