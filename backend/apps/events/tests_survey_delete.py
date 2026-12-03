from rest_framework.test import APITestCase

from apps.accounts.models import AuditLog, User
from apps.events.models import Survey, SurveyQuestion, SurveyResponse
from apps.notifications.models import Notification


def person(email, role='youth'):
    return User.objects.create_user(email=email, password='Tmp-Audit-5521!', role=role, first_name='Test', last_name='User')


class LydoDeletesSurveysTests(APITestCase):
    def setUp(self):
        self.admin = person('boss@example.com', 'lgu_admin')
        self.youth = person('mark@example.com')
        self.survey = Survey.objects.create(title='Sample survey', created_by=self.admin)
        self.other = Survey.objects.create(title='Keep me', created_by=self.admin)
        SurveyQuestion.objects.create(survey=self.survey, question='Q?')
        self.client.force_authenticate(self.youth)
        self.client.post(f'/api/events/surveys/{self.survey.pk}/submit/', {'answers': {}}, format='json')
        self.client.post(f'/api/events/surveys/{self.other.pk}/submit/', {'answers': {}}, format='json')
        self.url = f'/api/events/surveys/{self.survey.pk}/'

    def test_the_admin_deletes_one_survey_with_its_answers_and_notices(self):
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.delete(self.url).status_code, 204)
        self.assertEqual(list(Survey.objects.values_list('title', flat=True)), ['Keep me'])
        self.assertEqual((SurveyQuestion.objects.count(), SurveyResponse.objects.count()), (0, 1))
        self.assertEqual(list(Notification.objects.filter(title='New survey response').values_list('link', flat=True)), [f'/admin/surveys?survey={self.other.pk}'])
        log = AuditLog.objects.get(action='survey_deleted')
        self.assertEqual((log.user, log.details['title'], log.details['responses_removed']), (self.admin, 'Sample survey', 1))

    def test_nobody_else_can_delete(self):
        self.assertEqual(self.client.delete(self.url).status_code, 403)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.delete(self.url).status_code, 401)
        self.assertEqual(Survey.objects.count(), 2)
        self.assertFalse(AuditLog.objects.filter(action='survey_deleted').exists())
