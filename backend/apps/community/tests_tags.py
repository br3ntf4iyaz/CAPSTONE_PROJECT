from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.notifications.models import Notification

from .models import CommunityPost
from .testing import verified_user


def mk(email, first, role='youth', youth_type='general_youth'):
    return verified_user(email=email, password='p', role=role, first_name=first, last_name='Test', youth_type=youth_type,
                         is_active=True, is_email_verified=True)


class TagOnShareTests(APITestCase):
    def setUp(self):
        self.admin = mk('ad@x.com', 'Ada', role='lgu_admin')
        self.me = mk('me@x.com', 'Mia')
        self.ben = mk('ben@x.com', 'Benjie')
        self.sk = mk('sk@x.com', 'Benita', youth_type='sk')
        self.unverified = User.objects.create_user(email='u@x.com', password='p', role='youth', first_name='Bentot', last_name='Test',
                                                   is_active=True, is_email_verified=True)
        self.post = CommunityPost.objects.create(author=self.admin, content='news')
        self.client.force_authenticate(self.me)

    def share(self, **data):
        return self.client.post(f'/api/community/posts/{self.post.id}/share/', data, format='json')

    def test_search_finds_verified_members_only_and_never_admins_or_myself(self):
        names = {p['name'] for p in self.client.get('/api/community/posts/taggable/?q=ben').data}
        self.assertEqual(names, {'Benjie Test', 'Benita Test'})
        self.assertEqual(self.client.get('/api/community/posts/taggable/?q=ada').data, [])
        self.assertEqual(self.client.get('/api/community/posts/taggable/?q=mia').data, [])
        self.assertEqual(self.client.get('/api/community/posts/taggable/?q=b').data, [])
        self.assertNotIn('@', str(self.client.get('/api/community/posts/taggable/?q=ben').data))

    def test_search_needs_a_verified_account(self):
        self.client.force_authenticate(self.unverified)
        self.assertEqual(self.client.get('/api/community/posts/taggable/?q=ben').status_code, 403)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get('/api/community/posts/taggable/?q=ben').status_code, 401)

    def test_the_tagged_are_saved_and_told(self):
        r = self.share(content='look', tagged=[self.ben.id, self.sk.id])
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual({t['id'] for t in r.data['tagged']}, {self.ben.id, self.sk.id})
        n = Notification.objects.get(user=self.ben, notification_type='community_tag')
        self.assertEqual(n.title, 'Mia Test tagged you in a post.')
        self.assertEqual(n.link, f"/community?post={r.data['id']}")

    def test_admins_unverified_people_and_myself_cannot_be_tagged(self):
        for bad in (self.admin.id, self.unverified.id, self.me.id, 999999):
            self.assertEqual(self.share(tagged=[bad]).status_code, 400)
        self.assertEqual(self.share(tagged='all').status_code, 400)
        self.assertFalse(CommunityPost.objects.filter(is_share=True).exists())

    def test_a_limited_audience_cannot_tag_somebody_who_may_not_see_it(self):
        self.assertEqual(self.share(visibility='sk', tagged=[self.ben.id]).status_code, 400)
        self.assertEqual(self.share(visibility='sk', tagged=[self.sk.id]).status_code, 201)

    def test_deleting_the_share_removes_the_tag_notification(self):
        sid = self.share(tagged=[self.ben.id]).data['id']
        self.client.delete(f'/api/community/posts/{sid}/')
        self.assertFalse(Notification.objects.filter(notification_type='community_tag').exists())
