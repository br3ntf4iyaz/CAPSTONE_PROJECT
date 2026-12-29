from unittest import mock

from rest_framework.test import APITestCase


class AssistantStaysOnThePlatformTests(APITestCase):
    """The model is always told to answer only about LYDOP, with the real flows of the system."""

    def test_every_request_carries_the_scope_rules_and_the_system_guide(self):
        with mock.patch.dict('os.environ', {'GROQ_API_KEY': 'test-key'}), mock.patch('apps.chatbot.views.OpenAI') as client:
            client.return_value.chat.completions.create.return_value.choices = [mock.Mock(message=mock.Mock(content='ok'))]
            r = self.client.post('/api/chatbot/', {'message': 'Solve 2+2 for my homework', 'session_key': 't1'}, format='json')
        self.assertEqual(r.status_code, 200)
        sent = client.return_value.chat.completions.create.call_args.kwargs
        system = sent['messages'][0]
        self.assertEqual(system['role'], 'system')
        self.assertIn('SCOPE (strict)', system['content'])
        self.assertIn('SYSTEM GUIDE', system['content'])
        self.assertIn('Verify ID', system['content'])
        self.assertLessEqual(sent['temperature'], 0.3)


class AssistantKnowsTheSchoolFinderTests(APITestCase):
    def setUp(self):
        from apps.schools.models import School
        base = dict(address='x', province='Quezon', region='IV-A')
        School.objects.create(name='Alpha University', acronym='ALU', school_type='private', municipality='Lucena City', offers_college=True, **base)
        School.objects.create(name='Beta National High', school_type='public', municipality='Lucena City', offers_college=False, offers_senior_high=True, **base)
        School.objects.create(name='Gamma College', school_type='private', municipality='Tayabas', offers_college=True, **base)
        School.objects.create(name='Hidden College', school_type='private', municipality='Lucena City', is_active=False, **base)

    def test_a_school_question_carries_the_counts_and_names(self):
        from .context import build_context
        text = build_context('ilang college school ang available dito sa buong lucena?')
        self.assertIn('In Lucena City: 2 schools in all; 1 offers college; 1 offers Senior High School', text)
        self.assertIn('Alpha University (ALU)', text)
        self.assertNotIn('Gamma College', text)
        self.assertNotIn('Hidden College', text)
        self.assertIn('School Finder', text)

    def test_short_words_for_a_level_work_too(self):
        from .context import build_context
        for question in ('may shs ba?', 'saan may STEM?'):
            text = build_context(question)
            self.assertIn('Beta National High', text, question)
            self.assertNotIn('Alpha University', text, question)
        self.assertNotIn('Alpha University', build_context('what is the system about?'))

    def test_only_the_asked_level_is_listed(self):
        from .context import build_context
        text = build_context('anong mga senior high school sa lucena?')
        self.assertIn('Beta National High', text)
        self.assertNotIn('Alpha University', text)

    def test_a_short_name_counts_as_a_school_question_and_other_questions_stay_short(self):
        from .context import build_context
        self.assertIn('Alpha University', build_context('saan ang ALU?'))
        self.assertNotIn('Alpha University', build_context('ano ang mga upcoming events?'))


class AssistantKnowsTheFlowsTests(APITestCase):
    def build(self, question, earlier=''):
        from .context import build_context
        return build_context(question, earlier)

    def test_each_kind_of_question_gets_its_steps(self):
        for question, expected in (
            ('paano mag register?', 'Creating an account'),
            ('paano ako mag verify ng ID', 'Identity verification: open'),
            ('how do I apply for a scholarship', 'Jobs and scholarships: LYDO only posts the openings'),
            ('paano sumali sa organization', 'Youth organizations are only listed in the directory'),
            ('paano mag create ng isang organization', 'Registering (creating) an organization'),
            ('paano mag comply ng SK compliance', 'SK compliance (SK officials only'),
            ('paano magsubmit ng project report', 'PPAs & Reports (SK officials'),
            ('paano mag register sa event', 'Events: open'),
            ('paano makakuha ng certificate sa course', 'Learn: sign in'),
            ('nakalimutan ko password ko', 'Forgot password'),
        ):
            self.assertIn(expected, self.build(question), question)

    def test_the_organization_and_compliance_lists_come_from_the_system(self):
        text = self.build('ano requirements sa organization registration?')
        self.assertIn('Constitution and By-Laws', text)
        self.assertIn('at least 10 active members', text)
        self.assertNotIn('Creating an account', text)
        text = self.build('ano ang kailangan sa sk compliance')
        self.assertIn('Monthly Itemized List', text)
        self.assertIn('Conduct of KK Assembly', text)

    def test_look_alike_words_do_not_bring_the_wrong_flow(self):
        self.assertNotIn('SK compliance (SK officials only', self.build('paano magsubmit ng accomplishment report'))
        self.assertNotIn('PPAs & Reports (SK officials', self.build('paano mag report ng post'))

    def test_a_follow_up_keeps_the_subject_and_a_new_subject_replaces_it(self):
        self.assertIn('Registering (creating) an organization', self.build('ano pa?', earlier='paano gumawa ng organization'))
        self.assertNotIn('Registering (creating) an organization', self.build('paano mag apply ng trabaho', earlier='paano gumawa ng organization'))

    def test_laws_come_with_notes_and_library_matches_only_when_published(self):
        from apps.resources.models import Resource
        base = dict(resource_type='document', category='legal')
        Resource.objects.create(title='Anti-Graft and Corrupt Practices Act', law_number='RA 3019', year_enacted=1960, is_published=True, **base)
        Resource.objects.create(title='Draft Corruption Memo', law_number='RA 3019', is_published=False, **base)
        text = self.build('ano ang RA 3019?')
        self.assertIn('LAW NOTES', text)
        self.assertIn('Anti-Graft and Corrupt Practices Act (1960)', text)
        self.assertNotIn('Draft Corruption Memo', text)
        self.assertNotIn('RA 10742', text)
        self.assertIn('RA 3019', self.build('may batas ba tungkol sa korupsyon?'))
        self.assertIn('RA 10742', self.build('anong republic act tungkol sa leadership ng kabataan?'))
        self.assertNotIn('LAW NOTES', self.build('paano mag register?'))

    def test_the_added_text_stays_small(self):
        long = 'paano mag register apply join organization sk compliance submit event course community law corruption leadership scholarship job'
        self.assertLess(len(self.build(long)), 9000)


class SchoolCountsAreExactTests(APITestCase):
    def setUp(self):
        from apps.schools.models import School
        base = dict(address='x', province='Quezon', region='IV-A', municipality='Lucena City', offers_college=True)
        for name, kind in (('Ana College', 'private'), ('Bea College', 'private'), ('Cora Institute', 'technical_vocational'),
                           ('City College', 'public'), ('State U', 'state_university')):
            School.objects.create(name=name, school_type=kind, **base)

    def ask(self, message, key='s1'):
        with mock.patch.dict('os.environ', {'GROQ_API_KEY': ''}):
            return self.client.post('/api/chatbot/', {'message': message, 'session_key': key}, format='json').data['reply']

    def test_the_conversation_that_went_wrong(self):
        first = self.ask('ilang college school private ang meron dito sa lucena?')
        self.assertIn('**2** ang private', first)
        self.assertIn('**5** lahat', first)
        self.assertIn('**3** (2 + 1)', first)
        listed = self.ask('pwede mo bang ilist dito yung mga school na yun')
        for name in ('Ana College', 'Bea College', 'Cora Institute'):
            self.assertIn(name, listed)
        self.assertNotIn('City College', listed)
        for doubt in ('sabi mo kanina 22 lang, pero bakit ngayon ay 23?', 'so, ilan ang totoong school college private dito sa lucena, 22 or 23?'):
            reply = self.ask(doubt)
            self.assertIn('Pasensya na', reply, doubt)
            self.assertIn('**5** lahat', reply, doubt)
            self.assertIn('**3** (2 + 1)', reply, doubt)

    def test_public_and_english(self):
        reply = self.ask('how many public colleges are there in lucena?', key='s2')
        self.assertIn('There are **2** public schools offering college', reply)
        listed = self.ask('list them', key='s3')   # nothing before it: not about schools
        self.assertNotIn('Ana College', listed)

    def test_anything_more_specific_is_left_to_the_model(self):
        from .direct import school_answer
        for question in ('anong school ang may nursing course?', 'ilang college sa tayabas?', 'paano mag enroll sa college?',
                         'ilan ang upcoming events?', 'anong requirements ng scholarship sa college?', 'hello'):
            self.assertIsNone(school_answer(question), question)
        self.assertIsNone(school_answer('paano mag register?', ['ilang college sa lucena?']))

