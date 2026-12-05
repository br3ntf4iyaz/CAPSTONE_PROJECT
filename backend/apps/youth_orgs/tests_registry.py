import tempfile
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.notifications.models import Notification
from apps.verification.models import IDVerification

from .models import OrgDocument, YouthOrganization

User = get_user_model()
TMP = tempfile.mkdtemp()
R = '/api/youth-orgs/registry'


def pdf(name='doc.pdf'):
    return SimpleUploadedFile(name, b'%PDF-1.4 ' + b'x' * 200, content_type='application/pdf')


@override_settings(PRIVATE_MEDIA_ROOT=TMP, MEDIA_ROOT=TMP)
class RegistryWorkflowTests(TestCase):
    def setUp(self):
        self.leader = User.objects.create_user(email='lead@t.local', password='x', role='youth', is_active=True)
        self.other = User.objects.create_user(email='oth@t.local', password='x', role='youth', is_active=True)
        self.admin = User.objects.create_user(email='ad@t.local', password='x', role='lgu_admin', is_active=True)
        for u in (self.leader, self.other):
            IDVerification.objects.update_or_create(user=u, defaults={'status': 'approved'})

    def c(self, user=None):
        a = APIClient()
        if user:
            a.force_authenticate(User.objects.get(pk=user.pk))
        return a

    profile = dict(name='Test Youth Group', org_kind='yo', classification='community_based', date_established='2022-05-01', address='1 Test St',
                   barangay='Barangay 5', contact_phone='09170000000', contact_email='g@example.com', contact_person='Pres Ident',
                   advocacy='Clean air', purpose='Purpose text', activities='Activity text', primary_center='environment', centers=['environment'])

    def draft(self):
        r = self.c(self.leader).post(f'{R}/save/', self.profile, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        return r.data['id']

    def fill(self, oid, members=10, age=22):
        rows = [{'name': f'M{i}', 'age': age, 'gender': 'F', 'barangay': 'B5', 'residency': 'resident'} for i in range(members)]
        self.assertEqual(self.c(self.leader).put(f'{R}/{oid}/members/', {'members': rows}, format='json').status_code, 200)
        self.c(self.leader).put(f'{R}/{oid}/officers/', {'officers': [{'name': 'Pres', 'position': 'President', 'age': 24}]}, format='json')

    def upload_all(self, oid):
        for code in ('registration_form', 'cbl', 'officers', 'masterlist', 'endorsement', 'action_plan'):
            r = self.c(self.leader).post(f'{R}/{oid}/document/{code}/', {'file': pdf()}, format='multipart')
            self.assertEqual(r.status_code, 200, r.content)

    def submit(self, oid):
        return self.c(self.leader).post(f'{R}/{oid}/submit/', {'privacy_consent': True, 'accuracy_confirmed': True}, format='json')

    def test_the_whole_workflow(self):
        oid = self.draft()
        # not complete yet: the submit says what is missing, on the server
        r = self.submit(oid)
        self.assertEqual(r.status_code, 400)
        self.assertTrue(any('10 active members' in b for b in r.data['blockers']))
        self.assertTrue(any('Upload' in b for b in r.data['blockers']))
        self.fill(oid, members=9)
        self.upload_all(oid)
        self.assertEqual(self.submit(oid).status_code, 400)   # nine members
        self.fill(oid, members=10)
        self.assertEqual(self.c(self.leader).post(f'{R}/{oid}/submit/', {'accuracy_confirmed': True}, format='json').status_code, 400)  # no privacy consent
        r = self.submit(oid)
        self.assertEqual(r.status_code, 200, r.content)
        org = YouthOrganization.objects.get(pk=oid)
        self.assertEqual(org.app_status, 'pending_review')
        self.assertTrue(org.reference_number.startswith('LYDO-ORG-'))
        self.assertTrue(Notification.objects.filter(user=self.leader, title='Application received').exists())
        self.assertTrue(Notification.objects.filter(user=self.admin, title='Organization application to review').exists())
        self.assertFalse(org.is_active)    # nothing is public before LYDO decides
        # the leader cannot edit while it is with LYDO
        self.assertEqual(self.c(self.leader).post(f'{R}/{oid}/document/cbl/', {'file': pdf()}, format='multipart').status_code, 409)
        # only LYDO reviews
        self.assertEqual(self.c(self.leader).post(f'{R}/{oid}/review-doc/', {'code': 'cbl', 'status': 'verified'}, format='json').status_code, 400)
        a = self.c(self.admin)
        self.assertEqual(a.post(f'{R}/{oid}/start-review/').status_code, 200)
        # cannot approve before the documents are verified
        r = a.post(f'{R}/{oid}/approve/', {}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertTrue(any('Not verified yet' in b for b in r.data['blockers']))
        # a document that is wrong needs a reason
        self.assertEqual(a.post(f'{R}/{oid}/review-doc/', {'code': 'cbl', 'status': 'revision'}, format='json').status_code, 400)
        self.assertEqual(a.post(f'{R}/{oid}/review-doc/', {'code': 'cbl', 'status': 'revision', 'note': 'Election rules are missing.'}, format='json').status_code, 200)
        r = a.post(f'{R}/{oid}/return/', {'note': 'Please complete the CBL.'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(YouthOrganization.objects.get(pk=oid).app_status, 'returned')
        self.assertTrue(Notification.objects.filter(user=self.leader, title='Your application was returned').exists())
        # the leader sees the comment and must replace the flagged document
        d = self.c(self.leader).get(f'{R}/{oid}/detail/').data
        self.assertIn('Election rules', [x for x in d['documents'] if x['code'] == 'cbl'][0]['review_note'])
        self.assertEqual(self.submit(oid).status_code, 400)       # still flagged
        self.assertEqual(self.c(self.leader).post(f'{R}/{oid}/document/cbl/', {'file': pdf('cbl2.pdf')}, format='multipart').status_code, 200)
        self.assertEqual(self.submit(oid).status_code, 200)
        self.assertEqual(YouthOrganization.objects.get(pk=oid).app_status, 'resubmitted')
        # verify every uploaded document, then approve
        for code in ('registration_form', 'cbl', 'officers', 'masterlist', 'endorsement', 'action_plan'):
            self.assertEqual(a.post(f'{R}/{oid}/review-doc/', {'code': code, 'status': 'verified'}, format='json').status_code, 200)
        self.assertEqual(a.post(f'{R}/{oid}/approve/', {}, format='json').status_code, 200)
        org = YouthOrganization.objects.get(pk=oid)
        self.assertEqual((org.app_status, org.status, org.is_active, org.registration_category), ('approved', 'approved', True, 'lydo'))
        self.assertTrue(org.local_reg_number.startswith('LYDO-LR-'))
        self.assertEqual(org.registration_valid_until.year, timezone.localdate().year + 3)   # three-year policy
        self.assertEqual(org.nyc_status, 'not_endorsed')              # local approval is NOT NYC accreditation
        self.assertEqual(org.registration_number, '')
        # certificate: a real PDF for an approved record
        r = a.get(f'{R}/{oid}/certificate/')
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.content.startswith(b'%PDF'))
        v = self.c().get(f'{R}/verify/{org.certificate_number}/')
        self.assertEqual(v.status_code, 200)
        self.assertNotIn('address', v.json())
        # NYC tracking is separate and needs NYC's own confirmation to say registered
        self.assertEqual(a.post(f'{R}/{oid}/nyc/', {'status': 'registered'}, format='json').status_code, 400)
        self.assertEqual(a.post(f'{R}/{oid}/nyc/', {'status': 'endorsed', 'endorsed_at': '2026-01-05', 'endorsement_ref': 'E-1'}, format='json').status_code, 200)
        org.refresh_from_db()
        self.assertEqual(org.nyc_status, 'endorsed')
        self.assertNotEqual(org.registration_category, 'nyc')
        # suspension needs a reason, keeps a history and hides the organization
        self.assertEqual(a.post(f'{R}/{oid}/lifecycle/', {'action': 'suspend'}, format='json').status_code, 400)
        self.assertEqual(a.post(f'{R}/{oid}/lifecycle/', {'action': 'suspend', 'justification': 'Missing reports'}, format='json').status_code, 200)
        org.refresh_from_db()
        self.assertEqual((org.lifecycle, org.is_active), ('suspended', False))
        self.assertEqual(a.post(f'{R}/{oid}/lifecycle/', {'action': 'restore', 'justification': 'Complied'}, format='json').status_code, 200)
        recs = a.get(f'{R}/lifecycle-records/').json()
        self.assertEqual(len(recs), 2)
        # stats come from the records
        cards = a.get(f'{R}/stats/').json()['cards']
        self.assertEqual((cards['total'], cards['approved'], cards['endorsed']), (1, 1, 1))

    def test_privacy_and_access(self):
        oid = self.draft()
        self.fill(oid)
        self.upload_all(oid)
        url = f'{R}/{oid}/document/cbl/file/'
        self.assertEqual(self.c(self.leader).get(url).status_code, 200)
        self.assertEqual(self.c(self.admin).get(url).status_code, 200)
        self.assertEqual(self.c(self.other).get(url).status_code, 404)     # another leader
        self.assertEqual(self.c().get(url).status_code in (401, 403), True)
        self.assertEqual(self.c(self.other).get(f'{R}/{oid}/detail/').status_code, 404)
        self.assertEqual(self.c(self.leader).get(f'{R}/stats/').status_code, 403)
        self.assertEqual(self.c(self.leader).post(f'{R}/{oid}/approve/', {}, format='json').status_code, 400)
        # the stored file is not in the public media folder URL space and has a random name
        doc = OrgDocument.objects.get(organization_id=oid, code='cbl')
        self.assertNotIn('cbl', doc.file.name.split('/')[-1])

    def test_file_validation_and_minor_consent(self):
        oid = self.draft()
        bad = SimpleUploadedFile('x.exe', b'MZ' + b'0' * 50)
        self.assertEqual(self.c(self.leader).post(f'{R}/{oid}/document/cbl/', {'file': bad}, format='multipart').status_code, 400)
        fake = SimpleUploadedFile('x.pdf', b'not a pdf at all')
        self.assertEqual(self.c(self.leader).post(f'{R}/{oid}/document/cbl/', {'file': fake}, format='multipart').status_code, 400)
        rows = [{'name': f'M{i}', 'age': 16 if i == 0 else 22} for i in range(10)]
        r = self.c(self.leader).put(f'{R}/{oid}/members/', {'members': rows}, format='json')
        self.assertTrue(any('minor' in b for b in r.data['blockers']))
        rows[0]['guardian_consent'] = True
        rows[1]['age'] = 35      # too old for a YO
        r = self.c(self.leader).put(f'{R}/{oid}/members/', {'members': rows}, format='json')
        self.assertFalse(any('minor' in b for b in r.data['blockers']))
        self.assertTrue(any('YSO' in b for b in r.data['blockers']))

    def test_reject_needs_a_reason_and_old_approve_button_uses_the_same_rules(self):
        oid = self.draft()
        self.fill(oid)
        self.upload_all(oid)
        self.submit(oid)
        a = self.c(self.admin)
        self.assertEqual(a.post(f'/api/youth-orgs/{oid}/approve/', {}, format='json').status_code, 400)   # the old YORP button cannot skip the checks
        self.assertEqual(a.post(f'{R}/{oid}/reject/', {}, format='json').status_code, 400)
        self.assertEqual(a.post(f'/api/youth-orgs/{oid}/reject/', {'admin_notes': 'Not eligible.'}, format='json').status_code, 200)
        self.assertEqual(YouthOrganization.objects.get(pk=oid).app_status, 'rejected')

    def test_old_create_is_closed_for_leaders(self):
        r = self.c(self.leader).post('/api/youth-orgs/', {'name': 'X', 'classification': 'community_based', 'sub_classification': 'youth_org'}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.json()['code'], 'use_registration')

    def test_demo_organizations_are_flagged_and_do_not_mix_into_real_numbers(self):
        fake = YouthOrganization.objects.create(name='Young Entrepreneurs of Lucena', classification='community_based', sub_classification='youth_org',
                                                status='approved', is_active=True)
        self.assertEqual(call_command('seed_demo_orgs', '--yes', stdout=__import__('io').StringIO()), None)
        self.assertFalse(YouthOrganization.objects.filter(pk=fake.pk).exists())      # the fake listing is gone
        demos = YouthOrganization.objects.filter(is_demo=True)
        self.assertEqual(demos.count(), 3)
        call_command('seed_demo_orgs', '--yes', stdout=__import__('io').StringIO())   # again: no duplicates
        self.assertEqual(YouthOrganization.objects.filter(is_demo=True).count(), 3)
        self.assertEqual(sorted(demos.values_list('org_kind', flat=True)), ['yo', 'yo', 'yso'])
        a = self.c(self.admin)
        self.assertEqual(a.get(f'{R}/stats/?scope=actual').json()['cards']['total'], 0)
        self.assertEqual(a.get(f'{R}/stats/?scope=demo').json()['cards']['total'], 3)
        pub = self.c().get('/api/youth-orgs/').json()
        pub = pub['results'] if isinstance(pub, dict) else pub
        names = [o['name'] for o in pub]
        self.assertEqual(names, [])                          # demonstration records never appear in the public directory
        cert = a.get(f'{R}/{YouthOrganization.objects.get(is_demo=True, app_status="approved").pk}/certificate/')
        self.assertEqual(cert.status_code, 200)
        apps = a.get(f'{R}/applications/?scope=demo&status=returned').json()
        self.assertEqual(apps['count'], 1)
        self.assertEqual(a.get(f'{R}/applications/?scope=demo').json()['count'], 2)   # the approved demo is a Registered Organization, not an application any more
        self.assertEqual(len(a.get(f'{R}/registered/?scope=demo').json()), 1)

    def test_a_leader_real_org_counts_separately_from_demo(self):
        call_command('seed_demo_orgs', '--yes', stdout=__import__('io').StringIO())
        oid = self.draft()
        self.fill(oid)
        self.upload_all(oid)
        self.submit(oid)
        a = self.c(self.admin)
        self.assertEqual(a.get(f'{R}/stats/?scope=actual').json()['cards']['total'], 1)
        self.assertEqual(a.get(f'{R}/stats/').json()['cards']['total'], 4)

    def test_reports_renewal_lydc_and_opportunities(self):
        call_command('seed_demo_orgs', '--yes', stdout=__import__('io').StringIO())
        org = YouthOrganization.objects.get(is_demo=True, app_status='approved')
        org.submitted_by = self.leader
        org.save()
        c, a = self.c(self.leader), self.c(self.admin)
        # annual report (the demo already has last year's); a financial update keeps to a summary
        r = c.post(f'{R}/{org.pk}/reports/', {'kind': 'financial', 'year': 2026, 'title': 'Q1 update', 'amount_note': 'Spent 5,000 on supplies'}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        rid = r.data['id']
        self.assertEqual(a.post(f'{R}/reports/{rid}/review/', {'status': 'revision'}, format='json').status_code, 400)
        self.assertEqual(a.post(f'{R}/reports/{rid}/review/', {'status': 'accepted'}, format='json').status_code, 200)
        # renewal: the demo is due in 45 days; the leader submits, LYDO renews for the configured period
        self.assertEqual(a.patch(f'{R}/settings/', {'validity_years': 2}, format='json').json()['validity_years'], 2)
        self.assertEqual(c.post(f'{R}/{org.pk}/renew/', {'note': 'Same officers'}, format='json').status_code, 200)
        rn = a.get(f'{R}/renewals/').json()[0]['renewal']
        before = org.registration_valid_until
        self.assertEqual(a.post(f'{R}/renewals/{rn["id"]}/decide/', {'status': 'approved'}, format='json').status_code, 200)
        org.refresh_from_db()
        self.assertEqual(org.registration_valid_until.year, before.year + 2)
        # LYDC: a nomination gives no seat or vote by itself
        n = a.post(f'{R}/lydc/', {'organization': org.pk, 'representative': 'Rep One'}, format='json').json()
        self.assertFalse(n['eligible'])
        self.assertEqual(a.patch(f'{R}/lydc/{n["id"]}/', {'verified': True, 'eligible': True}, format='json').json()['eligible'], True)
        # capacity building: published and eligible opportunities show to the registered leader; no funding promise
        opp = a.post(f'{R}/opportunities/', {'title': 'Grant info', 'kind': 'grant', 'is_published': True, 'eligible_kind': 'yo'}, format='json').json()
        self.assertIn('no funding is promised', opp['note'].lower())
        titles = [o['title'] for o in c.get(f'{R}/opportunities/').json()]
        self.assertIn('Grant info', titles)
        self.assertEqual(self.c(self.other).get(f'{R}/opportunities/').json(), [])
        # the three-year reminder command tells the leader once
        org.registration_valid_until = timezone.localdate() + timedelta(days=10)
        org.save()
        call_command('send_renewal_reminders', stdout=__import__('io').StringIO())
        call_command('send_renewal_reminders', stdout=__import__('io').StringIO())
        self.assertEqual(Notification.objects.filter(user=self.leader, title='Registration renewal reminder').count(), 1)

    def test_report_reminder_only_for_the_owed_year_and_tells_the_leader(self):
        call_command('seed_demo_orgs', '--yes', stdout=__import__('io').StringIO())
        org = YouthOrganization.objects.get(is_demo=True, app_status='approved')
        org.submitted_by = self.leader
        org.save()
        a = self.c(self.admin)
        row = [r for r in a.get(f'{R}/registered/').json() if r['id'] == org.pk][0]
        self.assertTrue(row['report_owed'])          # registered in an earlier year
        self.assertEqual(self.c(self.leader).post(f'{R}/{org.pk}/remind-report/').status_code, 400)   # only LYDO
        self.assertEqual(a.post(f'{R}/{org.pk}/remind-report/').status_code, 200)
        self.assertTrue(Notification.objects.filter(user=self.leader, title='Annual accomplishment report reminder').exists())
        org.local_reg_date = timezone.localdate()     # registered this year: nothing is owed yet
        org.save()
        row = [r for r in a.get(f'{R}/registered/').json() if r['id'] == org.pk][0]
        self.assertFalse(row['report_owed'])

    def test_document_reviews_notify_whoever_registered_the_organization(self):
        # a youth organization leader, an SK official and a general youth can all register an organization, and all are told what LYDO decided
        for kind in ('youth_org_leader', 'sk', 'general_youth'):
            who = User.objects.create_user(email=f'{kind}@t.local', password='x', role='youth', youth_type=kind, is_active=True)
            IDVerification.objects.update_or_create(user=who, defaults={'status': 'approved'})
            self.leader = who
            self.profile = {**self.profile, 'name': f'Org of {kind}'}
            oid = self.draft()
            self.fill(oid)
            self.upload_all(oid)
            self.assertEqual(self.submit(oid).status_code, 200)
            a = self.c(self.admin)
            for code, status, note, title in (('cbl', 'revision', 'The election rules are missing.', 'Document needs revision'),
                                              ('officers', 'rejected', 'This is not the officers list.', 'Document rejected'),
                                              ('masterlist', 'revision', 'This document is missing or could not be opened.', 'Document needs revision'),
                                              ('action_plan', 'verified', '', 'Document verified')):
                r = a.post(f'{R}/{oid}/review-doc/', {'code': code, 'status': status, 'note': note}, format='json')
                self.assertEqual(r.status_code, 200, r.content)
                n = Notification.objects.filter(user=who, title=title).order_by('-id').first()
                self.assertIsNotNone(n, (kind, code))
                self.assertIn(OrgDocument.objects.get(organization_id=oid, code=code).name, n.message)
                if note:
                    self.assertIn(note, n.message)
                self.assertEqual(n.link, '/yorp-registration')
            # the person sees LYDO's comments on their own documents, before the application is returned
            docs = {d['code']: d for d in self.c(who).get(f'{R}/{oid}/detail/').data['documents']}
            self.assertEqual(docs['officers']['review_note'], 'This is not the officers list.')
            self.assertEqual(docs['cbl']['review_status'], 'revision')
            # returning and rejecting the whole application tell them too
            self.assertEqual(a.post(f'{R}/{oid}/return/', {'note': 'Please fix the documents.'}, format='json').status_code, 200)
            self.assertTrue(Notification.objects.filter(user=who, title='Your application was returned').exists())
            self.assertEqual(a.post(f'{R}/{oid}/reject/', {'note': 'Not eligible.'}, format='json').status_code, 200)
            self.assertTrue(Notification.objects.filter(user=who, title='Application not approved', message__contains='Not eligible.').exists())

    def test_a_rejected_organization_has_its_own_list_and_can_be_reopened(self):
        oid = self.draft()
        self.fill(oid)
        self.upload_all(oid)
        self.submit(oid)
        a = self.c(self.admin)
        self.assertEqual(a.post(f'{R}/{oid}/reject/', {'note': 'Documents are not valid.'}, format='json').status_code, 200)
        self.assertEqual(a.get(f'{R}/applications/').json()['count'], 0)                      # not among the open applications
        self.assertEqual(a.get(f'{R}/applications/?status=rejected').json()['count'], 1)      # it is in the Rejected Organizations list
        self.assertEqual(self.c(self.leader).post(f'{R}/{oid}/reopen/').status_code, 400)     # only LYDO
        self.assertEqual(a.post(f'{R}/{oid}/reopen/', {}, format='json').status_code, 200)
        org = YouthOrganization.objects.get(pk=oid)
        self.assertEqual((org.app_status, org.is_active), ('under_evaluation', False))
        self.assertTrue(Notification.objects.filter(user=self.leader, title='Your application is being reviewed again').exists())
        self.assertEqual(a.get(f'{R}/applications/').json()['count'], 1)
        self.assertEqual(a.post(f'{R}/{oid}/reopen/', {}, format='json').status_code, 409)   # only a rejected one


@override_settings(PRIVATE_MEDIA_ROOT=TMP, MEDIA_ROOT=TMP)
class DetailsAndLengthTests(TestCase):
    setUp = RegistryWorkflowTests.setUp
    c = RegistryWorkflowTests.c
    profile = RegistryWorkflowTests.profile
    draft = RegistryWorkflowTests.draft

    def approved(self):
        oid = self.draft()
        YouthOrganization.objects.filter(pk=oid).update(app_status='approved', status='approved', is_active=True, local_reg_number='LYDO-LR-1', description='My own About')
        return oid

    def save(self, oid, user=None, **changes):
        return self.c(user or self.leader).post(f'{R}/save/', {**self.profile, 'id': oid, **changes}, format='json')

    def test_advocacy_and_purpose_have_no_limit(self):
        long = 'We keep the faith alive through prayer, charity and care for the environment. ' * 60
        r = self.c(self.leader).post(f'{R}/save/', {**self.profile, 'advocacy': long, 'purpose': long * 2}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual((r.data['advocacy'], r.data['purpose']), (long.strip(), (long * 2).strip()))

    def test_an_approved_organization_edits_its_details_and_lydo_is_told(self):
        oid = self.approved()
        self.assertTrue(self.c(self.leader).get(f'{R}/{oid}/detail/').data['can_edit_details'])
        r = self.save(oid, advocacy='Clean rivers', contact_phone='09998887777', org_kind='yso', classification='faith_based')
        self.assertEqual(r.status_code, 200, r.content)
        org = YouthOrganization.objects.get(pk=oid)
        self.assertEqual((org.advocacy, org.contact_phone), ('Clean rivers', '09998887777'))
        # still approved; the approved type, affiliation and the public "About" are not touched
        self.assertEqual((org.app_status, org.status, org.org_kind, org.classification, org.description), ('approved', 'approved', 'yo', 'community_based', 'My own About'))
        note = Notification.objects.get(user=self.admin, title='Organization details updated')
        self.assertIn('Primary advocacy', note.message)
        self.assertIn('Clean air -> Clean rivers', org.registry_events.get(action='details updated by the organization').note)
        self.assertEqual(self.save(oid, advocacy='Clean rivers', contact_phone='09998887777').status_code, 200)   # nothing new: no second notice
        self.assertEqual(Notification.objects.filter(user=self.admin, title='Organization details updated').count(), 1)

    def test_what_stays_closed(self):
        oid = self.approved()
        self.assertEqual(self.save(oid, advocacy='').status_code, 400)             # a required detail cannot be emptied
        self.assertEqual(self.save(oid, user=self.other).status_code, 404)         # only whoever registered it
        for state, code in (('pending_review', 409), ('rejected', 409)):
            YouthOrganization.objects.filter(pk=oid).update(app_status=state)
            self.assertEqual(self.save(oid, advocacy='x').status_code, code, state)
        YouthOrganization.objects.filter(pk=oid).update(app_status='approved', lifecycle='revoked')
        self.assertEqual(self.save(oid, advocacy='x').status_code, 409)

    def test_my_organizations_carries_what_the_page_shows(self):
        oid = self.approved()
        row = [x for x in self.c(self.leader).get('/api/youth-orgs/my-submissions/').data if x['id'] == oid][0]
        self.assertEqual((row['status'], row['local_reg_number'], row['pending_applications'], row['members'], row['logo_url']), ('approved', 'LYDO-LR-1', 0, 0, None))
