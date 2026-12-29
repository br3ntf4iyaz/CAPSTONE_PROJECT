import shutil
import tempfile
from io import BytesIO
from pathlib import Path

from django.core.files.base import ContentFile
from django.test import override_settings
from PIL import Image
from rest_framework.test import APITestCase

from apps.accounts.models import AuditLog, User
from apps.accounts.user_removal import delete_user_completely
from apps.community.models import CommunityComment, CommunityPost, CommunityPostImage, ContentReport
from apps.notifications.models import Notification
from .testing import verified_user

TMP = tempfile.mkdtemp()


def png_bytes():
    b = BytesIO()
    Image.new('RGB', (4, 4), 'red').save(b, 'PNG')
    return b.getvalue()


@override_settings(MEDIA_ROOT=Path(TMP) / 'media', PRIVATE_MEDIA_ROOT=Path(TMP) / 'private')
class ReportTests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(TMP, ignore_errors=True)

    def mk(self, email, role='youth'):
        return verified_user(email=email, password='x', role=role, is_active=True, is_email_verified=True,
                                        first_name=email.split('@')[0].title(), last_name='T')

    def setUp(self):
        self.author = self.mk('author@t.local')
        self.reporter = self.mk('rep@t.local')
        self.admin = self.mk('adm@t.local', role='lgu_admin')
        self.post = CommunityPost.objects.create(author=self.author, content='a photo of my friends')
        self.img = CommunityPostImage.objects.create(post=self.post)
        self.img.image.save('p.png', ContentFile(png_bytes()))
        self.comment = CommunityComment.objects.create(post=self.post, author=self.author, content='rude words')

    def login(self, user):
        self.client.force_authenticate(User.objects.get(pk=user.pk))

    def report_post(self, reason='privacy_minor'):
        return self.client.post(f'/api/community/posts/{self.post.pk}/report/', {'reason': reason, 'details': 'a child'}, format='json')

    def test_report_a_post_once(self):
        self.login(self.reporter)
        self.assertEqual(self.report_post().status_code, 201)
        self.assertEqual(self.report_post().status_code, 409)   # the same person cannot report the same post twice
        r = ContentReport.objects.get()
        self.assertEqual((r.target_kind, r.status, r.reason), ('post', 'open', 'privacy_minor'))

    def test_a_safety_report_alerts_lydo_at_once_and_a_spam_report_waits_in_the_inbox(self):
        self.client.force_authenticate(self.reporter)
        self.assertEqual(self.report_post('harassment').status_code, 201)
        urgent = Notification.objects.get(user=self.admin, title='Urgent community report')
        report = ContentReport.objects.get()
        self.assertEqual(urgent.link, f'/admin/community-reports?report={report.pk}')
        self.assertIn('Bullying or harassment', urgent.message)
        other = CommunityPost.objects.create(author=self.author, content='Buy now')
        self.client.post(f'/api/community/posts/{other.pk}/report/', {'reason': 'spam'}, format='json')
        self.assertEqual(Notification.objects.filter(user=self.admin, title='Urgent community report').count(), 1)

    def test_bad_reason_and_own_content_are_refused(self):
        self.login(self.reporter)
        self.assertEqual(self.report_post('nonsense').status_code, 400)
        self.login(self.author)
        self.assertEqual(self.report_post().status_code, 400)

    def test_report_a_comment(self):
        self.login(self.reporter)
        r = self.client.post(f'/api/community/posts/{self.post.pk}/comments/{self.comment.pk}/report/', {'reason': 'harassment'}, format='json')
        self.assertEqual(r.status_code, 201)
        self.assertEqual(ContentReport.objects.get().target_kind, 'comment')

    def test_only_admins_see_the_queue_and_the_reporter_stays_hidden_from_the_writer(self):
        self.login(self.reporter)
        self.report_post()
        self.assertEqual(self.client.get('/api/community/reports/').status_code, 403)
        self.login(self.author)
        self.assertEqual(self.client.get('/api/community/reports/').status_code, 403)
        self.login(self.admin)
        rows = self.client.get('/api/community/reports/?status=open').json()
        rows = rows['results'] if isinstance(rows, dict) else rows
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['reporter_name'], 'Rep T')
        self.assertEqual(len(rows[0]['images']), 1)

    def test_removing_a_reported_post_deletes_it_and_its_photo_and_tells_the_writer(self):
        photo = Path(self.img.image.path)
        self.assertTrue(photo.exists())
        other = self.mk('other@t.local')
        self.login(self.reporter); self.report_post()
        self.login(other); self.report_post('inappropriate')
        self.login(self.admin)
        rid = ContentReport.objects.filter(reporter=self.reporter).get().pk
        with self.captureOnCommitCallbacks(execute=True):
            r = self.client.post(f'/api/community/reports/{rid}/resolve/', {'action': 'remove', 'note': 'minor'}, format='json')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()['settled'], 2)   # both reports about the same post are settled together
        self.assertFalse(CommunityPost.objects.filter(pk=self.post.pk).exists())
        self.assertFalse(photo.exists())
        self.assertEqual(ContentReport.objects.filter(status='actioned').count(), 2)
        self.assertEqual(ContentReport.objects.first().target_kind, 'post')   # the record stays readable
        note = Notification.objects.get(user=self.author, notification_type='system')
        self.assertNotIn('Rep T', note.message)   # the writer is never told who reported
        self.assertTrue(AuditLog.objects.filter(action='community_content_removed').exists())

    def test_removing_a_reported_comment_hides_it(self):
        self.login(self.reporter)
        self.client.post(f'/api/community/posts/{self.post.pk}/comments/{self.comment.pk}/report/', {'reason': 'harassment'}, format='json')
        self.login(self.admin)
        rid = ContentReport.objects.get().pk
        self.assertEqual(self.client.post(f'/api/community/reports/{rid}/resolve/', {'action': 'remove'}, format='json').status_code, 200)
        self.comment.refresh_from_db()
        self.assertTrue(self.comment.is_hidden)
        self.assertTrue(CommunityPost.objects.filter(pk=self.post.pk).exists())

    def test_dismissing_keeps_the_content(self):
        self.login(self.reporter); self.report_post('spam')
        self.login(self.admin)
        rid = ContentReport.objects.get().pk
        self.assertEqual(self.client.post(f'/api/community/reports/{rid}/resolve/', {'action': 'dismiss'}, format='json').status_code, 200)
        self.assertTrue(CommunityPost.objects.filter(pk=self.post.pk).exists())
        self.assertEqual(ContentReport.objects.get().status, 'dismissed')
        # a settled report cannot be settled again
        self.assertEqual(self.client.post(f'/api/community/reports/{rid}/resolve/', {'action': 'remove'}, format='json').status_code, 400)

    def test_the_admin_todo_counts_open_reports(self):
        self.login(self.reporter); self.report_post()
        self.login(self.admin)
        items = {i['key']: i['count'] for i in self.client.get('/api/auth/admin/todo/').json()['items']}
        self.assertEqual(items.get('reports'), 1)

    def test_deleting_an_account_removes_the_photos_of_its_posts(self):
        photo = Path(self.img.image.path)
        with self.captureOnCommitCallbacks(execute=True):
            delete_user_completely(User.objects.get(pk=self.author.pk))
        self.assertFalse(photo.exists())
