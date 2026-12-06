import importlib
import shutil
import tempfile

from django.apps import apps as django_apps
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.events.models import Event

MEDIA = tempfile.mkdtemp(prefix='lydop-seed-events-')
gawad = importlib.import_module('apps.events.migrations.0010_seed_gawad_suhay_event')
peer = importlib.import_module('apps.events.migrations.0011_seed_peer_advocates_event')
anino = importlib.import_module('apps.events.migrations.0012_seed_anino_ng_suob_event')
linggo = importlib.import_module('apps.events.migrations.0013_seed_linggo_ng_kabataan_contests_event')
hppac = importlib.import_module('apps.events.migrations.0014_seed_hppac_event')
summit = importlib.import_module('apps.events.migrations.0015_seed_calabarzon_summit_event')


@override_settings(MEDIA_ROOT=MEDIA)
class GawadSuhayEventTests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def test_it_is_a_published_finished_event_with_a_cover_and_two_photos(self):
        gawad.create_event(django_apps)
        e = Event.objects.get()
        self.assertTrue(e.is_published and e.is_active and not e.requires_approval and e.end_datetime < timezone.now())
        self.assertEqual(e.start_datetime.astimezone(gawad.MANILA).date().isoformat(), '2026-11-25')
        self.assertTrue(e.thumbnail and e.thumbnail.storage.exists(e.thumbnail.name))
        photos = list(e.photos.all())
        self.assertEqual([x.order for x in photos], [0, 1])
        self.assertTrue(all(x.image.storage.exists(x.image.name) for x in photos))

    def test_the_text_is_plain_and_it_is_added_only_once(self):
        gawad.create_event(django_apps)
        gawad.create_event(django_apps)
        e = Event.objects.get()
        self.assertIn('Plaque of Recognition', e.description)
        self.assertNotIn('http', e.description)
        self.assertTrue(all(ord(c) < 0x2000 for c in e.description))   # no styled letters

    def test_everyone_sees_it_in_the_public_list_and_detail(self):
        gawad.create_event(django_apps)
        rows = self.client.get('/api/events/').data
        rows = rows['results'] if isinstance(rows, dict) else rows
        self.assertEqual(len(rows), 1)
        upcoming = self.client.get('/api/events/?upcoming=1').data
        self.assertEqual(len(upcoming['results'] if isinstance(upcoming, dict) else upcoming), 0)   # it is a past event, never an upcoming one
        one = self.client.get(f'/api/events/{rows[0]["id"]}/')
        self.assertEqual((one.status_code, len(one.data['photos'])), (200, 2))


@override_settings(MEDIA_ROOT=MEDIA)
class PeerAdvocatesEventTests(APITestCase):
    def test_it_is_a_finished_published_training_with_a_cover_and_three_photos(self):
        peer.create_event(django_apps)
        peer.create_event(django_apps)
        e = Event.objects.get()
        self.assertEqual((e.event_type, e.is_published, e.requires_approval), ('training', True, False))
        self.assertTrue(e.end_datetime < timezone.now())
        self.assertEqual(e.start_datetime.astimezone(peer.MANILA).date().isoformat(), '2026-11-04')
        self.assertTrue(e.thumbnail and e.thumbnail.storage.exists(e.thumbnail.name))
        self.assertEqual(e.photos.count(), 3)
        self.assertNotIn('http', e.description)

@override_settings(MEDIA_ROOT=MEDIA)
class AninoNgSuobEventTests(APITestCase):
    def test_it_is_a_finished_published_event_over_four_days_with_a_cover_and_twelve_photos(self):
        anino.create_event(django_apps)
        anino.create_event(django_apps)
        e = Event.objects.get()
        self.assertEqual((e.is_published, e.requires_approval), (True, False))
        self.assertTrue(e.end_datetime < timezone.now())
        self.assertEqual((e.start_datetime.astimezone(anino.MANILA).date().isoformat(), e.end_datetime.astimezone(anino.MANILA).date().isoformat()), ('2026-10-22', '2026-10-25'))
        self.assertTrue(e.thumbnail and e.thumbnail.storage.exists(e.thumbnail.name))
        photos = list(e.photos.all())
        self.assertEqual([x.order for x in photos], list(range(12)))
        self.assertTrue(all(x.image.storage.exists(x.image.name) for x in photos))

    def test_the_text_is_plain_and_has_no_ticket_link_or_promo_code(self):
        anino.create_event(django_apps)
        e = Event.objects.get()
        self.assertNotIn('http', e.description)
        self.assertNotIn('RICKAM', e.description)
        self.assertNotIn('tickets', e.description.lower())
        self.assertTrue(all(ord(c) < 0x2000 for c in e.description))   # no emoji or styled letters

@override_settings(MEDIA_ROOT=MEDIA)
class LinggoNgKabataanContestsEventTests(APITestCase):
    def test_it_is_a_finished_published_event_on_the_8th_of_september_with_a_cover_and_five_photos(self):
        linggo.create_event(django_apps)
        linggo.create_event(django_apps)
        e = Event.objects.get()
        self.assertEqual((e.is_published, e.requires_approval), (True, False))
        self.assertTrue(e.end_datetime < timezone.now())
        self.assertEqual(e.start_datetime.astimezone(linggo.MANILA).date().isoformat(), '2026-09-08')
        self.assertTrue(e.thumbnail and e.thumbnail.storage.exists(e.thumbnail.name))
        self.assertEqual([x.order for x in e.photos.all()], [0, 1, 2, 3, 4])
        self.assertNotIn('LOOK', e.description)
        self.assertNotIn('http', e.description)
        self.assertTrue(all(ord(c) < 0x2200 for c in e.description))   # no emoji or styled letters

@override_settings(MEDIA_ROOT=MEDIA)
class MovedSlidesEventsTests(APITestCase):
    def check(self, module, day, photos):
        module.create_event(django_apps)
        module.create_event(django_apps)
        e = Event.objects.get()
        self.assertEqual((e.is_published, e.requires_approval), (True, False))
        self.assertTrue(e.end_datetime < timezone.now())
        self.assertEqual(e.start_datetime.astimezone(module.MANILA).date().isoformat(), day)
        self.assertTrue(e.thumbnail and e.thumbnail.storage.exists(e.thumbnail.name))
        self.assertEqual(e.photos.count(), photos)
        self.assertTrue(all(x.image.storage.exists(x.image.name) for x in e.photos.all()))
        self.assertNotIn('http', e.description)
        self.assertTrue(all(ord(c) < 0x2200 for c in e.description))   # no emoji or styled letters

    def test_the_health_advocacy_campaign_is_a_past_event_with_nine_photos(self):
        self.check(hppac, '2025-08-30', 8)   # the cover and eight more

    def test_the_calabarzon_summit_is_a_past_event_with_thirteen_photos(self):
        self.check(summit, '2026-11-29', 12)   # the cover and twelve more