from django.core.files.uploadedfile import SimpleUploadedFile

from apps.accounts.models import AuditLog
from apps.notifications.models import Notification
from apps.sk_requirements.models import SKRequirement

from .models import SKComplianceRecord
from .tests_sk_compliance import SKComplianceBase, pdf


class WithdrawTests(SKComplianceBase):
    def test_the_sk_withdraws_a_submission_that_is_waiting_and_can_send_again(self):
        rec = self.submit(self.sk_a).data
        path = SKComplianceRecord.objects.get(pk=rec['id']).file.path
        self.client.force_authenticate(self.sk_a)
        r = self.client.post(f"/api/compliance/sk/records/{rec['id']}/withdraw/")
        self.assertEqual(r.status_code, 200)
        self.assertFalse(SKComplianceRecord.objects.filter(pk=rec['id']).exists())
        import os
        self.assertFalse(os.path.exists(path))   # its own file goes too
        self.assertTrue(AuditLog.objects.filter(action='sk_compliance_withdrawn').exists())
        self.assertTrue(Notification.objects.filter(user=self.admin, title='An SK withdrew a submission').exists())
        self.assertEqual(self.submit(self.sk_a).status_code, 201)   # the period is free again

    def test_another_barangay_cannot_withdraw_it(self):
        rec = self.submit(self.sk_a).data
        self.client.force_authenticate(self.sk_b)
        self.assertEqual(self.client.post(f"/api/compliance/sk/records/{rec['id']}/withdraw/").status_code, 404)
        self.client.force_authenticate(self.general)
        self.assertEqual(self.client.post(f"/api/compliance/sk/records/{rec['id']}/withdraw/").status_code, 404)
        self.assertTrue(SKComplianceRecord.objects.filter(pk=rec['id']).exists())

    def test_a_verified_one_cannot_be_withdrawn_or_asked_to_be_removed(self):
        rec = self.submit(self.sk_a).data
        self.assertEqual(self.review(rec['id'], 'verify').status_code, 200)
        self.client.force_authenticate(self.sk_a)
        self.assertEqual(self.client.post(f"/api/compliance/sk/records/{rec['id']}/withdraw/").status_code, 409)
        self.assertEqual(self.client.post(f"/api/compliance/sk/records/{rec['id']}/request-removal/", {'reason': 'It was a test document'}, format='json').status_code, 404)
        self.assertTrue(SKComplianceRecord.objects.filter(pk=rec['id']).exists())

    def test_a_cbydp_goes_back_to_a_draft_in_sk_requirements(self):
        req = SKRequirement.objects.create(barangay=self.a, requirement_type='cbydp', status='pending')
        req.file.save('plan.pdf', SimpleUploadedFile('plan.pdf', b'%PDF-1.4 plan', 'application/pdf'))
        self.client.force_authenticate(self.sk_a)
        r = self.client.post(f'/api/sk-requirements/requirements/{req.pk}/upload/', {'file': pdf('plan.pdf'), 'period_year': 2026}, format='multipart')
        self.assertEqual(r.status_code, 200, r.content)
        rec = SKComplianceRecord.objects.get(requirement=req)
        out = self.client.post(f'/api/compliance/sk/records/{rec.pk}/withdraw/')
        self.assertEqual(out.status_code, 200)
        self.assertTrue(out.data['back_to_draft'])
        req.refresh_from_db()
        self.assertEqual(req.status, 'draft')
        self.assertTrue(req.file)   # the file stays in SK Requirements
        self.assertFalse(SKComplianceRecord.objects.filter(pk=rec.pk).exists())

    def test_a_plain_document_is_withdrawn_from_the_requirement_itself(self):
        req = SKRequirement.objects.create(barangay=self.a, requirement_type='minutes', status='pending')
        self.client.force_authenticate(self.sk_a)
        up = self.client.post(f'/api/sk-requirements/requirements/{req.pk}/upload/', {'file': pdf('m.pdf')}, format='multipart')
        self.assertEqual(up.status_code, 200, up.content)
        self.assertEqual(self.client.post(f'/api/sk-requirements/requirements/{req.pk}/withdraw/').status_code, 200)
        req.refresh_from_db()
        self.assertEqual(req.status, 'draft')
        self.assertEqual(self.client.post(f'/api/sk-requirements/requirements/{req.pk}/withdraw/').status_code, 409)   # nothing is waiting any more
        self.client.force_authenticate(self.sk_b)
        self.assertEqual(self.client.post(f'/api/sk-requirements/requirements/{req.pk}/withdraw/').status_code, 404)


class AdminReminderAndRemoveTests(SKComplianceBase):
    def test_lydo_sends_a_message_about_a_wrong_or_incomplete_document_without_changing_its_status(self):
        rec = self.submit(self.sk_a).data
        self.client.force_authenticate(self.admin)
        url = f"/api/compliance/sk/records/{rec['id']}/review/"
        self.assertEqual(self.client.post(url, {'action': 'remind', 'remarks': 'no'}, format='json').status_code, 400)
        r = self.client.post(url, {'action': 'remind', 'remarks': 'The bank statement for March is missing.'}, format='json')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data['status'], 'submitted')   # still waiting: it was only a message
        self.assertEqual(r.data['review_remarks'], 'The bank statement for March is missing.')
        n = Notification.objects.get(user=self.sk_a, title='Message from LYDO about your SK compliance document')
        self.assertIn('March is missing', n.message)
        self.assertFalse(Notification.objects.filter(user=self.sk_b, title__startswith='Message from LYDO').exists())   # only that barangay

    def test_lydo_reminds_about_a_document_that_was_never_sent(self):
        self.client.force_authenticate(self.admin)
        r = self.client.post('/api/compliance/sk/remind/', {'barangay': self.a.id, 'category': 'quarterly_cash', 'year': 2026, 'quarter': 2,
                                                            'message': 'Please send the RCB of the second quarter.'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertGreaterEqual(r.data['recipients'], 1)
        self.assertTrue(Notification.objects.filter(user=self.sk_a, title='Reminder from LYDO: SK compliance document').exists())
        self.assertEqual(self.client.post('/api/compliance/sk/remind/', {'barangay': self.a.id, 'category': 'quarterly_cash', 'year': 2026, 'message': 'hi'}, format='json').status_code, 400)
        self.client.force_authenticate(self.sk_a)
        self.assertEqual(self.client.post('/api/compliance/sk/remind/', {'barangay': self.a.id, 'category': 'quarterly_cash', 'year': 2026, 'message': 'Please send it.'}, format='json').status_code, 403)

    def test_lydo_removes_a_published_document_and_tells_the_sk_why(self):
        rec = self.submit(self.sk_a).data
        self.assertEqual(self.review(rec['id'], 'verify').status_code, 200)
        self.assertEqual(self.review(rec['id'], 'publish').status_code, 200)
        path = SKComplianceRecord.objects.get(pk=rec['id']).file.path
        self.client.force_authenticate(self.admin)
        url = f"/api/compliance/sk/records/{rec['id']}/review/"
        self.assertEqual(self.client.post(url, {'action': 'remove'}, format='json').status_code, 400)   # a reason is needed
        self.assertEqual(self.client.post(url, {'action': 'remove', 'remarks': 'It was a test document.'}, format='json').status_code, 200)
        self.assertFalse(SKComplianceRecord.objects.filter(pk=rec['id']).exists())
        import os
        self.assertFalse(os.path.exists(path))
        self.assertEqual(self.client.get('/api/compliance/fpdpb/public/').data['items'], [])   # it is off the public page
        self.assertTrue(Notification.objects.filter(user=self.sk_a, title='LYDO removed a document from SK compliance').exists())
        self.assertTrue(AuditLog.objects.filter(action='sk_compliance_removed').exists())

    def _upload_cbydp(self, **extra):
        req, _ = SKRequirement.objects.get_or_create(barangay=self.a, requirement_type='cbydp')
        self.client.force_authenticate(self.sk_a)
        r = self.client.post(f'/api/sk-requirements/requirements/{req.pk}/upload/', {'file': pdf('plan.pdf'), **extra}, format='multipart')
        self.assertEqual(r.status_code, 200, r.content)
        req.refresh_from_db()
        return req

    def _lydo_opens_the_queue(self):
        self.client.force_authenticate(self.admin)
        r = self.client.get('/api/compliance/sk/queue/')
        self.assertEqual(r.status_code, 200)
        return [x for x in r.data['to_verify'] if x['category'] == 'cbydp']

    def test_a_saved_draft_never_reaches_lydo(self):
        req = self._upload_cbydp(action='draft')
        self.assertEqual(req.status, 'draft')
        self.assertEqual(self._lydo_opens_the_queue(), [])
        self.assertFalse(SKComplianceRecord.objects.filter(requirement=req).exists())

    def test_a_withdrawn_cbydp_does_not_come_back_and_can_be_sent_again(self):
        req = self._upload_cbydp()
        self.client.force_authenticate(self.sk_a)
        self.assertEqual(self.client.post(f'/api/sk-requirements/requirements/{req.pk}/withdraw/').status_code, 200)
        self.assertEqual(self._lydo_opens_the_queue(), [])
        self.client.force_authenticate(self.sk_a)
        r = self.client.post(f'/api/sk-requirements/requirements/{req.pk}/upload/', {}, format='multipart')   # the file of the draft
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(len(self._lydo_opens_the_queue()), 1)

    def test_a_cbydp_that_lydo_removes_does_not_come_back(self):
        req = self._upload_cbydp()
        rec = SKComplianceRecord.objects.get(requirement=req)
        self.client.force_authenticate(self.admin)
        r = self.client.post(f'/api/compliance/sk/records/{rec.pk}/review/', {'action': 'remove', 'remarks': 'A test document.'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(self._lydo_opens_the_queue(), [])
        req.refresh_from_db()
        self.assertEqual(req.status, 'draft')
        self.assertTrue(req.file)   # the SK keeps the file and can replace or delete it

    def test_only_lydo_can_remove(self):
        rec = self.submit(self.sk_a).data
        self.client.force_authenticate(self.sk_a)
        r = self.client.post(f"/api/compliance/sk/records/{rec['id']}/review/", {'action': 'remove', 'remarks': 'I want it gone'}, format='json')
        self.assertEqual(r.status_code, 403)
        self.assertTrue(SKComplianceRecord.objects.filter(pk=rec['id']).exists())
