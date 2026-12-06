import importlib
import shutil
import tempfile

from django.apps import apps as django_apps
from django.test import override_settings
from rest_framework.test import APITestCase

from apps.programs.models import YouthProgram

MEDIA = tempfile.mkdtemp(prefix='lydop-seed-programs-')
bonifacio = importlib.import_module('apps.programs.migrations.0019_seed_bonifacio_day_program')
dapc = importlib.import_module('apps.programs.migrations.0020_seed_dapc_week_program')
peer = importlib.import_module('apps.programs.migrations.0022_seed_peer_support_program')


@override_settings(MEDIA_ROOT=MEDIA)
class BonifacioDayProgramTests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def test_it_is_a_completed_published_program_with_a_cover_and_three_photos(self):
        bonifacio.create_program(django_apps)
        p = YouthProgram.objects.get()
        self.assertEqual((p.status, p.category, p.is_published, str(p.start_date), p.source), ('completed', 'active_citizenship', True, '2026-11-30', 'lydo'))
        self.assertTrue(p.thumbnail and p.thumbnail.storage.exists(p.thumbnail.name))
        photos = list(p.photos.all())
        self.assertEqual([x.order for x in photos], [0, 1, 2])
        self.assertTrue(all(x.image.storage.exists(x.image.name) for x in photos))

    def test_the_text_is_plain_and_it_is_added_only_once(self):
        bonifacio.create_program(django_apps)
        bonifacio.create_program(django_apps)
        p = YouthProgram.objects.get()
        self.assertIn('Master of Ceremonies', p.description)
        self.assertNotIn('http', p.description)
        self.assertTrue(all(ord(c) < 0x2200 for c in p.description))   # no emoji or styled letters

    def test_everyone_sees_it_in_the_public_list_and_detail(self):
        bonifacio.create_program(django_apps)
        rows = self.client.get('/api/programs/?status=completed').data
        rows = rows['results'] if isinstance(rows, dict) else rows
        self.assertEqual(len(rows), 1)
        one = self.client.get(f'/api/programs/{rows[0]["id"]}/')
        self.assertEqual((one.status_code, len(one.data['photos'])), (200, 3))


@override_settings(MEDIA_ROOT=MEDIA)
class DapcWeekProgramTests(APITestCase):
    def test_it_is_a_completed_health_program_with_its_poster_as_the_cover_and_no_made_up_dates(self):
        dapc.create_program(django_apps)
        dapc.create_program(django_apps)
        p = YouthProgram.objects.get()
        self.assertEqual((p.status, p.category, p.is_published, p.start_date, p.end_date), ('completed', 'health', True, None, None))
        self.assertTrue(p.thumbnail and p.thumbnail.storage.exists(p.thumbnail.name))
        self.assertIn('Lucenahin', p.description)
        self.assertNotIn('http', p.description)
        self.assertTrue(all(ord(c) < 0x2200 for c in p.description))   # no emoji or styled letters

@override_settings(MEDIA_ROOT=MEDIA)
class PeerSupportProgramTests(APITestCase):
    def test_it_is_an_ongoing_health_program_with_a_cover_and_five_photos_and_no_end_date(self):
        peer.create_program(django_apps)
        peer.create_program(django_apps)
        p = YouthProgram.objects.get()
        self.assertEqual((p.status, p.category, p.is_published, str(p.start_date), p.end_date), ('ongoing', 'health', True, '2026-11-04', None))
        self.assertTrue(p.thumbnail and p.thumbnail.storage.exists(p.thumbnail.name))
        self.assertEqual([x.order for x in p.photos.all()], [0, 1, 2, 3, 4])
        self.assertNotIn('http', p.description)
        self.assertTrue(all(ord(c) < 0x2200 for c in p.description))   # no emoji or styled letters