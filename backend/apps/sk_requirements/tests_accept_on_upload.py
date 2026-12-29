import shutil
import tempfile

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.compliance.models import SKComplianceRecord
from apps.notifications.models import Notification
from apps.verification.models import IDVerification

from .models import SKBarangay, SKRequirement
from .states import directory_states
from apps.sk_requirements.testing import every_sk_represents

User = get_user_model()
TMP = tempfile.mkdtemp()


def pdf(name='doc.pdf'):
    return SimpleUploadedFile(name, b'%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF', content_type='application/pdf')


@override_settings(MEDIA_ROOT=TMP, PRIVATE_MEDIA_ROOT=TMP)
class AcceptOnUploadTests(TestCase):
    """Only CBYDP, ABYIP and the Annual Budget wait for LYDO. Everything else counts as soon as the SK uploads it."""

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(TMP, ignore_errors=True)

    def setUp(self):
        every_sk_represents(self)
        self.b = SKBarangay.objects.create(barangay_name='Barangay A', sk_chairperson='Chair A')
        self.admin = User.objects.create_user(email='ad@t.local', password='x', role='lgu_admin', is_active=True)
        self.sk = User.objects.create_user(email='sk@t.local', password='x', role='youth', youth_type='sk', first_name='Sk', last_name='Official', is_active=True)
        self.sk.profile.barangay = 'Barangay A'
        self.sk.profile.save()
        IDVerification.objects.create(user=self.sk, id_type='umid', status='approved')
        self.api = APIClient()
        self.api.force_authenticate(self.sk)

    def status_of(self, code):
        return next(r['status'] for r in directory_states([self.b])[self.b.id] if r['key'] == code)

    def upload(self, code):
        req, _ = SKRequirement.objects.get_or_create(barangay=self.b, requirement_type=code)
        return self.api.post(f'/api/sk-requirements/requirements/{req.pk}/upload/', {'file': pdf()}, format='multipart'), req

    def test_a_plain_document_counts_at_once_and_lydo_is_only_told(self):
        for code in ('annex_h', 'policies', 'minutes', 'kk_assembly', 'linggo_kabataan'):
            r, _ = self.upload(code)
            self.assertEqual(r.status_code, 200, (code, r.data))
            self.assertEqual(self.status_of(code), 'verified', code)
        note = Notification.objects.filter(user=self.admin, title='New SK document submitted').first()
        self.assertIn('Status: Accepted', note.message)

    def test_a_key_document_still_waits_for_lydo(self):
        for code in ('cbydp', 'abyip', 'annual_budget'):
            r, _ = self.upload(code)
            self.assertEqual(r.status_code, 200, (code, r.data))
            self.assertEqual(self.status_of(code), 'submitted', code)
        self.assertEqual(SKComplianceRecord.objects.filter(status='submitted').count(), 3)

    def test_the_rcb_and_the_mil_count_at_once_and_stay_out_of_the_queue(self):
        r = self.api.post('/api/compliance/sk/records/', {'category': 'quarterly_cash', 'year': 2026, 'quarter': 1, 'file': pdf()}, format='multipart')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data['status'], 'verified')
        admin = APIClient()
        admin.force_authenticate(self.admin)
        queue = admin.get('/api/compliance/sk/queue/').data
        self.assertEqual(queue['to_verify'], [])

    def test_the_sk_can_take_back_and_replace_an_accepted_document(self):
        r, req = self.upload('minutes')
        self.assertEqual(self.api.post(f'/api/sk-requirements/requirements/{req.pk}/withdraw/').status_code, 200)
        self.assertEqual(self.status_of('minutes'), 'draft')
        self.assertEqual(self.upload('minutes')[0].status_code, 200)
        self.assertEqual(self.upload('minutes')[0].status_code, 200)   # a new file replaces the old one
        self.assertEqual(self.status_of('minutes'), 'verified')
