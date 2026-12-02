from django.test import TestCase
from rest_framework.test import APIClient

from apps.notifications.models import Notification
from apps.verification.models import IDVerification
from .models import CommunityPost, CommunityComment, PostReaction
from .testing import verified_user
from django.contrib.auth import get_user_model

User = get_user_model()


def mk(email, first, role='youth', youth_type='general_youth'):
    return verified_user(email=email, password='p', role=role, first_name=first, last_name='T', youth_type=youth_type,
                         is_active=True, is_email_verified=True)


def api(user=None):
    c = APIClient()
    if user:
        c.force_authenticate(user)
    return c


class VerifiedOnlyInteractionTests(TestCase):
    def setUp(self):
        self.author = mk('a@t.local', 'Author')
        self.post = CommunityPost.objects.create(author=self.author, content='Hello')
        self.unverified = User.objects.create_user(email='u@t.local', password='p', role='youth', first_name='Un', last_name='T',
                                                   is_active=True, is_email_verified=True)

    def test_an_unverified_account_cannot_react_and_is_told_why(self):
        r = api(self.unverified).post(f'/api/community/posts/{self.post.id}/react/', {'reaction': 'like'}, format='json')
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.data['code'], 'verify_first')
        self.assertIn('Account verification required', r.data['detail'])
        self.assertFalse(PostReaction.objects.exists())

    def test_an_unverified_account_cannot_comment_or_reply(self):
        r = api(self.unverified).post(f'/api/community/posts/{self.post.id}/comments/', {'content': 'hi'}, format='json')
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.data['code'], 'verify_first')
        self.assertFalse(CommunityComment.objects.exists())

    def test_a_pending_verification_is_not_enough(self):
        IDVerification.objects.create(user=self.unverified, id_type='national_id', status='pending')
        r = api(self.unverified).post(f'/api/community/posts/{self.post.id}/react/', {'reaction': 'like'}, format='json')
        self.assertEqual(r.status_code, 403)

    def test_an_unverified_account_can_still_read_the_feed_and_the_comments(self):
        self.assertEqual(api(self.unverified).get('/api/community/posts/').status_code, 200)
        self.assertEqual(api(self.unverified).get(f'/api/community/posts/{self.post.id}/comments/').status_code, 200)

    def test_a_verified_account_can_react_and_comment(self):
        other = mk('v@t.local', 'Verified')
        self.assertEqual(api(other).post(f'/api/community/posts/{self.post.id}/react/', {'reaction': 'love'}, format='json').status_code, 200)
        self.assertEqual(api(other).post(f'/api/community/posts/{self.post.id}/comments/', {'content': 'hi'}, format='json').status_code, 201)

    def test_old_reactions_and_comments_stay(self):
        PostReaction.objects.create(post=self.post, user=self.unverified, reaction_type='like')
        CommunityComment.objects.create(post=self.post, author=self.unverified, content='old')
        self.assertEqual(api(self.author).get(f'/api/community/posts/{self.post.id}/comments/').data[0]['content'], 'old')
        self.assertEqual(PostReaction.objects.count(), 1)

    def test_a_lydo_admin_follows_the_role_rules(self):
        admin = mk('ad@t.local', 'Admin', role='lgu_admin')
        self.assertEqual(api(admin).post(f'/api/community/posts/{self.post.id}/react/', {'reaction': 'like'}, format='json').status_code, 200)


class AdminFeedNotificationTests(TestCase):
    """The admin can read the whole feed, but is told only when somebody reacts to the admin's OWN post."""

    def setUp(self):
        self.admin = mk('ad@t.local', 'Admin', role='lgu_admin')
        self.youth = mk('y@t.local', 'Youth')
        self.sk = mk('sk@t.local', 'Sk', youth_type='sk')
        self.leader = mk('l@t.local', 'Leader', youth_type='youth_org_leader')

    def admin_notes(self):
        return Notification.objects.filter(user=self.admin, notification_type__startswith='community')

    def test_new_posts_of_other_people_never_notify_the_admin(self):
        for u in (self.youth, self.sk, self.leader):
            r = api(u).post('/api/community/posts/', {'content': 'A new post by ' + u.first_name}, format='json')
            self.assertEqual(r.status_code, 201)
        self.assertEqual(Notification.objects.filter(user=self.admin).count(), 0)
        # ...but they are all in the admin's feed
        feed = api(self.admin).get('/api/community/posts/').data
        rows = feed['results'] if isinstance(feed, dict) else feed
        self.assertEqual(len(rows), 3)
        self.assertEqual({r['author_account_type'] for r in rows}, {'General Youth', 'SK Official', 'Youth Organization Leader'})

    def test_reactions_and_comments_on_other_peoples_posts_do_not_notify_the_admin(self):
        post = CommunityPost.objects.create(author=self.youth, content='mine')
        api(self.sk).post(f'/api/community/posts/{post.id}/react/', {'reaction': 'like'}, format='json')
        api(self.sk).post(f'/api/community/posts/{post.id}/comments/', {'content': 'nice'}, format='json')
        self.assertEqual(Notification.objects.filter(user=self.admin).count(), 0)

    def test_a_reaction_to_the_admins_own_post_notifies_the_admin_and_opens_that_post(self):
        post = CommunityPost.objects.create(author=self.admin, content='Youth month schedule is out')
        r = api(self.youth).post(f'/api/community/posts/{post.id}/react/', {'reaction': 'love'}, format='json')
        self.assertEqual(r.status_code, 200)
        n = self.admin_notes().get()
        self.assertEqual(n.notification_type, 'community_reaction')
        self.assertEqual(n.link, f'/admin/community?post={post.id}')
        self.assertEqual(n.post_id, post.id)
        self.assertEqual(n.actor_id, self.youth.id)
        self.assertEqual(n.reaction_type, 'love')
        self.assertIn('Youth month schedule', n.message)
        self.assertIn('Youth T', n.title)

    def test_each_new_reactor_is_recorded_and_a_repeat_does_not_duplicate(self):
        post = CommunityPost.objects.create(author=self.admin, content='hello')
        api(self.youth).post(f'/api/community/posts/{post.id}/react/', {'reaction': 'like'}, format='json')
        api(self.sk).post(f'/api/community/posts/{post.id}/react/', {'reaction': 'wow'}, format='json')
        self.assertEqual(self.admin_notes().count(), 1)           # one grouped notification per post (the existing rule)
        self.assertIn('and', self.admin_notes().get().title)       # it names both people
        self.assertEqual(PostReaction.objects.filter(post=post).count(), 2)

    def test_comments_replies_and_shares_on_the_admins_own_post_notify_and_open_the_admin_feed(self):
        post = CommunityPost.objects.create(author=self.admin, content='hello')
        c = api(self.youth).post(f'/api/community/posts/{post.id}/comments/', {'content': 'hi'}, format='json')
        self.assertEqual(c.status_code, 201)
        api(self.sk).post(f'/api/community/posts/{post.id}/comments/', {'content': 'reply', 'parent': c.data['id']}, format='json')
        api(self.sk).post(f'/api/community/posts/{post.id}/share/', {'content': 'sharing'}, format='json')
        kinds = sorted(Notification.objects.filter(user=self.admin).values_list('notification_type', flat=True))
        self.assertEqual(kinds, ['community_comment', 'community_comment', 'community_share'])   # the comment, the reply under it, the share
        for n in Notification.objects.filter(user=self.admin):
            self.assertTrue(n.link.startswith('/admin/community?post='), n.link)

    def test_notifications_of_other_modules_still_reach_the_admin(self):
        Notification.objects.create(user=self.admin, title='New support ticket', message='x', notification_type='system', link='/admin/support')
        self.assertEqual(Notification.objects.filter(user=self.admin).count(), 1)

    def test_other_people_still_get_their_normal_notifications(self):
        post = CommunityPost.objects.create(author=self.youth, content='hello')
        api(self.sk).post(f'/api/community/posts/{post.id}/comments/', {'content': 'nice'}, format='json')
        api(self.leader).post(f'/api/community/posts/{post.id}/react/', {'reaction': 'like'}, format='json')
        types = set(Notification.objects.filter(user=self.youth, notification_type__startswith='community').values_list('notification_type', flat=True))
        self.assertEqual(types, {'community_comment', 'community_reaction'})
        self.assertEqual(Notification.objects.get(user=self.youth, notification_type='community_reaction').link, f'/community?post={post.id}')


class PublicProfileTests(TestCase):
    def setUp(self):
        self.viewer = mk('v@t.local', 'Viewer')
        self.sk = mk('sk@t.local', 'Sk', youth_type='sk')
        self.admin = mk('ad@t.local', 'Admin', role='lgu_admin')
        from apps.accounts.models import Profile
        p, _ = Profile.objects.get_or_create(user=self.sk)
        p.bio = 'SK Kagawad of Barangay 5'; p.phone = '09171234567'; p.barangay = 'Barangay 5'; p.sk_position = 'Kagawad'
        p.gender = 'Male'; p.save()

    def test_every_account_type_can_open_every_other(self):
        for viewer in (self.viewer, self.sk, self.admin):
            for target in (self.viewer, self.sk, self.admin):
                r = api(viewer).get(f'/api/auth/users/{target.id}/public/')
                self.assertEqual(r.status_code, 200)

    def test_only_public_information_is_returned(self):
        r = api(self.viewer).get(f'/api/auth/users/{self.sk.id}/public/')
        self.assertEqual(r.data['account_type'], 'SK Official')
        self.assertEqual(r.data['bio'], 'SK Kagawad of Barangay 5')
        text = str(r.data)
        for private in ('09171234567', 'sk@t.local', 'Male', 'birthdate', 'phone', 'email'):
            self.assertNotIn(private, text)

    def test_the_admin_profile_says_lydo_admin_not_a_youth_type(self):
        r = api(self.viewer).get(f'/api/auth/users/{self.admin.id}/public/')
        self.assertEqual(r.data['account_type'], 'LYDO Admin')
        self.assertTrue(r.data['is_staff_account'])
        self.assertEqual(r.data['badges'], [])
        self.assertEqual(r.data['contact']['email'], 'ad@t.local')
        self.assertNotIn('phone', r.data['contact'])

    def test_only_admins_show_office_contacts(self):
        from apps.accounts.models import Profile
        p, _ = Profile.objects.get_or_create(user=self.admin)
        p.lgu_name = 'LYDO'; p.office_address = 'City Hall, Lucena'; p.facebook_url = 'https://facebook.com/lydo'; p.phone = '0917'; p.save()
        c = api(self.viewer).get(f'/api/auth/users/{self.admin.id}/public/').data['contact']
        self.assertEqual((c['office'], c['location'], c['facebook_url']), ('LYDO', 'City Hall, Lucena', 'https://facebook.com/lydo'))
        self.assertNotIn('0917', str(c))
        self.assertIsNone(api(self.viewer).get(f'/api/auth/users/{self.sk.id}/public/').data['contact'])

    def test_a_visitor_who_is_not_signed_in_gets_nothing(self):
        self.assertEqual(api().get(f'/api/auth/users/{self.sk.id}/public/').status_code, 401)

    def test_an_inactive_or_missing_person_is_not_found(self):
        self.sk.is_active = False; self.sk.save()
        self.assertEqual(api(self.viewer).get(f'/api/auth/users/{self.sk.id}/public/').status_code, 404)
        self.assertEqual(api(self.viewer).get('/api/auth/users/99999/public/').status_code, 404)

    def test_the_timeline_of_a_person_respects_who_may_see_each_post(self):
        CommunityPost.objects.create(author=self.sk, content='public one')
        CommunityPost.objects.create(author=self.sk, content='sk only', visibility='sk')
        general = api(self.viewer).get(f'/api/community/posts/?author={self.sk.id}').data
        rows = general['results'] if isinstance(general, dict) else general
        self.assertEqual([r['content'] for r in rows], ['public one'])
        self.assertEqual(api(self.viewer).get(f'/api/auth/users/{self.sk.id}/public/').data['posts_count'], 1)
        mine = api(self.sk).get(f'/api/community/posts/?author={self.sk.id}').data
        self.assertEqual(len(mine['results'] if isinstance(mine, dict) else mine), 2)

    def test_nobody_can_edit_another_persons_profile_through_the_profile_routes(self):
        r = api(self.viewer).patch(f'/api/auth/users/{self.sk.id}/public/', {'bio': 'hacked'}, format='json')
        self.assertEqual(r.status_code, 405)


class AdminModerationAuditTests(TestCase):
    def test_removing_someone_elses_post_is_written_to_the_audit_log(self):
        from apps.accounts.models import AuditLog
        admin = mk('ad@t.local', 'Admin', role='lgu_admin')
        post = CommunityPost.objects.create(author=mk('y@t.local', 'Y'), content='bad')
        self.assertEqual(api(admin).delete(f'/api/community/posts/{post.id}/').status_code, 204)
        log = AuditLog.objects.get(action='community_post_removed_by_admin')
        self.assertEqual(log.user_id, admin.id)
