from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.notifications.models import Notification

from .models import CommunityComment, CommunityPost, PostReaction, UserBlock
from .testing import verified_user


def make_user(email, first, **extra):
    fields = {'role': 'youth', 'youth_type': 'general_youth', **extra}
    return verified_user(email=email, password='p', first_name=first, last_name='Test', is_active=True, is_email_verified=True, **fields)


class BlockTests(APITestCase):
    def setUp(self):
        self.owner = make_user('bo@x.com', 'Olga')
        self.rude = make_user('br@x.com', 'Rudy')
        self.third = make_user('bt@x.com', 'Tina')
        self.post = CommunityPost.objects.create(author=self.owner, content='mine')
        self.other_post = CommunityPost.objects.create(author=self.third, content='hers')
        self.comment = CommunityComment.objects.create(post=self.post, author=self.rude, content='rude')

    def as_(self, user):
        self.client.force_authenticate(user)
        return self.client

    def comments(self, post):
        return f'/api/community/posts/{post.id}/comments/'

    def block(self, by=None, comment=None):
        comment = comment or self.comment
        return self.as_(by or self.owner).post(f'{self.comments(comment.post)}{comment.id}/block/')

    def ids(self, user):
        data = self.as_(user).get('/api/community/posts/').json()
        return {p['id'] for p in (data['results'] if isinstance(data, dict) else data)}

    def test_the_two_no_longer_see_each_other(self):
        self.assertEqual(self.block().status_code, 201)
        self.assertEqual(self.ids(self.rude), {self.other_post.id})
        rude_post = CommunityPost.objects.create(author=self.rude, content='his')
        self.assertNotIn(rude_post.id, self.ids(self.owner))
        self.assertIn(rude_post.id, self.ids(self.third))

    def test_the_blocked_person_cannot_comment_or_react_on_the_post(self):
        self.block()
        self.assertEqual(self.as_(self.rude).post(self.comments(self.post), {'content': 'again'}).status_code, 404)
        self.assertEqual(self.as_(self.rude).post(f'/api/community/posts/{self.post.id}/react/').status_code, 404)

    def test_comments_on_a_third_persons_post_are_hidden_from_each_other_and_not_counted(self):
        mine = CommunityComment.objects.create(post=self.other_post, author=self.owner, content='a')
        his = CommunityComment.objects.create(post=self.other_post, author=self.rude, content='b')
        CommunityComment.objects.create(post=self.other_post, author=self.third, content='under b', parent=his)
        CommunityComment.objects.create(post=self.other_post, author=self.third, content='alone')
        self.block()
        seen = [c['content'] for c in self.as_(self.owner).get(self.comments(self.other_post)).json()]
        self.assertEqual(seen, ['a', 'alone'])
        self.assertEqual(self.as_(self.owner).get(f'/api/community/posts/{self.other_post.id}/').data['comment_count'], 2)
        self.assertNotIn('a', [c['content'] for c in self.as_(self.rude).get(self.comments(self.other_post)).json()])
        self.assertEqual(len(self.as_(self.third).get(self.comments(self.other_post)).json()), 4)
        self.assertEqual(self.as_(self.third).get(f'/api/community/posts/{self.other_post.id}/').data['comment_count'], 4)
        r = self.as_(self.rude).post(self.comments(self.other_post), {'content': 'reply', 'parent': mine.id})
        self.assertEqual(r.status_code, 400)

    def test_reactions_names_are_hidden_too(self):
        PostReaction.objects.create(post=self.other_post, user=self.rude)
        self.block()
        self.assertEqual(self.as_(self.owner).get(f'/api/community/posts/{self.other_post.id}/reactors/').data['count'], 0)

    def test_old_notifications_between_them_go(self):
        Notification.objects.create(user=self.owner, actor=self.rude, title='t', message='m', notification_type='community_comment')
        self.block()
        self.assertFalse(Notification.objects.filter(user=self.owner, actor=self.rude).exists())

    def test_my_list_and_unblocking(self):
        self.block()
        rows = self.as_(self.owner).get('/api/community/blocks/').json()
        self.assertEqual([r['name'] for r in rows], ['Rudy Test'])
        self.assertNotIn('br@x.com', str(rows))
        self.assertEqual(self.as_(self.rude).get('/api/community/blocks/').json(), [])
        self.assertEqual(self.as_(self.rude).delete(f"/api/community/blocks/{rows[0]['id']}/").status_code, 404)
        self.assertEqual(self.as_(self.owner).delete(f"/api/community/blocks/{rows[0]['id']}/").status_code, 204)
        self.assertIn(self.post.id, self.ids(self.rude))

    def test_blocking_twice_is_one_block(self):
        self.assertEqual(self.block().status_code, 201)
        self.assertEqual(self.block().status_code, 201)
        self.assertEqual(UserBlock.objects.count(), 1)

    def test_nobody_blocks_themselves_or_an_admin(self):
        admin = make_user('ba@x.com', 'Ada', role='lgu_admin')
        by_admin = CommunityComment.objects.create(post=self.post, author=admin, content='official')
        own = CommunityComment.objects.create(post=self.post, author=self.owner, content='own')
        self.assertEqual(self.block(comment=by_admin).status_code, 400)
        self.assertEqual(self.block(comment=own).status_code, 400)
        self.assertEqual(self.block(by=admin).status_code, 400)
        self.assertEqual(UserBlock.objects.count(), 0)

    def test_visitors_cannot_block(self):
        self.client.force_authenticate(None)
        self.assertIn(self.client.post(f'{self.comments(self.post)}{self.comment.id}/block/').status_code, (401, 403))

    def test_the_menu_is_told_who_can_be_blocked(self):
        row = self.as_(self.owner).get(self.comments(self.post)).json()[0]
        self.assertTrue(row['can_block'] and row['can_hide'] and row['can_delete'])
        self.assertFalse(self.as_(self.rude).get(self.comments(self.post)).json()[0]['can_block'])
