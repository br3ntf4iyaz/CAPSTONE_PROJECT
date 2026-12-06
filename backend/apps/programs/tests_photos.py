import io
import os
import shutil
import tempfile

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from PIL import Image
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.programs.models import ProgramPhoto, YouthProgram

MEDIA = tempfile.mkdtemp(prefix='lydop-program-photos-')


def picture(fmt='PNG', size=(160, 90), name=None):
    buffer = io.BytesIO()
    Image.new('RGB', size, (0, 56, 168)).save(buffer, fmt)
    ext = {'PNG': 'png', 'JPEG': 'jpg', 'WEBP': 'webp', 'GIF': 'gif'}[fmt]
    return SimpleUploadedFile(name or f'photo.{ext}', buffer.getvalue(), content_type=f'image/{ext}')


@override_settings(MEDIA_ROOT=MEDIA)
class ProgramPhotoTests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def setUp(self):
        for folder in ('program_photos', 'program_thumbnails'):
            shutil.rmtree(os.path.join(MEDIA, folder), ignore_errors=True)   # each test starts with an empty storage
        self.admin = User.objects.create_user(email='ad@t.local', password='x', role='lgu_admin')
        self.youth = User.objects.create_user(email='y@t.local', password='x', role='youth')
        self.program = YouthProgram.objects.create(title='Summit', description='d', category='governance', second_category='economic', status='ongoing',
                                                   submitter_type='youth_org', barangay='Barangay 2', objectives='Lead', is_featured=True, is_published=True)
        self.base = f'/api/programs/{self.program.pk}/'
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

    def files(self, folder):
        path = os.path.join(MEDIA, folder)
        return sorted(os.listdir(path)) if os.path.isdir(path) else []

    # ── a program without photos ───────────────────────────────────────────
    def test_a_program_needs_no_photo(self):
        d = self.detail()
        self.assertEqual((d['thumbnail_url'], d['photos']), (None, []))
        res = self.client.post('/api/programs/', {'title': 'New', 'description': 'd', 'category': 'health', 'status': 'upcoming'}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['photos'], [])

    # ── the cover ───────────────────────────────────────────────────────────
    def test_cover_is_set_replaced_and_removed_without_leaving_a_file(self):
        self.cover()
        self.assertTrue(self.detail()['thumbnail_url'].startswith('http'))
        self.assertEqual(len(self.files('program_thumbnails')), 1)
        self.cover(fmt='JPEG')
        self.assertEqual(len(self.files('program_thumbnails')), 1)   # the first file is gone from the storage
        self.assertEqual(self.client.delete(self.base + 'cover/').status_code, 204)
        self.assertEqual((self.detail()['thumbnail_url'], self.files('program_thumbnails')), (None, []))

    # ── additional photos ───────────────────────────────────────────────────
    def test_additional_photos_keep_the_order_set_by_the_admin(self):
        a, b, c = (self.add() for _ in range(3))
        self.assertEqual([p['id'] for p in self.detail()['photos']], [a['id'], b['id'], c['id']])
        self.assertIsNone(self.detail()['thumbnail_url'])   # an additional photo is never the cover by itself
        res = self.client.post(self.base + 'photos/reorder/', {'order': [c['id'], a['id'], b['id']]}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual([p['id'] for p in self.detail()['photos']], [c['id'], a['id'], b['id']])
        self.assertEqual(self.client.post(self.base + 'photos/reorder/', {'order': [a['id']]}, format='json').status_code, 400)

    def test_replace_keeps_the_place_and_delete_removes_only_that_photo(self):
        a, b = self.add(), self.add()
        res = self.client.patch(f'{self.base}photos/{a["id"]}/', {'image': picture('JPEG', name='n.jpg')}, format='multipart')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertIn('.jpg', res.data['photo']['url'])   # the answer names the new picture
        self.assertEqual([p['id'] for p in self.detail()['photos']], [a['id'], b['id']])
        self.assertEqual(len(self.files('program_photos')), 2)
        self.assertEqual(self.client.delete(f'{self.base}photos/{a["id"]}/').status_code, 204)
        self.assertEqual([p['id'] for p in self.detail()['photos']], [b['id']])
        self.assertEqual(len(self.files('program_photos')), 1)

    def test_a_program_has_at_most_twelve_additional_photos(self):
        for _ in range(12):
            self.add()
        res = self.client.post(self.base + 'photos/', {'image': picture()}, format='multipart')
        self.assertEqual(res.status_code, 400)
        self.assertIn('12', str(res.data))

    # ── choosing a photo as the cover, on purpose ─────────────────────────
    def test_making_a_photo_the_cover_keeps_the_old_cover_in_the_gallery(self):
        self.cover()
        extra = self.add()
        old_cover_url = self.detail()['thumbnail_url']
        res = self.client.patch(f'{self.base}photos/{extra["id"]}/', {'is_cover': 'true'}, format='multipart')
        self.assertEqual(res.status_code, 200, res.data)
        d = self.detail()
        self.assertEqual(d['thumbnail_url'], extra['url'])
        self.assertEqual([p['url'] for p in d['photos']], [old_cover_url])   # nothing was lost
        self.assertEqual(res.data['demoted']['url'], old_cover_url)
        self.assertEqual((len(self.files('program_thumbnails')) + len(self.files('program_photos'))), 2)   # no file copied or deleted

    def test_making_a_photo_the_cover_when_there_is_none(self):
        extra = self.add()
        res = self.client.patch(f'{self.base}photos/{extra["id"]}/', {'is_cover': 'true'}, format='multipart')
        self.assertEqual(res.status_code, 200, res.data)
        d = self.detail()
        self.assertEqual((d['thumbnail_url'], d['photos']), (extra['url'], []))
        # the file stays where it is; only its owner changed, so there is still exactly one file
        self.assertEqual(len(self.files('program_thumbnails')) + len(self.files('program_photos')), 1)

    # ── editing the program never touches the photos or the state ─────────
    def test_saving_the_program_keeps_every_photo_and_its_state(self):
        self.cover()
        extra = self.add()
        before = self.detail()
        res = self.client.patch(self.base, {'title': 'Summit II', 'description': 'Changed', 'objectives': 'New', 'barangay': 'Barangay 5', 'status': 'completed',
                                            'category': 'health', 'second_category': 'education', 'photos': [], 'thumbnail_url': None, 'thumbnail': None}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        d = self.detail()
        self.assertEqual((d['thumbnail_url'], [p['id'] for p in d['photos']]), (before['thumbnail_url'], [extra['id']]))
        self.assertEqual((len(self.files('program_thumbnails')), len(self.files('program_photos'))), (1, 1))

    def test_photo_changes_never_change_publication_status_or_relations(self):
        YouthProgram.objects.filter(pk=self.program.pk).update(is_published=True, is_featured=True)
        self.cover()
        extra = self.add()
        self.client.patch(f'{self.base}photos/{extra["id"]}/', {'is_cover': 'true'}, format='multipart')
        self.client.delete(self.base + 'cover/')
        p = YouthProgram.objects.get(pk=self.program.pk)
        self.assertEqual((p.is_published, p.is_featured, p.status, p.category, p.second_category, p.title, p.barangay, p.submitter_type),
                         (True, True, 'ongoing', 'governance', 'economic', 'Summit', 'Barangay 2', 'youth_org'))

    def test_the_old_way_of_sending_a_cover_with_the_program_still_works(self):
        res = self.client.patch(self.base, {'thumbnail': picture()}, format='multipart')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(self.detail()['thumbnail_url'])

    def test_deleting_a_program_leaves_no_photo_file_behind(self):
        self.add()
        self.add()
        self.client.delete(self.base)
        self.assertEqual(ProgramPhoto.objects.count(), 0)
        self.assertEqual(self.files('program_photos'), [])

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
        self.assertEqual(self.client.post(self.base + 'photos/', {}, format='multipart').status_code, 400)
        for ok in ('PNG', 'JPEG', 'WEBP'):
            self.assertEqual(post(picture(ok)).status_code, 201, ok)
        self.assertEqual(ProgramPhoto.objects.count(), 3)   # a refused upload leaves nothing

    def test_only_lydo_changes_photos_but_everyone_sees_published_ones(self):
        self.cover()
        extra = self.add()
        self.client.force_authenticate(self.youth)
        self.assertEqual(self.client.post(self.base + 'photos/', {'image': picture()}, format='multipart').status_code, 403)
        self.assertEqual(self.client.post(self.base + 'cover/', {'image': picture()}, format='multipart').status_code, 403)
        self.assertEqual(self.client.delete(f'{self.base}photos/{extra["id"]}/').status_code, 403)
        self.client.force_authenticate(None)
        public = self.client.get(self.base).data
        self.assertTrue(public['thumbnail_url'])
        self.assertEqual([p['id'] for p in public['photos']], [extra['id']])
        listing = self.client.get('/api/programs/').data
        rows = listing['results'] if isinstance(listing, dict) else listing
        self.assertTrue(rows[0]['thumbnail_url'])
        home = self.client.get('/api/programs/home/').data
        self.assertTrue(home[0]['thumbnail_url'])   # the program of a youth organization shows its cover on the homepage too
        self.assertEqual(self.client.get(self.base + 'photos/').status_code, 401)
