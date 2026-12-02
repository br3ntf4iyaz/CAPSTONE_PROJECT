from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.events.models import Poll, PollOption, Survey
from apps.notifications.models import Notification


def person(email, role='youth', **extra):
    return User.objects.create_user(email=email, password='Tmp-Audit-5521!', role=role, first_name=email.split('@')[0].title(), last_name='Test', **extra)


class SurveyAnswersReachLydoTests(APITestCase):
    def setUp(self):
        self.admin = person('boss@example.com', 'lgu_admin')
        self.gone = person('old@example.com', 'lgu_admin', is_active=False)
        self.mark = person('mark@example.com')
        self.ana = person('ana@example.com')
        self.survey = Survey.objects.create(title='Skills Survey', created_by=self.admin)

    def answer(self, user):
        self.client.force_authenticate(user)
        return self.client.post(f'/api/events/surveys/{self.survey.pk}/submit/', {'answers': {}}, format='json')

    def notes(self):
        return Notification.objects.filter(title='New survey response')

    def test_the_admin_is_told_without_a_name(self):
        self.assertEqual(self.answer(self.mark).status_code, 201)
        note = self.notes().get()
        self.assertEqual((note.user, note.link), (self.admin, f'/admin/surveys?survey={self.survey.pk}'))
        self.assertIn('Skills Survey', note.message)
        self.assertIn('1 response.', note.message)
        self.assertNotIn('Mark', note.message)

    def test_more_answers_update_the_unread_notice_and_a_read_one_is_followed_by_a_new_one(self):
        self.answer(self.mark)
        self.answer(self.ana)
        self.assertIn('2 responses.', self.notes().get().message)
        self.notes().update(is_read=True)
        self.answer(person('lea@example.com'))
        self.assertEqual(self.notes().count(), 2)
        self.assertIn('3 responses.', self.notes().get(is_read=False).message)

    def test_a_refused_second_answer_notifies_nobody(self):
        self.answer(self.mark)
        self.notes().delete()
        self.assertEqual(self.answer(self.mark).status_code, 400)
        self.assertFalse(self.notes().exists())


class PollVotesReachLydoTests(APITestCase):
    def setUp(self):
        self.admin = person('boss@example.com', 'lgu_admin')
        self.poll = Poll.objects.create(question='Best day for the assembly?', created_by=self.admin)
        self.option = PollOption.objects.create(poll=self.poll, text='Saturday')

    def vote(self, user):
        self.client.force_authenticate(user)
        return self.client.post(f'/api/events/polls/{self.poll.pk}/vote/', {'option': self.option.pk}, format='json')

    def notes(self):
        return Notification.objects.filter(title='New poll vote')

    def test_votes_keep_one_unread_notice_without_names(self):
        self.assertEqual(self.vote(person('mark@example.com')).status_code, 201)
        self.assertEqual(self.vote(person('ana@example.com')).status_code, 201)
        note = self.notes().get()
        self.assertEqual((note.user, note.link), (self.admin, f'/admin/polls?poll={self.poll.pk}'))
        self.assertIn('2 votes.', note.message)
        self.assertNotIn('Ana', note.message)

    def test_a_refused_second_vote_notifies_nobody(self):
        mark = person('mark@example.com')
        self.vote(mark)
        self.notes().delete()
        self.assertEqual(self.vote(mark).status_code, 400)
        self.assertFalse(self.notes().exists())

    def test_the_admin_sees_the_counts(self):
        self.vote(person('mark@example.com'))
        self.client.force_authenticate(self.admin)
        data = self.client.get(f'/api/events/polls/{self.poll.pk}/').data
        self.assertEqual((data['total_votes'], data['options'][0]['vote_count']), (1, 1))
