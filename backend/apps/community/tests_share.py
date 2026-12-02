from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.notifications.models import Notification

from .models import CommunityPost, SavedPost
from .testing import verified_user


def make_user(email, first, youth_type='general_youth', role='youth'):
    return verified_user(email=email, password='p', role=role, first_name=first, last_name='Test',
                                    youth_type=youth_type, is_active=True, is_email_verified=True)


class ShareTests(APITestCase):
    def setUp(self):
        self.owner = make_user('owner@x.com', 'Olga')
        self.fan = make_user('fan@x.com', 'Fe')
        self.post = CommunityPost.objects.create(author=self.owner, content='original words')

    def as_(self, user):
        self.client.force_authenticate(user)
        return self.client

    def share(self, user, post=None, **data):
        return self.as_(user).post(f'/api/community/posts/{(post or self.post).id}/share/', data, format='json')

    def test_share_with_a_caption(self):
        r = self.share(self.fan, content='so true')
        self.assertEqual(r.status_code, 201)
        self.assertTrue(r.data['is_share'])
        self.assertEqual(r.data['content'], 'so true')
        self.assertEqual(r.data['shared']['id'], self.post.id)
        self.assertEqual(r.data['shared']['content'], 'original words')
        self.assertEqual(r.data['shared']['author_name'], 'Olga Test')
        self.assertEqual(CommunityPost.objects.get(pk=r.data['id']).author, self.fan)

    def test_share_without_a_caption(self):
        r = self.share(self.fan)
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.data['content'], '')

    def test_the_share_count_goes_up_and_the_writer_is_told(self):
        self.share(self.fan, content='x')
        self.assertEqual(self.as_(self.fan).get(f'/api/community/posts/{self.post.id}/').data['share_count'], 1)
        n = Notification.objects.get(user=self.owner, notification_type='community_share')
        self.assertEqual(n.title, 'Fe Test shared your post.')
        self.assertIn(f'post={self.post.id}', n.link)

    def test_sharing_your_own_post_tells_nobody(self):
        self.share(self.owner)
        self.assertFalse(Notification.objects.filter(notification_type='community_share').exists())

    def test_a_share_stays_off_the_community_feed_and_goes_to_my_space(self):
        sid = self.share(self.fan, content='so true').data['id']

        def ids(user, query=''):
            data = self.as_(user).get(f'/api/community/posts/{query}').json()
            return [x['id'] for x in data.get('results', data)]

        for viewer in (self.owner, self.fan):
            self.assertEqual(ids(viewer), [self.post.id])                      # the feed: the original only
        self.assertEqual(ids(self.fan, '?scope=mine'), [sid])                  # my own timeline
        self.assertEqual(ids(self.owner, f'?author={self.fan.id}'), [sid])     # what others see on my page
        self.assertEqual(self.as_(self.owner).get(f'/api/community/posts/{sid}/').status_code, 200)
        self.client.force_authenticate(None)
        data = self.client.get('/api/community/posts/').json()
        self.assertEqual([x['id'] for x in data.get('results', data)], [self.post.id])

    def test_a_share_of_a_share_shares_the_original(self):
        first = self.share(self.fan, content='one').data['id']
        other = make_user('other@x.com', 'Omar')
        r = self.share(other, post=CommunityPost.objects.get(pk=first), content='two')
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.data['shared']['id'], self.post.id)

    def test_only_a_public_post_can_be_shared(self):
        self.post.visibility = 'sk'
        self.post.save()
        sk = make_user('sk@x.com', 'Sam', 'sk')
        r = self.share(sk)
        self.assertEqual(r.status_code, 400)
        self.assertEqual(CommunityPost.objects.filter(is_share=True).count(), 0)

    def test_a_deleted_original_leaves_a_note_in_the_share(self):
        sid = self.share(self.fan, content='mine').data['id']
        self.post.delete()
        r = self.as_(self.fan).get(f'/api/community/posts/{sid}/')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data['shared'], {'available': False})
        self.assertEqual(r.data['content'], 'mine')

    def test_a_share_hides_an_original_that_is_no_longer_public(self):
        sid = self.share(self.fan, content='mine').data['id']
        self.post.visibility = 'sk'
        self.post.save()
        general = make_user('g@x.com', 'Gina')
        r = self.as_(general).get(f'/api/community/posts/{sid}/')
        self.assertEqual(r.data['shared'], {'available': False})
        self.assertNotIn('original words', str(r.data))

    def test_the_caption_of_a_share_can_be_edited_and_emptied(self):
        sid = self.share(self.fan, content='first').data['id']
        r = self.as_(self.fan).patch(f'/api/community/posts/{sid}/', {'content': 'second'}, format='json')
        self.assertEqual(r.status_code, 200)
        r = self.as_(self.fan).patch(f'/api/community/posts/{sid}/', {'content': ''}, format='json')
        self.assertEqual(r.status_code, 200)
        r = self.as_(self.fan).patch(f'/api/community/posts/{self.post.id}/', {'content': 'x'}, format='json')
        self.assertEqual(r.status_code, 403)

    def test_a_normal_post_still_needs_words(self):
        r = self.as_(self.fan).post('/api/community/posts/', {'content': '   '}, format='json')
        self.assertEqual(r.status_code, 400)


class PrivacyTests(APITestCase):
    def setUp(self):
        self.owner = make_user('owner@x.com', 'Olga')
        self.sk = make_user('sk@x.com', 'Sam', 'sk')
        self.leader = make_user('lead@x.com', 'Lee', 'youth_org_leader')
        self.general = make_user('g@x.com', 'Gina')
        self.admin = make_user('a@x.com', 'Ada', role='lgu_admin')
        self.pub = CommunityPost.objects.create(author=self.owner, content='public one')
        self.sk_only = CommunityPost.objects.create(author=self.owner, content='for SK', visibility='sk')
        self.org_only = CommunityPost.objects.create(author=self.owner, content='for leaders', visibility='org_leaders')

    def ids_for(self, user):
        c = self.client
        if user is None:
            c.force_authenticate(None)
        else:
            c.force_authenticate(user)
        data = c.get('/api/community/posts/?page_size=50').json()
        return {x['id'] for x in data.get('results', data)}

    def test_who_sees_what(self):
        everyone = {self.pub.id}
        self.assertEqual(self.ids_for(None), everyone)
        self.assertEqual(self.ids_for(self.general), everyone)
        self.assertEqual(self.ids_for(self.sk), everyone | {self.sk_only.id})
        self.assertEqual(self.ids_for(self.leader), everyone | {self.org_only.id})
        self.assertEqual(self.ids_for(self.owner), everyone | {self.sk_only.id, self.org_only.id})
        self.assertEqual(self.ids_for(self.admin), everyone | {self.sk_only.id, self.org_only.id})

    def test_a_post_you_may_not_see_is_not_found_everywhere(self):
        self.client.force_authenticate(self.general)
        pid = self.sk_only.id
        self.assertEqual(self.client.get(f'/api/community/posts/{pid}/').status_code, 404)
        self.assertEqual(self.client.get(f'/api/community/posts/{pid}/comments/').status_code, 404)
        self.assertEqual(self.client.post(f'/api/community/posts/{pid}/comments/', {'content': 'hi'}, format='json').status_code, 404)
        self.assertEqual(self.client.post(f'/api/community/posts/{pid}/react/', {'reaction': 'like'}, format='json').status_code, 404)
        self.assertEqual(self.client.post(f'/api/community/posts/{pid}/share/', {}, format='json').status_code, 404)
        self.assertEqual(self.client.get(f'/api/community/posts/{pid}/reactors/').status_code, 404)

    def test_the_writer_changes_who_sees_the_post(self):
        self.client.force_authenticate(self.owner)
        r = self.client.post(f'/api/community/posts/{self.pub.id}/privacy/', {'visibility': 'sk'}, format='json')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data['visibility'], 'sk')
        self.assertEqual(r.data['visibility_label'], 'SK officials only')
        self.assertNotIn(self.pub.id, self.ids_for(self.general))
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.client.post(f'/api/community/posts/{self.pub.id}/privacy/', {'visibility': 'secret'}, format='json').status_code, 400)

    def test_somebody_else_cannot_change_it(self):
        self.client.force_authenticate(self.sk)
        r = self.client.post(f'/api/community/posts/{self.sk_only.id}/privacy/', {'visibility': 'public'}, format='json')
        self.assertEqual(r.status_code, 403)
        self.sk_only.refresh_from_db()
        self.assertEqual(self.sk_only.visibility, 'sk')

    def test_a_new_post_can_start_with_a_limit(self):
        self.client.force_authenticate(self.owner)
        r = self.client.post('/api/community/posts/', {'content': 'only for leaders', 'visibility': 'org_leaders'}, format='json')
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.data['visibility'], 'org_leaders')


class SaveAndPinTests(APITestCase):
    def setUp(self):
        self.me = make_user('me@x.com', 'Mia')
        self.other = make_user('o@x.com', 'Omar')
        self.theirs = CommunityPost.objects.create(author=self.other, content='theirs')
        self.a = CommunityPost.objects.create(author=self.me, content='first')
        self.b = CommunityPost.objects.create(author=self.me, content='second')
        self.client.force_authenticate(self.me)

    def test_save_toggles_and_is_private(self):
        r = self.client.post(f'/api/community/posts/{self.theirs.id}/save/')
        self.assertTrue(r.data['is_saved'])
        rows = self.client.get('/api/community/posts/?scope=saved').json()
        self.assertEqual([x['id'] for x in rows.get('results', rows)], [self.theirs.id])
        self.assertTrue(self.client.get(f'/api/community/posts/{self.theirs.id}/').data['is_saved'])
        self.client.force_authenticate(self.other)
        self.assertFalse(self.client.get(f'/api/community/posts/{self.theirs.id}/').data['is_saved'])
        rows = self.client.get('/api/community/posts/?scope=saved').json()
        self.assertEqual(rows.get('results', rows), [])
        self.client.force_authenticate(self.me)
        self.assertFalse(self.client.post(f'/api/community/posts/{self.theirs.id}/save/').data['is_saved'])
        self.assertEqual(SavedPost.objects.count(), 0)

    def test_my_space_lists_my_posts_and_shares_with_the_pinned_one_first(self):
        self.client.post(f'/api/community/posts/{self.theirs.id}/share/', {'content': 'look'}, format='json')
        self.client.post(f'/api/community/posts/{self.a.id}/pin-profile/')
        rows = self.client.get('/api/community/posts/?scope=mine').json()
        rows = rows.get('results', rows)
        self.assertEqual(rows[0]['id'], self.a.id)
        self.assertTrue(rows[0]['profile_pinned'])
        self.assertEqual(len(rows), 3)
        self.assertTrue(all(x['author_name'] == 'Mia Test' for x in rows))
        self.assertTrue(any(x['is_share'] for x in rows))

    def test_only_one_post_is_pinned_to_my_space_and_only_my_own(self):
        self.client.post(f'/api/community/posts/{self.a.id}/pin-profile/')
        self.client.post(f'/api/community/posts/{self.b.id}/pin-profile/')
        self.assertEqual(list(CommunityPost.objects.filter(profile_pinned=True).values_list('id', flat=True)), [self.b.id])
        self.assertEqual(self.client.post(f'/api/community/posts/{self.theirs.id}/pin-profile/').status_code, 403)
        self.client.post(f'/api/community/posts/{self.b.id}/pin-profile/')
        self.assertFalse(CommunityPost.objects.filter(profile_pinned=True).exists())
