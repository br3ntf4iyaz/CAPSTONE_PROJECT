import shutil
import tempfile

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework.test import APITransactionTestCase

from apps.accounts import video
from apps.accounts.models import User
from apps.community.models import CommunityPost
from apps.programs.models import FeaturedSlide, YouthProgram

MP4 = b'\x00\x00\x00\x18ftypmp42' + b'0123456789' * 100
WEBM = b'\x1a\x45\xdf\xa3' + b'w' * 200


def mp4(name='clip.mp4', data=MP4):
    return SimpleUploadedFile(name, data, content_type='video/mp4')


class VideoTests(APITransactionTestCase):
    """A transaction test case, so that files really are removed after the change is committed."""

    def setUp(self):
        self.media = tempfile.mkdtemp()
        self.override = override_settings(MEDIA_ROOT=self.media)
        self.override.enable()
        self.user = User.objects.create_user(email='y@example.com', password='p', is_email_verified=True)
        self.admin = User.objects.create_user(email='a@example.com', password='p', role='lgu_admin', is_email_verified=True)

    def tearDown(self):
        self.override.disable()
        shutil.rmtree(self.media, ignore_errors=True)

    def files(self):
        return sorted(p.name for p in video.videos_root().rglob('*') if p.is_file())

    def post(self, **data):
        self.client.force_authenticate(self.user)
        return self.client.post('/api/community/posts/', {'content': 'Watch this', **data}, format='multipart')

    def test_a_post_with_a_video_edit_and_delete(self):
        r = self.post(video=mp4())
        self.assertEqual(r.status_code, 201, r.data)
        pid = CommunityPost.objects.get().pk
        got = self.client.get(f'/api/community/posts/{pid}/').data
        self.assertIn('/media/videos/community/', got['video_url'])
        self.assertNotIn('clip', got['video_url'])
        first = self.files()
        url = f'/api/community/posts/{pid}/'
        r = self.client.patch(url, {'content': 'Only words changed'}, format='multipart')
        self.assertEqual((r.status_code, self.files()), (200, first))
        r = self.client.patch(url, {'content': 'New', 'video': SimpleUploadedFile('b.webm', WEBM)}, format='multipart')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(len(self.files()), 1)
        self.assertNotEqual(self.files(), first)
        r = self.client.patch(url, {'content': 'No video', 'remove_video': '1'}, format='multipart')
        self.assertEqual((r.status_code, r.data['video_url'], self.files()), (200, None, []))
        self.client.patch(url, {'content': 'Again', 'video': mp4()}, format='multipart')
        self.assertEqual(self.client.delete(url).status_code, 204)
        self.assertEqual(self.files(), [])

    def test_bad_files_are_refused_and_nothing_is_created(self):
        for bad in (mp4('a.mov'), mp4(data=b'just some text, not a video'), SimpleUploadedFile('x.webm', MP4)):
            r = self.post(video=bad)
            self.assertEqual(r.status_code, 400, bad.name)
            self.assertIn('video', r.data)
        self.assertFalse(CommunityPost.objects.exists())

    def test_both_size_limits(self):
        import os
        from unittest import mock
        with mock.patch.dict(os.environ, {'VIDEO_MAX_MB': '1'}):
            r = self.post(video=mp4(data=MP4 + b'0' * video.MB))
            self.assertEqual(r.status_code, 400)
            self.assertIn('1 MB', str(r.data['video']))
        with mock.patch.dict(os.environ, {'VIDEO_STORAGE_LIMIT_MB': '1'}):
            big = MP4 + b'0' * (video.MB // 2 + 1000)
            self.assertEqual(self.post(video=mp4(data=big)).status_code, 201)
            r = self.post(video=mp4(data=big))
            self.assertIn('full', str(r.data['video']))
            pid = CommunityPost.objects.get().pk
            r = self.client.patch(f'/api/community/posts/{pid}/', {'content': 'swap', 'video': mp4(data=big)}, format='multipart')
            self.assertEqual(r.status_code, 200, r.data)   # replacing frees the old one's room

    def test_the_player_can_ask_for_a_part(self):
        self.post(video=mp4())
        url = CommunityPost.objects.get().video.url
        whole = self.client.get(url)
        self.assertEqual((whole.status_code, whole['Accept-Ranges'], whole['Content-Type']), (200, 'bytes', 'video/mp4'))
        self.assertEqual(b''.join(whole.streaming_content), MP4)
        for header, expected in (('bytes=0-1', MP4[:2]), ('bytes=10-', MP4[10:]), ('bytes=-4', MP4[-4:])):
            part = self.client.get(url, HTTP_RANGE=header)
            self.assertEqual((part.status_code, b''.join(part.streaming_content)), (206, expected), header)
        self.assertEqual(self.client.get(url, HTTP_RANGE='bytes=999999-').status_code, 416)
        self.assertEqual(self.client.get('/media/videos/../../config/settings.py').status_code, 404)
        self.assertEqual(self.client.get('/media/videos/community/nothing.mp4').status_code, 404)

    def test_program_and_slide_videos(self):
        self.client.force_authenticate(self.admin)
        program = YouthProgram.objects.create(title='P', category='health', description='d')
        url = f'/api/programs/{program.pk}/'
        r = self.client.patch(url, {'video': mp4()}, format='multipart')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertIn('/media/videos/programs/', r.data['video_url'])
        rows = self.client.get('/api/programs/').data
        rows = rows.get('results', rows) if isinstance(rows, dict) else rows
        self.assertTrue(rows[0]['video_url'])
        self.assertEqual(self.client.patch(url, {'video': mp4(data=b'no')}, format='multipart').status_code, 400)
        r = self.client.patch(url, {'video': ''}, format='multipart')
        self.assertEqual((r.status_code, r.data['video_url'], self.files()), (200, None, []), r.data)
        r = self.client.post('/api/programs/slides/', {'title': 'S', 'description': 'd', 'organizer': 'LYDO', 'tag_type': 'other', 'video': mp4()}, format='multipart')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(self.client.delete(f"/api/programs/slides/{r.data['id']}/").status_code, 204)
        self.assertEqual((self.files(), FeaturedSlide.objects.count()), ([], 0))

    def test_youth_cannot_change_a_program_video(self):
        program = YouthProgram.objects.create(title='P', category='health', description='d')
        self.client.force_authenticate(self.user)
        r = self.client.patch(f'/api/programs/{program.pk}/', {'video': mp4()}, format='multipart')
        self.assertEqual(r.status_code, 403)
