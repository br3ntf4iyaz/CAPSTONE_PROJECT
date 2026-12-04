from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.community.models import CommunityPost
from apps.events.models import FeaturedPost

HOME = '/api/events/featured-posts/home/'


class FeaturedOnTheHomepageTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(email='ad@t.local', password='x', role='lgu_admin', first_name='Ana', last_name='Admin')
        self.youth = User.objects.create_user(email='y@t.local', password='x', role='youth', first_name='Mark', last_name='Youth')
        FeaturedPost.objects.create(title='LYDO news', content='Body', is_published=True, created_by=self.admin)
        FeaturedPost.objects.create(title='Hidden draft', content='Body', is_published=False)
        self.post = CommunityPost.objects.create(author=self.youth, content='Our clean-up was a success\nMore words', visibility='public')
        self.private = CommunityPost.objects.create(author=self.youth, content='Secret', visibility='sk')

    def titles(self):
        self.client.force_authenticate(None)
        return sorted(i['title'] for i in self.client.get(HOME).data)

    def feature(self, user, post):
        self.client.force_authenticate(user)
        return self.client.post(f'/api/community/posts/{post.pk}/feature/')

    def test_lydo_features_and_unfeatures_a_public_post(self):
        self.assertEqual(self.titles(), ['LYDO news'])
        self.assertEqual(self.feature(self.admin, self.post).data, {'is_featured': True})
        self.assertEqual(self.titles(), ['LYDO news', 'Our clean-up was a success'])
        row = next(i for i in self.client.get(HOME).data if i['kind'] == 'community')
        self.assertEqual((row['author'], row['link']), ('Mark Youth', f'/community?post={self.post.pk}'))
        self.feature(self.admin, self.post)
        self.assertEqual(self.titles(), ['LYDO news'])

    def test_what_is_not_public_or_is_gone_never_shows(self):
        self.assertEqual(self.feature(self.admin, self.private).status_code, 400)
        self.feature(self.admin, self.post)
        CommunityPost.objects.filter(pk=self.post.pk).update(visibility='sk')
        self.assertEqual(self.titles(), ['LYDO news'])
        CommunityPost.objects.filter(pk=self.post.pk).update(visibility='public')
        self.post.delete()
        self.assertEqual(self.titles(), ['LYDO news'])

    def test_only_lydo_may_feature(self):
        self.assertEqual(self.feature(self.youth, self.post).status_code, 403)
