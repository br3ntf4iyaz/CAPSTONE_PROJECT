import io
import os
import shutil
import tempfile

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from PIL import Image
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.jobs.models import JobOpportunity, JobPhoto

MEDIA = tempfile.mkdtemp(prefix='lydop-job-photos-')


def picture(fmt='PNG', size=(160, 90), name=None):
    buffer = io.BytesIO()
    Image.new('RGB', size, (0, 56, 168)).save(buffer, fmt)
    ext = {'PNG': 'png', 'JPEG': 'jpg', 'WEBP': 'webp', 'GIF': 'gif'}[fmt]
    return SimpleUploadedFile(name or f'photo.{ext}', buffer.getvalue(), content_type=f'image/{ext}')


@override_settings(MEDIA_ROOT=MEDIA)
class JobPhotoTests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def setUp(self):
        shutil.rmtree(os.path.join(MEDIA, 'job_photos'), ignore_errors=True)   # each test starts with an empty storage (the database is rolled back, files are not)
        self.admin = User.objects.create_user(email='ad@t.local', password='x', role='lgu_admin')
        self.youth = User.objects.create_user(email='y@t.local', password='x', role='youth')
        self.job = JobOpportunity.objects.create(title='Aide', company_or_org='City Hall', location='Lucena', job_type='full_time', industry='government', description='d')
        self.base = f'/api/jobs/{self.job.pk}/photos/'
        self.client.force_authenticate(self.admin)

    def add(self, kind='additional', **kw):
        res = self.client.post(self.base, {'image': picture(**kw), 'kind': kind}, format='multipart')
        self.assertEqual(res.status_code, 201, res.data)
        return res.data

    def detail(self):
        return self.client.get(f'/api/jobs/{self.job.pk}/').data

    def files(self):
        folder = os.path.join(MEDIA, 'job_photos')
        return sorted(os.listdir(folder)) if os.path.isdir(folder) else []

    # ── a job without photos ────────────────────────────────────────────────
    def test_a_job_needs_no_photo(self):
        d = self.detail()
        self.assertEqual((d['cover'], d['cover_url'], d['photos']), (None, None, []))
        res = self.client.post('/api/jobs/', {'title': 'New', 'company_or_org': 'Org', 'location': 'Lucena', 'job_type': 'contract', 'industry': 'tech', 'description': 'd'}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['photos'], [])

    # ── cover and additional photos ────────────────────────────────────────
    def test_the_cover_is_one_and_a_new_cover_replaces_it_without_leaving_a_file(self):
        first = self.add('cover')
        self.assertTrue(first['is_cover'])
        self.assertEqual(len(self.files()), 1)
        second = self.add('cover', fmt='JPEG')
        self.assertEqual(JobPhoto.objects.filter(job=self.job, is_cover=True).count(), 1)
        self.assertEqual(self.detail()['cover']['id'], second['id'])
        self.assertEqual(len(self.files()), 1)   # the first picture is gone from the storage too

    def test_additional_photos_are_not_the_cover_and_keep_their_order(self):
        a, b, c = (self.add() for _ in range(3))
        d = self.detail()
        self.assertIsNone(d['cover'])
        self.assertEqual([p['id'] for p in d['photos']], [a['id'], b['id'], c['id']])
        res = self.client.post(self.base + 'reorder/', {'order': [c['id'], a['id'], b['id']]}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual([p['id'] for p in self.detail()['photos']], [c['id'], a['id'], b['id']])
        # every additional photo must be named once
        self.assertEqual(self.client.post(self.base + 'reorder/', {'order': [c['id']]}, format='json').status_code, 400)

    def test_an_additional_photo_is_only_the_cover_when_the_admin_chooses_it(self):
        cover = self.add('cover')
        extra = self.add()
        res = self.client.patch(f'{self.base}{extra["id"]}/', {'is_cover': 'true'}, format='multipart')
        self.assertEqual(res.status_code, 200, res.data)
        d = self.detail()
        self.assertEqual(d['cover']['id'], extra['id'])
        self.assertEqual([p['id'] for p in d['photos']], [cover['id']])   # the old cover is kept, as an additional photo
        self.assertEqual(JobPhoto.objects.filter(job=self.job).count(), 2)
        self.assertEqual(self.client.patch(f'{self.base}{extra["id"]}/', {'is_cover': 'false'}, format='multipart').status_code, 400)

    def test_replace_keeps_the_place_and_removes_the_old_file(self):
        a, b = self.add(), self.add()
        res = self.client.patch(f'{self.base}{a["id"]}/', {'image': picture('JPEG', name='new.jpg')}, format='multipart')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertIn('.jpg', res.data['url'])   # the answer names the new picture
        self.assertEqual([p['id'] for p in self.detail()['photos']], [a['id'], b['id']])
        self.assertEqual(len(self.files()), 2)
        self.assertTrue(JobPhoto.objects.get(pk=a['id']).image.name.endswith('.jpg'))

    def test_delete_removes_the_row_and_the_file_only_of_that_photo(self):
        a, b = self.add(), self.add()
        self.assertEqual(self.client.delete(f'{self.base}{a["id"]}/').status_code, 204)
        self.assertEqual([p['id'] for p in self.detail()['photos']], [b['id']])
        self.assertEqual(len(self.files()), 1)

    def test_a_job_has_at_most_twelve_additional_photos(self):
        for _ in range(12):
            self.add()
        res = self.client.post(self.base, {'image': picture(), 'kind': 'additional'}, format='multipart')
        self.assertEqual(res.status_code, 400)
        self.assertIn('12', str(res.data))

    # ── editing the words of a job never touches the photos ────────────────
    def test_saving_the_job_keeps_every_photo(self):
        cover = self.add('cover')
        extra = self.add()
        res = self.client.patch(f'/api/jobs/{self.job.pk}/', {'title': 'Aide II', 'salary_range': 'PHP 20,000', 'description': 'Changed', 'application_deadline': '2026-12-30'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        d = self.detail()
        self.assertEqual((d['title'], d['cover']['id'], [p['id'] for p in d['photos']]), ('Aide II', cover['id'], [extra['id']]))
        # a "photos" or "cover" sent along with the words is ignored
        self.client.patch(f'/api/jobs/{self.job.pk}/', {'title': 'Aide III', 'photos': [], 'cover': None}, format='json')
        self.assertEqual(JobPhoto.objects.filter(job=self.job).count(), 2)
        self.assertEqual(len(self.files()), 2)

    def test_deleting_a_job_leaves_no_file_behind(self):
        self.add('cover')
        self.add()
        self.client.delete(f'/api/jobs/{self.job.pk}/')
        self.assertEqual(JobPhoto.objects.count(), 0)
        self.assertEqual(self.files(), [])

    # ── what is refused ─────────────────────────────────────────────────────
    def test_only_real_jpg_png_and_webp_pictures_up_to_5_mb(self):
        def post(file):
            return self.client.post(self.base, {'image': file, 'kind': 'additional'}, format='multipart')
        self.assertEqual(post(SimpleUploadedFile('x.png', b'this is not a picture', content_type='image/png')).status_code, 400)   # wrong inside
        self.assertEqual(post(picture('GIF')).status_code, 400)                                                                   # a type that is not allowed
        self.assertEqual(post(SimpleUploadedFile('x.txt', b'text', content_type='text/plain')).status_code, 400)
        big = picture('PNG')
        big = SimpleUploadedFile('big.png', big.read() + b'\0' * (5 * 1024 * 1024 + 1), content_type='image/png')
        res = post(big)
        self.assertEqual(res.status_code, 400)
        self.assertIn('5 MB', str(res.data))
        self.assertEqual(self.client.post(self.base, {'kind': 'additional'}, format='multipart').status_code, 400)               # no file
        for ok in ('PNG', 'JPEG', 'WEBP'):
            self.assertEqual(post(picture(ok)).status_code, 201, ok)
        self.assertEqual(JobPhoto.objects.count(), 3)   # a refused upload never leaves a row

    def test_only_lydo_changes_photos_but_everyone_sees_them(self):
        self.add('cover')
        self.client.force_authenticate(self.youth)
        self.assertEqual(self.client.post(self.base, {'image': picture(), 'kind': 'cover'}, format='multipart').status_code, 403)
        self.assertEqual(self.client.delete(f'{self.base}{JobPhoto.objects.first().pk}/').status_code, 403)
        self.client.force_authenticate(None)
        public = self.client.get(f'/api/jobs/{self.job.pk}/').data
        self.assertTrue(public['cover_url'].startswith('http'))
        listing = self.client.get('/api/jobs/').data
        rows = listing['results'] if isinstance(listing, dict) else listing
        self.assertTrue(rows[0]['cover_url'])
        self.assertEqual(self.client.get(self.base).status_code, 401)   # the photo list of the admin endpoint is not public

    def test_the_list_has_the_status_of_each_job(self):
        JobOpportunity.objects.filter(pk=self.job.pk).update(is_active=False)
        rows = self.client.get('/api/jobs/').data
        rows = rows['results'] if isinstance(rows, dict) else rows
        self.assertFalse(rows[0]['is_active'])


class JobChoicesTests(APITestCase):
    def test_options_are_formal_and_never_repeat(self):
        industries = dict(JobOpportunity.INDUSTRIES)
        self.assertEqual(industries['government'], 'Government')
        self.assertEqual(industries['ngo'], 'Nonprofit')
        self.assertEqual(industries['health'], 'Healthcare')
        self.assertEqual(industries['tech'], 'Technology')
        for kind in ('business', 'engineering', 'agriculture'):
            self.assertIn(kind, industries)
        labels = [label.lower() for _, label in JobOpportunity.INDUSTRIES] + [label.lower() for _, label in JobOpportunity.JOB_TYPES]
        self.assertEqual(len(labels), len(set(labels)))
        self.assertEqual(dict(JobOpportunity.JOB_TYPES)['full_time'], 'Full Time')
        # the stored keys of the older records still exist
        for key in ('government', 'private', 'ngo', 'education', 'health', 'tech', 'other'):
            self.assertIn(key, industries)
