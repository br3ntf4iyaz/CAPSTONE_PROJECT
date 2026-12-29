"""The whole PPA workflow through the API, as the different accounts."""
import datetime as dt
import tempfile

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import Profile, User
from apps.notifications.models import Notification
from apps.sk_requirements.models import SKBarangay
from apps.verification.models import IDVerification
from apps.youth_orgs.models import YouthOrganization

from .models import ProgramSubmission, SubmissionAttachment, YouthProgram

PASSWORD = 'Tmp-Audit-5521!'
PDF = b'%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF'


def person(email, youth_type='', role='youth', barangay='', verified=True):
    user = User.objects.create_user(email=email, password=PASSWORD, role=role, youth_type=youth_type or 'general_youth', first_name=email.split('@')[0], last_name='T')
    if barangay:
        Profile.objects.update_or_create(user=user, defaults={'barangay': barangay})
    if verified and role == 'youth':
        IDVerification.objects.create(user=user, status='approved', id_type='national_id')
    return User.objects.get(pk=user.pk)


PROPOSAL = {
    'submission_type': 'proposal', 'title': 'Barangay Reading Camp', 'category': 'education', 'description': 'Weekend reading sessions',
    'objectives': 'Raise reading confidence', 'target_beneficiaries': 'Children 7-12', 'expected_participants': 40,
    'location': 'Covered court', 'estimated_budget': '12000', 'expected_result': '40 children read weekly', 'responsible': 'SK Chairperson',
}


@override_settings(PRIVATE_MEDIA_ROOT=tempfile.mkdtemp())
class PPAWorkflowTests(APITestCase):
    def setUp(self):
        SKBarangay.objects.create(barangay_name='Cotta')
        SKBarangay.objects.create(barangay_name='Isabang')
        self.admin = person('tmp.admin@example.com', role='lgu_admin')
        self.sk = person('tmp.sk@example.com', 'sk', barangay='Cotta')
        self.sk_same = person('tmp.sk2@example.com', 'sk', barangay='Cotta')
        self.sk_other = person('tmp.sk3@example.com', 'sk', barangay='Isabang')
        self.leader = person('tmp.leader@example.com', 'youth_org_leader')
        self.leader_other = person('tmp.leader2@example.com', 'youth_org_leader')
        self.org = YouthOrganization.objects.create(name='Youth Circle', status='approved', is_active=True, barangay='Cotta', submitted_by=self.leader)
        YouthOrganization.objects.create(name='Other Circle', status='approved', is_active=True, barangay='Isabang', submitted_by=self.leader_other)
        self.youth = person('tmp.youth@example.com')
        self.start = timezone.localdate() + dt.timedelta(days=3)

    # helpers
    def call(self, user, method, url, data=None, fmt='json', expect=None):
        self.client.force_authenticate(user)
        r = getattr(self.client, method)(url, data, format=fmt) if data is not None else getattr(self.client, method)(url)
        if expect is not None:
            self.assertEqual(r.status_code, expect, (method, url, getattr(r, 'data', None)))
        return r

    def propose(self, user=None, document=True, **extra):
        data = {**PROPOSAL, 'start_date': self.start.isoformat(), **extra}
        pk = self.call(user or self.sk, 'post', '/api/programs/submissions/', data, expect=201).data['id']
        if document:   # the description, objectives and expected outcomes are written in the attached proposal
            self.upload(pk, user or self.sk, 'main_proposal', 'proposal.pdf', PDF, 'application/pdf')
        return pk

    def url(self, pk, action=''):
        return f'/api/programs/submissions/{pk}/{action + "/" if action else ""}'

    def get(self, pk, user=None):
        return self.call(user or self.admin, 'get', self.url(pk), expect=200).data

    def upload(self, pk, user, kind, name, content, ctype, expect=201):
        return self.call(user, 'post', self.url(pk, 'attachments'), {'kind': kind, 'file': SimpleUploadedFile(name, content, ctype)}, 'multipart', expect)

    def report_data(self, **extra):
        today = timezone.localdate().isoformat()
        return {'actual_start_date': today, 'actual_activities': 'Four sessions', 'actual_beneficiaries': 'Children of Cotta',
                'outcomes_narrative': 'Sessions held', 'male_participants': 18, 'female_participants': 20, 'actual_disbursement': '11500', **extra}

    def whole_workflow(self, user, source):
        pk = self.propose(user)
        # draft: not in LYDO's queue
        self.assertEqual(self.call(self.admin, 'get', '/api/programs/submissions/?kind=proposal').data, [])
        self.assertEqual(self.call(user, 'post', self.url(pk, 'submit'), {}, expect=200).data['status'], 'pending')
        self.assertEqual([s['id'] for s in self.call(self.admin, 'get', '/api/programs/submissions/?kind=proposal&status=pending').data], [pk])
        self.call(self.admin, 'post', self.url(pk, 'receive'), {}, expect=200)
        self.call(self.admin, 'post', self.url(pk, 'receive'), {}, expect=200)
        self.assertEqual(Notification.objects.filter(user=user, title='Proposal received by LYDO').count(), 1)
        # revision needs a reason
        self.call(self.admin, 'post', self.url(pk, 'request-revision'), {'revision_notes': ' '}, expect=400)
        self.call(self.admin, 'post', self.url(pk, 'request-revision'), {'revision_notes': 'Add a schedule'}, expect=200)
        self.call(user, 'patch', self.url(pk), {'description': 'Weekend reading sessions, Saturdays 9-11'}, expect=200)
        self.assertEqual(self.call(user, 'post', self.url(pk, 'submit'), {}, expect=200).data['status'], 'resubmitted')
        self.assertTrue(Notification.objects.filter(user=self.admin, title__startswith='Proposal resubmitted').exists())
        # nothing can be completed from here
        self.call(self.admin, 'post', self.url(pk, 'verify'), {}, expect=400)
        before = YouthProgram.objects.count()
        done = self.call(self.admin, 'post', self.url(pk, 'approve'), {'admin_notes': 'Good'}, expect=200).data
        self.assertEqual((done['status'], done['implementation_status'], done['program_published']), ('approved', 'not_started', False))
        self.call(self.admin, 'post', self.url(pk, 'approve'), {}, expect=400)
        self.assertEqual(YouthProgram.objects.count(), before + 1)
        program = YouthProgram.objects.get(pk=done['registry_program'])
        self.assertEqual((program.source, program.is_published, program.status, program.submitted_by_id), (source, False, 'upcoming', user.pk))
        # not public until LYDO publishes
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(f'/api/programs/{program.pk}/').status_code, 404)
        self.call(self.admin, 'patch', f'/api/programs/{program.pk}/', {'is_published': True}, expect=200)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(f'/api/programs/{program.pk}/').status_code, 200)
        # implementation
        progress = self.call(user, 'post', self.url(pk, 'progress'), {'progress_percent': 50, 'progress_notes': 'Two sessions done'}, expect=200).data
        self.assertEqual((progress['implementation_status'], progress['progress_percent']), ('ongoing', 50))
        program.refresh_from_db()
        self.assertEqual(program.status, 'ongoing')
        # report: evidence is required
        self.call(user, 'post', self.url(pk, 'submit-completion'), self.report_data(), expect=400)
        item = self.upload(pk, user, 'attendance', 'attendance.pdf', PDF, 'application/pdf').data
        self.assertTrue(item['is_private'])
        self.assertIn('/download/', item['file_url'])
        # an attendance sheet alone is not the report: the written parts are in the report document
        self.call(user, 'post', self.url(pk, 'submit-completion'), self.report_data(), expect=400)
        self.upload(pk, user, 'completion_document', 'report.pdf', PDF, 'application/pdf')
        sent = self.call(user, 'post', self.url(pk, 'submit-completion'), self.report_data(report_note='Two sessions moved'), expect=200).data
        self.assertEqual(sent['report_note'], 'Two sessions moved')
        self.assertEqual((sent['implementation_status'], sent['actual_participants']), ('completion_submitted', 38))
        program.refresh_from_db()
        self.assertEqual(program.status, 'ongoing')
        self.assertEqual(self.call(self.admin, 'post', self.url(pk, 'acknowledge'), {}, expect=200).data['implementation_status'], 'awaiting_verification')
        self.call(self.admin, 'post', self.url(pk, 'request-report-revision'), {}, expect=400)
        self.call(self.admin, 'post', self.url(pk, 'request-report-revision'), {'notes': 'Add photos'}, expect=200)
        self.upload(pk, user, 'completion_document', 'notes.pdf', PDF, 'application/pdf')
        self.call(user, 'post', self.url(pk, 'submit-completion'), self.report_data(), expect=200)
        final = self.call(self.admin, 'post', self.url(pk, 'verify'), {'notes': 'Verified'}, expect=200).data
        self.assertEqual((final['status'], final['implementation_status']), ('approved', 'completed'))
        program.refresh_from_db()
        self.assertEqual((program.status, program.total_participants), ('completed', 38))
        self.call(user, 'post', self.url(pk, 'progress'), {'progress_percent': 10}, expect=400)
        actions = [x['action'] for x in final['review_logs']]
        for step in ('submitted', 'received', 'revision_requested', 'resubmitted', 'approved', 'progress_updated', 'completion_submitted',
                     'acknowledged', 'completion_revision_requested', 'completed'):
            self.assertIn(step, actions)
        titles = list(Notification.objects.filter(user=user).values_list('title', flat=True))
        for title in ('Proposal submitted', 'Proposal approved', 'Proposal revision requested', 'Accomplishment report submitted',
                      'Accomplishment report: revision requested', 'PPA verified and completed'):
            self.assertIn(title, titles)
        keys = list(Notification.objects.exclude(submission_key=None).values_list('user_id', 'submission_key'))
        self.assertEqual(len(keys), len(set(keys)))
        self.assertTrue(all(n.link == f'/submissions/{pk}' for n in Notification.objects.filter(user=user, submission_key__startswith=f'ppa:{pk}:')))
        return pk

    def test_scenario_1_sk_official(self):
        pk = self.whole_workflow(self.sk, 'sk')
        record = self.get(pk)
        self.assertEqual((record['submitter_type'], record['barangay']), ('sk', 'Cotta'))
        self.assertEqual(ProgramSubmission.objects.count(), 1)   # one record from proposal to completion

    def test_scenario_2_a_youth_organization_leader_does_not_propose(self):
        data = {**PROPOSAL, 'start_date': self.start.isoformat()}
        self.call(self.leader, 'post', '/api/programs/submissions/', data, expect=403)
        from . import ppa
        state = ppa.context_for(self.leader)
        self.assertFalse(state['can_propose'])
        self.assertIn('Only SK officials propose', state['reason'])

    def test_approval_can_carry_conditions_the_sk_reads(self):
        pk = self.propose(self.sk)
        self.call(self.sk, 'post', self.url(pk, 'submit'), {}, expect=200)
        done = self.call(self.admin, 'post', self.url(pk, 'approve'), {'conditions': 'Keep to the approved budget. <b>No</b> alcohol.'}, expect=200).data
        self.assertEqual(done['approval_conditions'], 'Keep to the approved budget. No alcohol.')
        self.assertEqual(self.get(pk, self.sk)['approval_conditions'], 'Keep to the approved budget. No alcohol.')
        note = Notification.objects.get(user=self.sk, title='Proposal approved with conditions')
        self.assertIn('Keep to the approved budget', note.message)
        # the SK cannot write the conditions
        self.call(self.sk, 'patch', self.url(pk), {'approval_conditions': 'None'}, expect=403)
        plain = self.propose(self.sk)
        self.call(self.sk, 'post', self.url(plain, 'submit'), {}, expect=200)
        self.call(self.admin, 'post', self.url(plain, 'approve'), {}, expect=200)
        self.assertEqual(self.get(plain)['approval_conditions'], '')
        self.assertTrue(Notification.objects.filter(user=self.sk, title='Proposal approved').exists())

    def test_barangay_and_ownership_rules(self):
        pk = self.propose(self.sk)
        self.call(self.sk_same, 'get', self.url(pk), expect=404)       # a draft is the author's
        self.call(self.admin, 'get', self.url(pk), expect=404)
        self.call(self.sk, 'post', self.url(pk, 'submit'), {}, expect=200)
        self.call(self.sk_same, 'get', self.url(pk), expect=200)       # same barangay, verified
        self.call(self.sk_other, 'get', self.url(pk), expect=404)
        self.call(self.leader, 'get', self.url(pk), expect=404)
        self.call(self.sk_same, 'patch', self.url(pk), {'title': 'Hijack'}, expect=403)
        self.call(self.sk_same, 'post', self.url(pk, 'submit'), {}, expect=403)
        # only LYDO decides
        for action in ('approve', 'reject', 'request-revision', 'verify', 'acknowledge', 'receive', 'complete', 'request-report-revision'):
            self.call(self.sk, 'post', self.url(pk, action), {'notes': 'x'}, expect=403)
        self.call(self.sk, 'patch', self.url(pk, 'review'), {'status': 'approved'}, expect=403)
        self.call(self.admin, 'patch', self.url(pk, 'review'), {'status': 'approved'}, expect=400)
        self.call(self.sk, 'get', '/api/programs/submissions/monitoring/', expect=403)
        self.call(self.sk, 'get', '/api/programs/submissions/report/', expect=403)
        self.call(self.sk, 'delete', self.url(pk), expect=403)

    def test_who_may_propose_and_the_account_decides_the_barangay(self):
        data = {**PROPOSAL, 'start_date': self.start.isoformat()}
        self.call(self.youth, 'post', '/api/programs/submissions/', data, expect=403)
        unverified = person('tmp.new@example.com', 'sk', barangay='Cotta', verified=False)
        self.call(unverified, 'post', '/api/programs/submissions/', data, expect=403)
        pk = self.propose(self.sk, barangay='Isabang', submitter_type='youth_org')
        record = ProgramSubmission.objects.get(pk=pk)
        self.assertEqual((record.barangay, record.submitter_type, record.organization), ('Cotta', 'sk', None))
        other = YouthOrganization.objects.get(name='Other Circle')
        self.call(self.leader, 'post', '/api/programs/submissions/', {**data, 'organization': other.pk}, expect=403)

    def test_incomplete_rejected_and_cancelled(self):
        pk = self.call(self.sk, 'post', '/api/programs/submissions/', {'submission_type': 'proposal', 'title': 'Half done'}, expect=201).data['id']
        r = self.call(self.sk, 'post', self.url(pk, 'submit'), {}, expect=400)
        self.assertIn('Proposed budget', r.data['detail'])
        full = self.propose(self.sk)
        self.call(self.sk, 'post', self.url(full, 'submit'), {}, expect=200)
        self.call(self.admin, 'post', self.url(full, 'reject'), {}, expect=400)
        self.call(self.admin, 'post', self.url(full, 'reject'), {'admin_notes': 'Outside the budget'}, expect=200)
        self.assertEqual(YouthProgram.objects.count(), 0)
        third = self.propose(self.sk)
        self.call(self.sk, 'post', self.url(third, 'submit'), {}, expect=200)
        self.call(self.admin, 'post', self.url(third, 'approve'), {}, expect=200)
        self.call(self.sk, 'post', self.url(third, 'cancel'), {'reason': 'Venue lost'}, expect=200)
        self.assertEqual(YouthProgram.objects.get().status, 'cancelled')

    def test_unplanned_reports_and_policies_keep_working(self):
        base = {'title': 'Surprise cleanup', 'category': 'environment', 'description': 'done last week', 'submission_type': 'ppa'}
        pk = self.call(self.sk, 'post', '/api/programs/submissions/', base, expect=201).data['id']
        # an activity report says when, where, what was done, who benefited, what came of it, how many and how much, with a file
        missing = self.call(self.sk, 'post', self.url(pk, 'submit'), {}, expect=400).data['detail']
        for label in ('Date conducted', 'Venue', 'Who benefited', 'participants', 'accomplishment report document'):
            self.assertIn(label, missing)
        tomorrow = (timezone.localdate() + dt.timedelta(days=1)).isoformat()
        done = {'objectives': 'Clean the creek', 'actual_start_date': tomorrow, 'location': 'Creek', 'actual_activities': 'Cleanup',
                'actual_beneficiaries': 'Residents', 'outcomes_narrative': 'Cleared', 'male_participants': 4, 'female_participants': 6, 'actual_disbursement': '500'}
        self.call(self.sk, 'patch', self.url(pk), done, expect=200)
        self.upload(pk, self.sk, 'completion_photo', 'p.pdf', PDF, 'application/pdf', expect=400)   # a photograph is a picture
        self.upload(pk, self.sk, 'attendance', 'a.pdf', PDF, 'application/pdf')
        self.upload(pk, self.sk, 'completion_document', 'report.pdf', PDF, 'application/pdf')
        self.assertIn('future', self.call(self.sk, 'post', self.url(pk, 'submit'), {}, expect=400).data['detail'])
        today = timezone.localdate().isoformat()
        self.call(self.sk, 'patch', self.url(pk), {'actual_start_date': today}, expect=200)
        sent = self.call(self.sk, 'post', self.url(pk, 'submit'), {}, expect=200).data
        self.assertEqual((sent['start_date'], sent['actual_participants'], sent['actual_activities']), (today, 10, 'Cleanup'))
        record = self.get(pk)
        self.assertEqual((record['status'], record['implementation_status'], record['registry_program']), ('pending', '', None))
        self.assertEqual(self.call(self.admin, 'post', self.url(pk, 'approve'), {}, expect=200).data['status_display'], 'Acknowledged')
        self.assertEqual(self.call(self.admin, 'post', self.url(pk, 'complete'), {}, expect=200).data['status'], 'completed')
        self.assertEqual(YouthProgram.objects.count(), 0)
        policy = self.call(self.leader, 'post', '/api/programs/submissions/', {'title': 'Resolution 1', 'submission_type': 'policy', 'policy_type': 'Resolution'}, expect=201).data['id']
        missing = self.call(self.leader, 'post', self.url(policy, 'submit'), {}, expect=400).data['detail']
        for label in ('Date passed', 'Brief description', 'policy document'):
            self.assertIn(label, missing)
        self.call(self.leader, 'patch', self.url(policy), {'policy_date_passed': timezone.localdate().isoformat(), 'description': 'Curfew rules'}, expect=200)
        self.upload(policy, self.leader, 'supporting', 'r1.pdf', PDF, 'application/pdf')
        self.call(self.leader, 'post', self.url(policy, 'submit'), {}, expect=200)
        note = Notification.objects.filter(user=self.admin, title__startswith='New policy report').get()
        self.assertEqual(note.link, f'/admin/projects?review={policy}')
        self.call(self.admin, 'post', self.url(policy, 'complete'), {}, expect=400)
        self.call(self.admin, 'post', self.url(policy, 'request-revision'), {'revision_notes': 'Attach the signed copy'}, expect=200)
        self.call(self.leader, 'post', self.url(policy, 'submit'), {}, expect=200)
        self.assertEqual(self.call(self.admin, 'post', self.url(policy, 'approve'), {}, expect=200).data['status_display'], 'Acknowledged')
        self.call(self.leader, 'post', self.url(policy, 'mark-in-progress'), {}, expect=400)

    def test_scenario_3_admin_programs_and_monitoring(self):
        made = self.call(self.admin, 'post', '/api/programs/', {'title': 'Citywide Youth Day', 'category': 'governance', 'description': 'x',
                                                                'submitter_type': '', 'is_published': True}, expect=201).data
        self.assertEqual(YouthProgram.objects.get(pk=made['id']).source, 'lydo')
        pk = self.whole_workflow(self.sk, 'sk')
        waiting = self.propose(self.sk_other)
        self.call(self.sk_other, 'post', self.url(waiting, 'submit'), {}, expect=200)
        data = self.call(self.admin, 'get', '/api/programs/submissions/monitoring/', expect=200).data
        cards = data['cards']
        self.assertEqual((cards['total_proposals'], cards['pending_reviews'], cards['approved'], cards['completed']), (2, 1, 1, 1))
        self.assertEqual(sorted((b['name'], b['count']) for b in data['by_barangay']), [('Cotta', 1), ('Isabang', 1)])
        self.assertEqual(data['by_organization'], [])
        a = data['accomplishment']
        self.assertEqual((a['expected_participants'], a['actual_participants'], a['proposed_budget'], a['actual_spent']), (40, 38, 12000.0, 11500.0))
        listed = {p['id']: p for p in self.call(self.admin, 'get', '/api/programs/').data['results']}
        self.assertEqual(listed[ProgramSubmission.objects.get(pk=pk).registry_program_id]['proposal_id'], pk)

    def test_who_may_delete(self):
        from apps.accounts.models import AuditLog

        report = self.call(self.sk, 'post', '/api/programs/submissions/', {'title': 'Made up', 'submission_type': 'ppa'}, expect=201).data['id']
        ProgramSubmission.objects.filter(pk=report).update(status='in_progress')
        self.assertTrue(self.get(report, self.sk)['can_delete'])
        self.call(self.sk_same, 'delete', self.url(report), expect=403)
        self.call(self.sk_other, 'delete', self.url(report), expect=404)
        self.call(self.sk, 'delete', self.url(report), expect=204)
        self.assertEqual(AuditLog.objects.filter(action='ppa_record_deleted').count(), 1)
        # a verified report and an approved PPA stay, unless LYDO removes them
        done = self.call(self.sk, 'post', '/api/programs/submissions/', {'title': 'Verified', 'submission_type': 'ppa'}, expect=201).data['id']
        ProgramSubmission.objects.filter(pk=done).update(status='completed')
        self.call(self.sk, 'delete', self.url(done), expect=403)
        self.call(self.admin, 'delete', self.url(done), expect=204)
        pk = self.propose(self.sk)
        self.call(self.sk, 'post', self.url(pk, 'submit'), {}, expect=200)
        self.call(self.admin, 'post', self.url(pk, 'approve'), {}, expect=200)
        self.call(self.sk, 'delete', self.url(pk), expect=403)
        self.call(self.sk, 'post', self.url(pk, 'cancel'), {'reason': 'x'}, expect=200)
        self.call(self.sk, 'delete', self.url(pk), expect=403)   # it is in the registry: LYDO's to remove
        self.call(self.admin, 'delete', self.url(pk), expect=204)
        self.assertEqual((ProgramSubmission.objects.count(), YouthProgram.objects.count()), (0, 0))
        self.assertTrue(Notification.objects.filter(user=self.sk, title='Record removed by LYDO').exists())

    @override_settings(MEDIA_ROOT=tempfile.mkdtemp())
    def test_deleting_removes_the_uploaded_files(self):
        pk = self.call(self.sk, 'post', '/api/programs/submissions/', {'title': 'With files', 'submission_type': 'policy'}, expect=201).data['id']
        sub = ProgramSubmission.objects.get(pk=pk)
        sub.file.save('resolution.pdf', SimpleUploadedFile('resolution.pdf', b'%PDF-1.4'))
        storage, name = sub.file.storage, sub.file.name
        self.assertTrue(storage.exists(name))
        with self.captureOnCommitCallbacks(execute=True):
            self.call(self.sk, 'delete', self.url(pk), expect=204)
        self.assertFalse(storage.exists(name))

    def test_a_proposal_needs_its_document_but_no_typed_description(self):
        pk = self.propose(self.sk, document=False, description='', objectives='', expected_result='')
        missing = self.call(self.sk, 'post', self.url(pk, 'submit'), {}, expect=400).data['detail']
        self.assertIn('proposal document', missing)
        self.assertNotIn('Objectives', missing)
        self.upload(pk, self.sk, 'main_proposal', 'proposal.pdf', PDF, 'application/pdf')
        self.call(self.sk, 'patch', self.url(pk), {'submitter_note': 'Please check the date.'}, expect=200)
        sent = self.call(self.sk, 'post', self.url(pk, 'submit'), {}, expect=200).data
        self.assertEqual(sent['submitter_note'], 'Please check the date.')

    def test_a_reminder_goes_once(self):
        pk = self.propose(self.sk)
        self.call(self.sk, 'post', self.url(pk, 'submit'), {}, expect=200)
        self.call(self.admin, 'post', self.url(pk, 'approve'), {}, expect=200)
        for _ in range(3):
            self.call(self.sk, 'get', '/api/programs/submissions/', expect=200)
        self.assertEqual(Notification.objects.filter(user=self.sk, title='PPA implementation approaching').count(), 1)
