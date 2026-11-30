"""Clean the youth organization directory and install the three FICTIONAL demonstration organizations for the thesis defense.

1. Removes the made-up organizations that earlier seed scripts put in the directory (by exact name, and only while nobody registered them:
   an organization that has a leader account, or a registry record, is never touched).
2. Creates (or refreshes) three clearly marked demonstration organizations, flagged is_demo = True. They are not real, not registered,
   not NYC accredited. Their documents are generated placeholders stamped "SAMPLE / FOR THESIS DEMONSTRATION ONLY".

    python manage.py seed_demo_orgs            # shows what it would remove, changes nothing
    python manage.py seed_demo_orgs --yes      # removes the fake listings and installs the demo organizations

Safe to run again.
"""
import io
from datetime import timedelta

from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from apps.youth_orgs.models import (
    OrgDocument, OrgLydcNomination, OrgMemberRecord, OrgOfficerRecord, OrgOpportunity, OrgRegistryEvent, OrgReport, YouthOrganization,
    ensure_registry_documents,
)
from apps.youth_orgs.registry import next_registry_number

FAKE_NAMES = [
    # seed_youth_orgs.py
    'Lucena City National High School Student Council', 'University of Lucena Youth Alliance', 'STI College Lucena Junior Innovators Club',
    'Quezon National High School Peer Leaders', 'Lucena Youth Environmental Network', 'Lucena City Youth Sports Federation',
    'Young Entrepreneurs of Lucena', 'Kabataang Artisano ng Lucena', 'Lucena Youth Mental Health Advocates',
    'Catholic Youth Organization — Lucena Diocese', 'Iglesia ni Cristo Youth — Lucena Locale', 'Gawad Kalinga Youth Volunteers — Lucena',
    # add_public_orgs.py (entered from web pages but never confirmed by LYDO)
    'Supreme Student Council - SLSU Lucena Campus', 'University Collegiate Student Council - MSEUF', 'Kaya Natin! Youth - Lucena',
    'Rotaract Club of Metro Lucena',
    # seed_data.py
    'Barangay 1 SK Council', 'Barangay 3 SK Council', 'Barangay 9 SK Council',
    'Lucena Youth Advocates', 'Green Youth', 'St. Ferdinand Youth Ministry',
]

NOTE = 'DEMO ONLY – NOT AN OFFICIALLY REGISTERED ORGANIZATION'

DEMOS = [
    dict(
        name='Lucena Youth Environmental Advocates (DEMO)', kind='yo', affiliation='community_based', barangay='Gulang-Gulang',
        advocacy='Environmental Protection', center='environment', centers=['environment', 'citizenship'],
        description='A fictional youth organization focused on environmental awareness, community clean-up initiatives, and sustainable development.',
        activities='Sample activities: monthly clean-up drive, tree-planting day, waste segregation seminar.',
        stage='registered', members=12, minors=2, accent='emerald',
    ),
    dict(
        name='Lucena Youth Health and Wellness Network (DEMO)', kind='yo', affiliation='school_based', barangay='Ilayang Iyam',
        advocacy='Health', center='health', centers=['health'],
        description='A fictional organization promoting youth health awareness, wellness education, and community health initiatives.',
        activities='Sample activities: mental health talks, fun run, first-aid training.',
        stage='returned', members=11, minors=1, accent='rose',
    ),
    dict(
        name='Lucena Youth Education and Development Association (DEMO)', kind='yso', affiliation='faith_based', barangay='Mayao Crossing',
        advocacy='Education', center='education', centers=['education', 'economic'],
        description='A fictional youth-serving organization supporting educational opportunities, youth development, and learning programs.',
        activities='Sample activities: tutoring sessions, scholarship information drive, livelihood skills workshop.',
        stage='pending', members=14, minors=0, accent='amber',
    ),
]


def placeholder_pdf(title, org_name):
    from reportlab.lib.pagesizes import A4
    from reportlab.pdfgen import canvas
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    w, h = A4
    c.setFont('Helvetica-Bold', 18)
    c.drawCentredString(w / 2, h - 120, title)
    c.setFont('Helvetica', 12)
    c.drawCentredString(w / 2, h - 150, org_name)
    c.drawCentredString(w / 2, h - 180, 'Synthetic content. This is not a real document.')
    c.saveState()
    c.setFillColorRGB(0.85, 0.1, 0.1, alpha=0.25)
    c.setFont('Helvetica-Bold', 40)
    c.translate(w / 2, h / 2)
    c.rotate(35)
    c.drawCentredString(0, 0, 'SAMPLE / FOR THESIS')
    c.drawCentredString(0, -50, 'DEMONSTRATION ONLY')
    c.restoreState()
    c.save()
    return buf.getvalue()


class Command(BaseCommand):
    help = 'Remove the fake directory listings and install the three fictional demonstration organizations.'

    def add_arguments(self, parser):
        parser.add_argument('--yes', action='store_true', help='Really remove and install (without it, only lists what would be removed).')
        parser.add_argument('--all-unclaimed', action='store_true',
                            help='Also remove EVERY other listing that no leader registered and that did not go through the registration process '
                                 '(use it only when LYDO confirms none of them is a genuine organization).')

    def handle(self, *args, **opts):
        unclaimed = YouthOrganization.objects.filter(submitted_by__isnull=True, org_kind='', is_demo=False)
        doomed = unclaimed if opts['all_unclaimed'] else unclaimed.filter(name__in=FAKE_NAMES)
        others = unclaimed.exclude(pk__in=doomed.values('pk'))
        if others.exists():
            self.stdout.write('Other listings nobody registered through the system (KEPT; review them, or run again with --all-unclaimed):')
            for o in others:
                self.stdout.write(f'  ? {o.name}')
        self.stdout.write(f'Fake listings that would be removed ({doomed.count()}):')
        for o in doomed:
            self.stdout.write(f'  - {o.name}')
        if not opts['yes']:
            self.stdout.write('Nothing changed. Run again with --yes to remove them and install the three demonstration organizations.')
            return
        with transaction.atomic():
            doomed.delete()
            for d in DEMOS:
                self.install(d)
            if not OrgOpportunity.objects.filter(title__startswith='[DEMO]').exists():
                OrgOpportunity.objects.create(title='[DEMO] Sample youth leadership training', kind='training', is_published=True,
                                              description='A sample opportunity to show how LYDO publishes capacity-building activities. Not a real event.',
                                              eligibility='Sample eligibility: registered organizations. Subject to actual program availability and approval; no funding is promised.')
        self.stdout.write(self.style.SUCCESS('Done. Three demonstration organizations are installed, flagged DEMO ONLY.'))

    def install(self, d):
        today = timezone.localdate()
        org = YouthOrganization.objects.filter(name=d['name']).first() or YouthOrganization(name=d['name'])
        org.is_demo = True
        org.org_kind = d['kind']
        org.classification = d['affiliation']
        org.sub_classification = 'youth_org' if d['kind'] == 'yo' else 'youth_serving'
        org.barangay = d['barangay']
        org.address = 'Synthetic address (demo), ' + d['barangay'] + ', Lucena City'
        org.contact_person = 'Demo Representative'
        org.contact_email = 'demo-only@example.invalid'
        org.contact_phone = '09000000000'
        org.date_established = today - timedelta(days=1200)
        org.advocacy, org.primary_center, org.centers = d['advocacy'], d['center'], d['centers']
        org.purpose = d['description']
        org.description = f'{NOTE}. {d["description"]}'
        org.activities = d['activities']
        org.accent = d['accent']
        org.accepting_members = False
        org.application_mode = 'contact'
        org.how_to_join = 'This is a demonstration organization and does not accept members.'
        org.privacy_consent_at = org.accuracy_confirmed_at = timezone.now()
        org.submitted_at = timezone.now() - timedelta(days=30)
        stage = d['stage']
        org.status = 'approved' if stage == 'registered' else 'pending'
        org.is_active = stage == 'registered'
        org.app_status = {'registered': 'approved', 'returned': 'returned', 'pending': 'pending_review'}[stage]
        org.save()
        org.reference_number = org.reference_number or f'DEMO-ORG-{timezone.now().year}-{org.pk:05d}'
        org.save(update_fields=['reference_number'])

        org.member_records.all().delete()
        org.officer_records.all().delete()
        people = []
        for i in range(1, d['members'] + 1):
            age = 16 if i <= d['minors'] else 17 + (i * 2) % 13
            people.append(OrgMemberRecord(organization=org, name=f'Sample Member {i:02d} (demo)', age=age, gender='Female' if i % 2 else 'Male',
                                          barangay=d['barangay'], residency='student' if i % 3 == 0 else 'resident',
                                          school='Sample School (demo)' if i % 3 == 0 else '', guardian_consent=age < 18))
        OrgMemberRecord.objects.bulk_create(people)
        OrgOfficerRecord.objects.bulk_create([
            OrgOfficerRecord(organization=org, name='Sample President (demo)', position='President', age=24, barangay=d['barangay'], contact='09000000000'),
            OrgOfficerRecord(organization=org, name='Sample Secretary (demo)', position='Secretary', age=22, barangay=d['barangay'], contact='09000000001'),
            OrgOfficerRecord(organization=org, name='Sample Adviser (demo)', position='Adviser', is_adviser=True, age=41 if d['kind'] == 'yso' else 33,
                             barangay=d['barangay'], contact='09000000002'),
        ])
        ensure_registry_documents(org)
        for doc in org.documents.all():
            if doc.code == 'sec':
                continue
            if not doc.file:
                doc.file.save('sample.pdf', ContentFile(placeholder_pdf(doc.name, org.name)), save=False)
                doc.original_name = f'SAMPLE-{doc.code}.pdf'
                doc.uploaded_at = timezone.now() - timedelta(days=29)
            doc.review_status = 'verified' if stage == 'registered' else 'pending'
            doc.review_note = ''
            if stage == 'returned' and doc.code == 'cbl':
                doc.review_status = 'revision'
                doc.review_note = 'Sample comment: the Constitution and By-Laws is missing the election procedures. Please submit the complete version.'
            elif stage == 'returned' and doc.code in ('registration_form', 'officers'):
                doc.review_status = 'verified'
            doc.save()
        org.registry_events.all().delete()
        ev = lambda a, f, t, n='': OrgRegistryEvent.objects.create(organization=org, kind='application', action=a, from_value=f, to_value=t, note=n)
        ev('submitted', 'draft', 'pending_review')
        if stage in ('registered', 'returned'):
            ev('review started', 'pending_review', 'under_evaluation')
        if stage == 'returned':
            org.admin_notes = 'Sample comment: the Constitution and By-Laws is missing the election procedures. Please submit the complete version.'
            org.save(update_fields=['admin_notes'])
            ev('returned for compliance', 'under_evaluation', 'returned', org.admin_notes)
        if stage == 'registered':
            org.local_reg_number = org.local_reg_number or next_registry_number('DEMO-LR', 'local_reg_number')
            org.certificate_number = org.certificate_number or next_registry_number('DEMO-CERT', 'certificate_number')
            org.local_reg_date = today - timedelta(days=1095 - 45)         # three years minus 45 days: its renewal is due soon
            org.registration_valid_until = today + timedelta(days=45)
            org.registration_category = 'lydo'
            org.nyc_status, org.nyc_endorsement_ref, org.nyc_endorsed_at = 'submitted', 'DEMO-NYC-END-0001', today - timedelta(days=10)
            org.nyc_remarks = 'Sample tracking only. NOT a real endorsement; NYC has not confirmed anything.'
            org.save()
            ev('approved', 'under_evaluation', 'approved', 'Sample approval for LOCAL registration.')
            OrgRegistryEvent.objects.create(organization=org, kind='nyc', action='NYC status', from_value='not_endorsed', to_value='submitted',
                                            note='Sample endorsement tracking (demo).')
            OrgReport.objects.get_or_create(organization=org, kind='annual', year=today.year - 1, defaults=dict(
                title='Sample annual accomplishment report (demo)', activities='Sample: 4 clean-up drives, 1 tree planting.',
                description='Synthetic report for the demonstration.', beneficiaries=180, accomplishments='Sample accomplishments.',
                challenges='Sample challenges.', status='accepted'))
            if not org.lydc_nominations.exists():
                OrgLydcNomination.objects.create(organization=org, representative='Sample President (demo)', position='President', contact='09000000000',
                                                 nominated_at=today - timedelta(days=5), remarks='Sample nomination. No council seat or vote is implied.')
        self.stdout.write(f'  installed: {org.name}')
