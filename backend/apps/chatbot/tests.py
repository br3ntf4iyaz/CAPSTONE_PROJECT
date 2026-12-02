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
