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
        self.assertIn('In Lucena City: 2 schools in all; 1 offer college; 1 offer Senior High School', text)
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

