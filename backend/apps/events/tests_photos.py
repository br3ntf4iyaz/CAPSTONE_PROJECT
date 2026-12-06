import io
import os
import shutil
import tempfile
from datetime import timedelta

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.events.models import Event, EventPhoto, EventRegistration

MEDIA = tempfile.mkdtemp(prefix='lydop-event-photos-')


def picture(fmt='PNG', size=(160, 90), name=None):
    buffer = io.BytesIO()
    Image.new('RGB', size, (0, 56, 168)).save(buffer, fmt)
    ext = {'PNG': 'png', 'JPEG': 'jpg', 'WEBP': 'webp', 'GIF': 'gif'}[fmt]
    return SimpleUploadedFile(name or f'photo.{ext}', buffer.getvalue(), content_type=f'image/{ext}')


@override_settings(MEDIA_ROOT=MEDIA)
class EventPhotoTests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def setUp(self):
        shutil.rmtree(os.path.join(MEDIA, 'events'), ignore_errors=True)   # each test starts with an empty storage
        self.admin = User.objects.create_user(email='ad@t.local', password='x', role='lgu_admin')
        self.youth = User.objects.create_user(email='y@t.local', password='x', role='youth')
        start = timezone.now() + timedelta(days=5)
        self.event = Event.objects.create(title='Summit', description='d', event_type='town_hall', location='Plaza', capacity=50,
                                          start_datetime=start, end_datetime=start + timedelta(hours=4), is_published=True, is_featured=True, requires_approval=True)
        self.reg = EventRegistration.objects.create(event=self.event, user=self.youth, status='approved', reg_full_name='Yuri Tmp', reg_age=20, reg_barangay='Cotta', reg_gender='Male')
        self.base = f'/api/events/{self.event.pk}/'
        self.client.force_authenticate(self.admin)

    def cover(self, **kw):
        res = self.client.post(self.base + 'cover/', {'image': picture(**kw)}, format='multipart')
        self.assertEqual(res.status_code, 201, res.data)
        return res.data

    def add(self, **kw):
        res = self.client.post(self.base + 'photos/', {'image': picture(**kw)}, format='multipart')
        self.assertEqual(res.status_code, 201, res.data)
        return res.data

    def detail(self):
        return self.client.get(self.base).data

    def files(self):
        path = os.path.join(MEDIA, 'events')
        total = []
        for folder in ('thumbnails', 'photos'):
            sub = os.path.join(path, folder)
            total += sorted(os.listdir(sub)) if os.path.isdir(sub) else []
        return total

    def untouched(self):
        e = Event.objects.get(pk=self.event.pk)
        self.assertEqual((e.title, e.event_type, e.location, e.capacity, e.is_published, e.is_featured, e.requires_approval, e.start_datetime, e.end_datetime),
                         ('Summit', 'town_hall', 'Plaza', 50, True, True, True, self.event.start_datetime, self.event.end_datetime))
        r = EventRegistration.objects.get(pk=self.reg.pk)
        self.assertEqual((r.user_id, r.status, r.reg_full_name, r.reg_age, r.reg_barangay, EventRegistration.objects.count()), (self.youth.pk, 'approved', 'Yuri Tmp', 20, 'Cotta', 1))

    # ── an event without photos ────────────────────────────────────────────
    def test_an_event_needs_no_photo(self):
        d = self.detail()
        self.assertEqual((d['thumbnail'], d['photos']), (None, []))
        start = timezone.now() + timedelta(days=9)
        res = self.client.post('/api/events/', {'title': 'No photos', 'description': 'd', 'event_type': 'workshop', 'start_datetime': start.isoformat(),
                                                'end_datetime': (start + timedelta(hours=2)).isoformat(), 'is_published': True}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual((res.data['photos'], res.data['is_published']), ([], True))

    # ── the cover and the gallery ──────────────────────────────────────────
    def test_cover_is_set_replaced_and_removed_without_leaving_a_file(self):
        self.cover()
        self.assertTrue(self.detail()['thumbnail'].startswith('http'))
        self.assertEqual(len(self.files()), 1)
        self.cover(fmt='JPEG')
        self.assertEqual(len(self.files()), 1)
        self.assertEqual(self.client.delete(self.base + 'cover/').status_code, 204)
        self.assertEqual((self.detail()['thumbnail'], self.files()), (None, []))

    def test_additional_photos_keep_the_order_and_are_never_the_cover_by_themselves(self):
        a, b, c = (self.add() for _ in range(3))
        self.assertIsNone(self.detail()['thumbnail'])
        self.assertEqual([p['id'] for p in self.detail()['photos']], [a['id'], b['id'], c['id']])
        self.assertEqual(self.client.post(self.base + 'photos/reorder/', {'order': [c['id'], a['id'], b['id']]}, format='json').status_code, 200)
        self.assertEqual([p['id'] for p in self.detail()['photos']], [c['id'], a['id'], b['id']])
        self.assertEqual(self.client.post(self.base + 'photos/reorder/', {'order': [a['id']]}, format='json').status_code, 400)

    def test_replace_and_delete_touch_only_that_photo(self):
        a, b = self.add(), self.add()
        res = self.client.patch(f'{self.base}photos/{a["id"]}/', {'image': picture('JPEG', name='n.jpg')}, format='multipart')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertIn('.jpg', res.data['photo']['url'])
        self.assertEqual([p['id'] for p in self.detail()['photos']], [a['id'], b['id']])
        self.assertEqual(len(self.files()), 2)
        self.assertEqual(self.client.delete(f'{self.base}photos/{a["id"]}/').status_code, 204)
        self.assertEqual(([p['id'] for p in self.detail()['photos']], len(self.files())), ([b['id']], 1))

    def test_an_event_has_at_most_twelve_additional_photos(self):
        for _ in range(12):
            self.add()
        res = self.client.post(self.base + 'photos/', {'image': picture()}, format='multipart')
        self.assertEqual(res.status_code, 400)
        self.assertIn('12', str(res.data))

    def test_choosing_a_photo_as_the_cover_keeps_the_old_cover_in_the_gallery(self):
        self.cover()
        extra = self.add()
        old = self.detail()['thumbnail']
        res = self.client.patch(f'{self.base}photos/{extra["id"]}/', {'is_cover': 'true'}, format='multipart')
        self.assertEqual(res.status_code, 200, res.data)
        d = self.detail()
        self.assertEqual((d['thumbnail'], [p['url'] for p in d['photos']]), (extra['url'], [old]))
        self.assertEqual(len(self.files()), 2)

    # ── editing the event never touches the photos; photos never touch the event ──
    def test_saving_the_event_keeps_every_photo(self):
        self.cover()
        extra = self.add()
        before = self.detail()['thumbnail']
        res = self.client.patch(self.base, {'title': 'Summit II', 'description': 'Changed', 'location': 'Hall', 'capacity': 80, 'is_featured': False,
                                            'photos': [], 'thumbnail': None}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        d = self.detail()
        self.assertEqual((d['thumbnail'], [p['id'] for p in d['photos']], d['title'], d['capacity']), (before, [extra['id']], 'Summit II', 80))
        self.assertEqual(len(self.files()), 2)

    def test_photo_changes_never_change_the_event_or_its_registrations(self):
        self.cover()
        extra = self.add()
        self.client.patch(f'{self.base}photos/{extra["id"]}/', {'is_cover': 'true'}, format='multipart')
        self.client.post(self.base + 'photos/', {'image': picture()}, format='multipart')
        self.client.delete(self.base + 'cover/')
        self.untouched()

    def test_photos_of_a_finished_event_can_still_be_updated(self):
        past = timezone.now() - timedelta(days=3)
        Event.objects.filter(pk=self.event.pk).update(start_datetime=past - timedelta(hours=4), end_datetime=past)
        self.event.refresh_from_db()
        self.cover()
        self.add()
        self.assertEqual(len(self.detail()['photos']), 1)
        self.assertTrue(Event.objects.get(pk=self.event.pk).is_published)   # still published: nothing had to be unpublished

    def test_the_old_way_of_sending_a_cover_with_the_event_still_works(self):
        res = self.client.patch(self.base, {'thumbnail': picture()}, format='multipart')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(self.detail()['thumbnail'])

    def test_deleting_an_event_leaves_no_photo_file_behind(self):
        self.add()
        self.add()
        Event.objects.filter(pk=self.event.pk).delete()
        self.assertEqual((EventPhoto.objects.count(), self.files()), (0, []))

    # ── what is refused ─────────────────────────────────────────────────────
    def test_only_real_jpg_png_and_webp_pictures_up_to_5_mb(self):
        def post(file, where='photos/'):
            return self.client.post(self.base + where, {'image': file}, format='multipart')
        self.assertEqual(post(SimpleUploadedFile('x.png', b'not a picture', content_type='image/png')).status_code, 400)
        self.assertEqual(post(picture('GIF')).status_code, 400)
        self.assertEqual(post(SimpleUploadedFile('x.txt', b'text', content_type='text/plain'), 'cover/').status_code, 400)
        big = SimpleUploadedFile('big.png', picture().read() + b'\0' * (5 * 1024 * 1024 + 1), content_type='image/png')
        res = post(big)
        self.assertEqual(res.status_code, 400)
        self.assertIn('5 MB', str(res.data))
        for ok in ('PNG', 'JPEG', 'WEBP'):
            self.assertEqual(post(picture(ok)).status_code, 201, ok)
        self.assertEqual(EventPhoto.objects.count(), 3)

    def test_only_lydo_changes_photos_but_everyone_sees_published_ones(self):
        self.cover()
        extra = self.add()
        self.client.force_authenticate(self.youth)
        self.assertEqual(self.client.post(self.base + 'photos/', {'image': picture()}, format='multipart').status_code, 403)
        self.assertEqual(self.client.post(self.base + 'cover/', {'image': picture()}, format='multipart').status_code, 403)
        self.assertEqual(self.client.delete(f'{self.base}photos/{extra["id"]}/').status_code, 403)
        public = self.client.get(self.base).data
        self.assertEqual(([p['id'] for p in public['photos']], bool(public['thumbnail'])), ([extra['id']], True))
        listing = self.client.get('/api/events/').data
        rows = listing['results'] if isinstance(listing, dict) else listing
        self.assertEqual(([p['id'] for p in rows[0]['photos']], bool(rows[0]['thumbnail'])), ([extra['id']], True))
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(self.base + 'photos/').status_code, 401)
        self.assertEqual(self.client.get('/api/events/?is_featured=true').data['results'][0]['photos'][0]['id'], extra['id'])   # a featured event reuses its own photos
