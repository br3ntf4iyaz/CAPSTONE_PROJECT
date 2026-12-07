import json
import os
import shutil
import tempfile
from datetime import timedelta

from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import User
from apps.events.models import Event

MEDIA = tempfile.mkdtemp(prefix='lydop-cache-')


def make_event(title):
    start = timezone.now() + timedelta(days=3)
    return Event.objects.create(title=title, description='d', event_type='other', start_datetime=start, end_datetime=start + timedelta(hours=2), is_published=True)


@override_settings(PUBLIC_CACHE_SECONDS=60)
class PublicReadCacheTests(APITestCase):
    def setUp(self):
        cache.clear()

    def titles(self, client=None):
        data = json.loads((client or self.client).get('/api/events/').content)   # a kept answer is plain text, not a DRF response
        return [e['title'] for e in (data['results'] if isinstance(data, dict) else data)]

    def test_a_visitor_reading_a_public_list_twice_is_answered_once_by_the_server(self):
        make_event('First')
        self.assertEqual(self.client.get('/api/events/')['X-Public-Cache'], 'miss')
        make_event('Second')
        res = self.client.get('/api/events/')
        self.assertEqual(res['X-Public-Cache'], 'hit')
        self.assertEqual(self.titles(), ['First'])          # kept for a minute: the new one is not there yet
        cache.clear()
        self.assertEqual(sorted(self.titles()), ['First', 'Second'])   # and it is there when the minute is over

    def test_a_signed_in_person_always_gets_the_live_answer(self):
        make_event('First')
        self.titles()
        admin = User.objects.create_user(email='ad@t.local', password='x', role='lgu_admin')
        make_event('Second')
        self.client.credentials(HTTP_AUTHORIZATION='Bearer ' + str(RefreshToken.for_user(admin).access_token))   # what the site sends when someone is signed in
        self.assertEqual(sorted(self.titles()), ['First', 'Second'])
        self.assertNotIn('X-Public-Cache', self.client.get('/api/events/'))

    def test_the_query_is_part_of_what_is_kept(self):
        make_event('First')
        self.client.get('/api/events/?upcoming=1')
        self.assertEqual(self.client.get('/api/events/')['X-Public-Cache'], 'miss')
        self.assertEqual(self.client.get('/api/events/?upcoming=1')['X-Public-Cache'], 'hit')

    def test_only_a_public_read_that_succeeded_is_kept(self):
        self.assertNotIn('X-Public-Cache', self.client.get('/api/auth/me/'))                  # not a public list (and not signed in)
        self.assertNotIn('X-Public-Cache', self.client.post('/api/events/', {}, format='json'))   # a write
        self.assertNotIn('X-Public-Cache', self.client.get('/api/events/999999/'))            # a 404 is not kept
        self.assertEqual(self.client.get('/api/events/999999/').status_code, 404)

    @override_settings(PUBLIC_CACHE_SECONDS=0)
    def test_it_can_be_switched_off(self):
        make_event('First')
        self.assertNotIn('X-Public-Cache', self.client.get('/api/events/'))


@override_settings(MEDIA_ROOT=MEDIA)
class MediaCacheTests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def test_a_picture_may_be_kept_by_the_browser_for_a_day(self):
        os.makedirs(os.path.join(MEDIA, 'events'), exist_ok=True)
        with open(os.path.join(MEDIA, 'events', 'p.txt'), 'wb') as f:
            f.write(b'x')
        from django.test import Client
        res = Client().get('/media/events/p.txt')
        self.assertEqual(res.status_code, 200)
        self.assertIn('max-age=86400', res['Cache-Control'])
        self.assertEqual(Client().get('/media/events/missing.txt').status_code, 404)
        self.assertEqual(Client().get('/media/verification/id.jpg').status_code, 404)   # the sensitive folders are still closed
