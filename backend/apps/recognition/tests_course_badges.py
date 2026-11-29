from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

from apps.courses.models import Course, Enrollment
from apps.courses.progress import complete_lesson
from apps.courses.tests_lms import make_course

from .awards import sync_badges
from .models import Badge, UserBadge

User = get_user_model()


def names(response):
    data = response.data['results'] if isinstance(response.data, dict) else response.data
    return {b['name'] for b in data}


class CourseBadgeTests(APITestCase):
    def setUp(self):
        sync_badges()
        self.general_course, self.general_lessons = make_course('Basics of Leading', (1,), audience='general_youth')
        self.sk_course, self.sk_lessons = make_course('SK Budgeting', (1,), audience='sk_officials')
        self.org_course, self.org_lessons = make_course('Running a Club', (1,), audience='youth_org_leaders')
        mk = lambda email, t: User.objects.create_user(email=email, password='x', role='youth', youth_type=t, is_active=True)
        self.general, self.sk, self.org = mk('g@t.l', 'general_youth'), mk('s@t.l', 'sk'), mk('o@t.l', 'youth_org_leader')

    def _badges(self, user):
        self.client.force_authenticate(user)
        return names(self.client.get('/api/recognition/badges/'))

    def test_every_course_has_its_own_badge_from_the_moment_it_exists(self):
        for course in (self.general_course, self.sk_course, self.org_course):
            badge = Badge.objects.get(course=course)
            self.assertEqual(badge.name, f'{course.title} Graduate')
            self.assertTrue(badge.is_active)
            self.assertIn(course.title, badge.criteria)

    def test_a_course_added_later_gets_a_badge_by_itself_and_follows_its_title_and_publishing(self):
        c = Course.objects.create(title='New Course', description='d', category='leadership', is_published=True, audience='sk_officials')
        self.assertTrue(Badge.objects.filter(course=c, name='New Course Graduate', is_active=True).exists())
        c.title = 'Renamed Course'
        c.is_published = False
        c.save()
        b = Badge.objects.get(course=c)
        self.assertEqual(b.name, 'Renamed Course Graduate')
        self.assertFalse(b.is_active)

    def test_an_sk_member_sees_only_sk_and_general_course_badges(self):
        got = self._badges(self.sk)
        self.assertIn('SK Budgeting Graduate', got)
        self.assertIn('Basics of Leading Graduate', got)
        self.assertNotIn('Running a Club Graduate', got)
        self.assertIn('SK Champion', got)
        self.assertNotIn('Project Leader', got)

    def test_an_organization_leader_sees_only_organization_and_general_course_badges(self):
        got = self._badges(self.org)
        self.assertIn('Running a Club Graduate', got)
        self.assertIn('Basics of Leading Graduate', got)
        self.assertNotIn('SK Budgeting Graduate', got)
        self.assertNotIn('SK Champion', got)
        self.assertIn('Project Leader', got)

    def test_a_general_youth_sees_the_badges_of_every_track_to_learn_from(self):
        got = self._badges(self.general)
        self.assertTrue({'Basics of Leading Graduate', 'SK Budgeting Graduate', 'Running a Club Graduate'} <= got)
        self.assertNotIn('SK Champion', got)

    def test_finishing_a_course_gives_its_badge_and_the_badge_of_a_course_you_cannot_study_never_appears(self):
        enrollment = Enrollment.objects.create(user=self.sk, course=self.sk_course, certificate_name='S K')
        complete_lesson(enrollment, self.sk_lessons[0])
        held = set(UserBadge.objects.filter(user=self.sk).values_list('badge__name', flat=True))
        self.assertTrue({'Course Completer', 'SK Budgeting Graduate'} <= held)
        self.assertNotIn('Running a Club Graduate', self._badges(self.sk))

    def test_an_old_badge_that_nothing_gives_is_not_listed_but_is_kept_by_whoever_holds_it(self):
        old = Badge.objects.create(name='Old Unused Badge', category='special', description='x', is_active=True)
        self.assertNotIn('Old Unused Badge', self._badges(self.sk))
        UserBadge.objects.create(user=self.sk, badge=old)
        self.assertIn('Old Unused Badge', self._badges(self.sk))

    def test_a_retired_badge_already_held_is_still_shown_and_counted(self):
        retired = Badge.objects.create(name='First Steps', category='special', description='x', is_active=False)
        UserBadge.objects.create(user=self.sk, badge=retired)
        self.assertIn('First Steps', self._badges(self.sk))
        self.assertNotIn('First Steps', self._badges(self.org))

    def test_the_whole_list_comes_at_once_not_only_the_first_20(self):
        for i in range(25):
            Course.objects.create(title=f'Extra {i}', description='d', category='leadership', is_published=True, audience='general_youth')
        self.client.force_authenticate(self.general)
        data = self.client.get('/api/recognition/badges/').data
        self.assertGreater(len(data['results']), 25)

    def test_a_badge_already_held_stays_visible_even_if_the_course_moves_to_another_track(self):
        enrollment = Enrollment.objects.create(user=self.sk, course=self.sk_course, certificate_name='S K')
        complete_lesson(enrollment, self.sk_lessons[0])
        self.sk_course.audience = 'youth_org_leaders'
        self.sk_course.save()
        self.assertIn('SK Budgeting Graduate', self._badges(self.sk))
