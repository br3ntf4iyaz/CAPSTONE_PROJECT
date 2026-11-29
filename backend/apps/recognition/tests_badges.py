from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from apps.community.models import CommunityPost
from apps.events.models import Event, EventRegistration, Poll, PollOption, PollResponse
from apps.youth_orgs.models import YouthOrganization

from .awards import award_all, sync_badges
from .badge_defs import BADGES, RETIRED
from .models import Badge, UserBadge

User = get_user_model()


def held(user):
    return set(UserBadge.objects.filter(user=user).values_list('badge__name', flat=True))


class BadgeRuleTests(TestCase):
    def setUp(self):
        sync_badges()
        self.u = User.objects.create_user(email='y@t.local', password='x', role='youth', is_active=True)

    def _event(self, kind='workshop', n=0):
        start = timezone.now() + timedelta(days=n + 1)
        return Event.objects.create(title=f'E{n}', description='d', event_type=kind, start_datetime=start, end_datetime=start + timedelta(hours=1), is_published=True)

    def _attend(self, event):
        EventRegistration.objects.create(event=event, user=self.u, status='approved', attended=True)

    def test_every_badge_in_the_list_has_a_rule_or_is_given_by_courses(self):
        from .awards import _checks
        by_courses = {'Course Completer', 'Learning Streak'}
        for name, *_ in BADGES:
            self.assertTrue(name in _checks() or name in by_courses, name)

    def test_the_badge_that_cannot_be_earned_is_hidden(self):
        for name in RETIRED:
            Badge.objects.get_or_create(name=name, defaults={'description': 'x', 'category': 'special', 'is_active': True})
        sync_badges()
        for name in RETIRED:
            self.assertFalse(Badge.objects.get(name=name).is_active)

    def test_first_check_in_gives_event_goer_and_a_town_hall_gives_governance_star(self):
        self._attend(self._event())
        self.assertIn('Event Goer', held(self.u))
        self.assertNotIn('Governance Star', held(self.u))
        self._attend(self._event('town_hall', n=5))
        self.assertIn('Governance Star', held(self.u))

    def test_no_two_badges_have_the_same_way_to_earn_and_no_name_repeats(self):
        names = [b[0] for b in BADGES]
        ways = [b[3] for b in BADGES]
        self.assertEqual(len(names), len(set(names)))
        self.assertEqual(len(ways), len(set(ways)))
        self.assertEqual(set(names) & set(RETIRED), set())

    def test_someone_who_did_not_check_in_gets_nothing(self):
        EventRegistration.objects.create(event=self._event(), user=self.u, status='approved', attended=False)
        self.assertNotIn('Event Goer', held(self.u))

    def test_a_post_a_poll_vote_and_an_approved_organization(self):
        CommunityPost.objects.create(author=self.u, content='hello')
        poll = Poll.objects.create(question='q', created_by=self.u, is_active=True) if 'created_by' in [f.name for f in Poll._meta.fields] else Poll.objects.create(question='q')
        opt = PollOption.objects.create(poll=poll, text='a', order=1)
        PollResponse.objects.create(poll=poll, option=opt, user=self.u)
        YouthOrganization.objects.create(name='Club A', classification='community_based', status='approved', submitted_by=self.u)
        self.assertTrue({'Community Voice', 'Poll Voter', 'Project Leader'} <= held(self.u))

    def test_only_internship_ready_covers_the_email_and_the_id(self):
        self.u.is_email_verified = True
        self.u.save()
        award_all(self.u)
        self.assertEqual(held(self.u), set())

    def test_a_badge_for_other_kinds_of_account_is_never_given(self):
        sk = User.objects.create_user(email='sk@t.local', password='x', role='youth', youth_type='sk', is_active=True)
        YouthOrganization.objects.create(name='Club B', classification='community_based', status='approved', submitted_by=sk)
        self.assertNotIn('Project Leader', held(sk))  # an organization badge is not an SK badge

    def test_only_youth_accounts_earn_badges(self):
        admin = User.objects.create_user(email='a@t.local', password='x', role='lgu_admin', is_active=True)
        admin.is_email_verified = True
        admin.save()
        self.assertEqual(award_all(admin), [])

    def test_giving_twice_changes_nothing(self):
        self._attend(self._event())
        before = UserBadge.objects.filter(user=self.u).count()
        award_all(self.u)
        self.assertEqual(UserBadge.objects.filter(user=self.u).count(), before)
