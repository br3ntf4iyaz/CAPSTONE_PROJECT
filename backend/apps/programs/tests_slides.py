import importlib
import shutil
import tempfile

from django.apps import apps as django_apps
from django.test import override_settings
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.programs.models import FeaturedSlide

MEDIA = tempfile.mkdtemp(prefix='lydop-slides-')
seed = importlib.import_module('apps.programs.migrations.0016_seed_activity_slides')


@override_settings(MEDIA_ROOT=MEDIA)
class ActivitySlideTests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def setUp(self):
        self.admin = User.objects.create_user(email='ad@t.local', password='x', role='lgu_admin')
        self.youth = User.objects.create_user(email='y@t.local', password='x', role='youth')

    def test_the_five_activities_become_slides_with_their_pictures_and_stories(self):
        self.assertEqual(FeaturedSlide.objects.count(), 0)   # the tests start with none
        seed.create_slides(django_apps)
        slides = list(FeaturedSlide.objects.order_by('order'))
        self.assertEqual(len(slides), 5)
        self.assertEqual(slides[0].title, 'Barangay-Level Youth Training & Orientation')
        self.assertIn('\u2014', slides[2].title)
        for s in slides:
            self.assertTrue(s.image and s.body.strip() and s.organizer and s.is_active, s.title)
            self.assertTrue(s.image.storage.exists(s.image.name), s.title)
        self.assertEqual([s.tag_type for s in slides], ['lydo_program', 'sk_activity', 'community_event', 'lydo_assembly', 'lydo_assembly'])

    def test_it_never_adds_to_slides_that_lydo_made_itself(self):
        FeaturedSlide.objects.create(title='Mine', description='d', organizer='o')
        seed.create_slides(django_apps)
        self.assertEqual(list(FeaturedSlide.objects.values_list('title', flat=True)), ['Mine'])

    def test_running_it_twice_does_not_make_ten(self):
        seed.create_slides(django_apps)
        seed.create_slides(django_apps)
        self.assertEqual(FeaturedSlide.objects.count(), 5)

    def test_the_health_advocacy_campaign_is_added_once_and_never_to_a_missing_picture(self):
        hppac = importlib.import_module('apps.programs.migrations.0017_seed_hppac_slide')
        hppac.create_slide(django_apps)
        hppac.create_slide(django_apps)
        slide = FeaturedSlide.objects.get()
        self.assertTrue(slide.title.startswith('Healthy Public Policy Advocacy Campaign'))
        self.assertTrue(slide.image.storage.exists(slide.image.name) and 'Agosto 30' in slide.body and slide.is_active)

    def test_the_calabarzon_summit_is_added_once_with_its_picture_and_plain_text(self):
        summit = importlib.import_module('apps.programs.migrations.0018_seed_calabarzon_summit_slide')
        summit.create_slide(django_apps)
        summit.create_slide(django_apps)
        slide = FeaturedSlide.objects.get()
        self.assertTrue(slide.image.storage.exists(slide.image.name) and slide.is_active)
        self.assertIn('Master of Ceremony', slide.body)
        self.assertNotIn('http', slide.body)
        self.assertTrue(all(ord(c) < 0x2000 for c in slide.body))   # no emoji or styled letters

    def test_the_congratulations_to_dll_is_added_once_with_its_picture_and_plain_text(self):
        dll = importlib.import_module('apps.programs.migrations.0021_seed_dll_social_workers_slide')
        dll.create_slide(django_apps)
        dll.create_slide(django_apps)
        slide = FeaturedSlide.objects.get()
        self.assertTrue(slide.image.storage.exists(slide.image.name) and slide.is_active)
        self.assertIn('Padayon, DLL!', slide.body)
        self.assertNotIn('http', slide.body)

    def test_the_two_slides_that_moved_to_events_are_removed_with_their_pictures_and_no_other_slide(self):
        removal = importlib.import_module('apps.programs.migrations.0023_remove_moved_event_slides')
        importlib.import_module('apps.programs.migrations.0017_seed_hppac_slide').create_slide(django_apps)
        importlib.import_module('apps.programs.migrations.0018_seed_calabarzon_summit_slide').create_slide(django_apps)
        mine = FeaturedSlide.objects.create(title='Mine', description='d', organizer='o')
        moved = list(FeaturedSlide.objects.exclude(pk=mine.pk))
        self.assertEqual(len(moved), 2)
        storage, files = moved[0].image.storage, [s.image.name for s in moved]
        self.assertTrue(all(storage.exists(f) for f in files))
        removal.remove_slides(django_apps)
        removal.remove_slides(django_apps)   # again: nothing left, nothing breaks
        self.assertEqual(list(FeaturedSlide.objects.values_list('title', flat=True)), ['Mine'])
        self.assertFalse(any(storage.exists(f) for f in files))

    def test_everyone_reads_active_slides_with_their_story_and_one_slide_by_id(self):
        seed.create_slides(django_apps)
        hidden = FeaturedSlide.objects.create(title='Draft', description='d', organizer='o', is_active=False)
        rows = self.client.get('/api/programs/slides/').data
        rows = rows['results'] if isinstance(rows, dict) else rows
        self.assertEqual(len(rows), 5)
        self.assertTrue(rows[0]['body'] and rows[0]['image_url'].startswith('http'))
        one = self.client.get(f'/api/programs/slides/{rows[1]["id"]}/')
        self.assertEqual((one.status_code, one.data['title']), (200, 'Heritage & Cultural Immersion Tour'))
        self.assertEqual(self.client.get(f'/api/programs/slides/{hidden.pk}/').status_code, 404)   # a draft is not public

    def test_lydo_can_write_the_story_of_a_slide(self):
        slide = FeaturedSlide.objects.create(title='T', description='short', organizer='o')
        self.client.force_authenticate(self.youth)
        self.assertEqual(self.client.patch(f'/api/programs/slides/{slide.pk}/', {'body': 'x'}, format='json').status_code, 403)
        self.client.force_authenticate(self.admin)
        res = self.client.patch(f'/api/programs/slides/{slide.pk}/', {'body': 'The full story.\n\nSecond paragraph.'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(self.client.get(f'/api/programs/slides/{slide.pk}/').data['body'], 'The full story.\n\nSecond paragraph.')
