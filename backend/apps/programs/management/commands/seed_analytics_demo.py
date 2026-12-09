"""Sample numbers for the Analytics page, so its charts are not empty during a demo or defense.

    python manage.py seed_analytics_demo            # adds the sample programs and reports (skips if they are already there)
    python manage.py seed_analytics_demo --remove   # deletes every sample record this command made, and nothing else

What it adds (all of 2025 and 2026 up to today):
  * LYDO programs with male and female participants: "Participants by Month", the stat tiles, "Most Active Category"
    and "Programs by Category". They are NOT published, so the public site never lists them.
  * Activity reports (no proposal) already accepted by LYDO: "Gender Breakdown of Recent Accomplishment Reports".
  * Project Monitoring: PPA proposals at every stage (review, implementation, accomplishment), policies, and activity
    reports still waiting for LYDO.
  * SK compliance records of this year for every barangay (CBYDP, ABYIP, Annual Budget, RCB per quarter, MIL per month), in a mix
    of Verified, Submitted, Under Verification and Returned: "SK Compliance Monitoring" and the SK charts of Analytics. None is
    Published, so nothing reaches the public FPDPB. They have no file: opening one says the file was not found.

Every record carries the DEMO_MARK in its description, which is how --remove finds them. Real records are never touched.
"""
import random
from datetime import date, datetime, time, timedelta

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.compliance import sk_compliance as sk
from apps.compliance.models import SKComplianceRecord
from apps.programs.models import ProgramSubmission, SubmissionReviewLog, YouthProgram
from apps.sk_requirements.models import SKBarangay, SKRequirement
from apps.sk_requirements.states import MONITORED
from apps.youth_orgs.models import YouthOrganization

DEMO_MARK = '[Sample data for the analytics demo]'

BARANGAYS = ['Barangay 1', 'Barangay 5', 'Barangay 10', 'Dalahican', 'Gulang-Gulang', 'Ibabang Dupay', 'Ilayang Dupay',
             'Mayao Castillo', 'Market View', 'Cotta', 'Talao-Talao', 'Ibabang Iyam', 'Isabang', 'Domoit']

# (title, category, second category or '')
PROGRAMS = [
    ('Youth Leadership Summit', 'governance', 'active_citizenship'),
    ('Barangay Clean-Up Drive', 'environment', ''),
    ('Mangrove Planting Activity', 'environment', 'agriculture'),
    ('Mental Health Awareness Forum', 'health', ''),
    ('Teenage Pregnancy Prevention Seminar', 'health', 'social_inclusion'),
    ('Basketball League for Peace', 'peace_building', 'active_citizenship'),
    ('Anti-Illegal Drugs Youth Caravan', 'peace_building', ''),
    ('Free Tutorial Program', 'education', ''),
    ('Reading Camp for Out-of-School Youth', 'education', 'social_inclusion'),
    ('Financial Literacy Workshop', 'economic', 'education'),
    ('Livelihood Training: Food Processing', 'economic', ''),
    ('Urban Gardening for Youth', 'agriculture', 'environment'),
    ('PWD Youth Inclusion Day', 'social_inclusion', ''),
    ('Overseas Employment Orientation', 'global_mobility', 'economic'),
    ('SK Budget Transparency Forum', 'governance', ''),
    ('Youth Volunteers Blood Drive', 'health', 'active_citizenship'),
    ('Disaster Preparedness Training', 'peace_building', 'environment'),
    ('Digital Skills Bootcamp', 'education', 'economic'),
    ('Linggo ng Kabataan Celebration', 'active_citizenship', ''),
    ('Coastal Clean-Up Day', 'environment', ''),
]

# reports SK councils sent and LYDO accepted: (title, category)
REPORTS = [
    ('Sports Fest Accomplishment Report', 'peace_building'),
    ('Feeding Program Accomplishment Report', 'health'),
    ('Tree Planting Accomplishment Report', 'environment'),
    ('Youth Assembly Accomplishment Report', 'governance'),
    ('School Supplies Drive Accomplishment Report', 'education'),
    ('Skills Training Accomplishment Report', 'economic'),
    ('Anti-Bullying Seminar Accomplishment Report', 'social_inclusion'),
    ('Clean and Green Accomplishment Report', 'environment'),
    ('Drug Awareness Seminar Accomplishment Report', 'peace_building'),
    ('Youth Health Caravan Accomplishment Report', 'health'),
    ('Values Formation Camp Accomplishment Report', 'active_citizenship'),
    ('Agri-Youth Training Accomplishment Report', 'agriculture'),
]


class Command(BaseCommand):
    help = 'Add (or with --remove, delete) sample programs and accepted reports so the Analytics charts have data.'

    def add_arguments(self, parser):
        parser.add_argument('--remove', action='store_true', help='Delete the sample records instead of adding them.')

    def handle(self, *args, remove=False, **opts):
        programs = YouthProgram.objects.filter(description__startswith=DEMO_MARK)
        reports = ProgramSubmission.objects.filter(description__startswith=DEMO_MARK)
        compliance = SKComplianceRecord.objects.filter(description__startswith=DEMO_MARK)
        if remove:
            with transaction.atomic():
                n_reports = reports.delete()[0]
                n_programs = programs.delete()[0]
                n_compliance = compliance.delete()[0]
                for req in self._demo_requirements():
                    req.status, req.submitted_at, req.reviewed_at, req.reviewed_by, req.review_remarks = 'pending', None, None, None, ''
                    req.notes = req.notes[len(DEMO_MARK):].strip()   # whatever note was there before comes back
                    req.save(update_fields=['status', 'submitted_at', 'reviewed_at', 'reviewed_by', 'review_remarks', 'notes', 'updated_at'])
                    n_compliance += 1
            self.stdout.write(self.style.SUCCESS(
                f'Removed the analytics sample data ({n_programs} program record(s), {n_reports} report record(s), '
                f'{n_compliance} SK compliance record(s)).'))
            return
        if not (programs.exists() or reports.exists()):
            self._programs_and_reports()
        else:
            self.stdout.write('The sample programs and reports are already there.')
        if not reports.filter(submission_type__in=('proposal', 'policy')).exists():
            self._ppa_monitoring()
        else:
            self.stdout.write('The sample PPA proposals and policies are already there.')
        if not (compliance.exists() or self._demo_requirements().exists()):
            self._sk_compliance()
            self._other_requirements()
        else:
            self.stdout.write('The sample SK compliance records are already there.')
        self.stdout.write('Remove all of it with: python manage.py seed_analytics_demo --remove')

    def _sk_compliance(self):
        """This year's periods for every barangay. Each barangay gets its own diligence, so the table is not uniform."""
        User = get_user_model()
        reviewer = User.objects.filter(role__in=('lgu_admin', 'super_admin'), is_active=True).first()
        rng = random.Random(33)
        today = timezone.localdate()
        year = today.year
        statuses = ['verified', 'submitted', 'under_verification', 'returned']
        made = 0
        with transaction.atomic():
            for b in SKBarangay.objects.order_by('barangay_name'):
                diligence = rng.choice([0.95, 0.9, 0.8, 0.7, 0.55, 0.4])
                for slot in [s for c in sk.CATEGORIES for s in sk.slots_for(c['key'], year)]:
                    if slot['start'] > today:
                        continue  # a period that has not begun yet
                    single = sk.CATEGORY_BY_KEY[slot['category']]['kind'] == 'single'
                    current = not single and slot['end'] >= today  # the period still running: usually just sent, not checked yet
                    if rng.random() > (diligence * (0.6 if current else 1)):
                        continue  # not submitted
                    roll = rng.random()
                    if current:
                        status = 'submitted' if roll < 0.7 else 'under_verification'
                    else:
                        status = statuses[0] if roll < diligence else rng.choice(statuses[1:])
                    if single:
                        sent_day = date(year, rng.randint(1, 3), rng.randint(1, 28))
                    elif current:
                        sent_day = today - timedelta(days=rng.randint(0, 3))
                    else:
                        sent_day = min(slot['end'] + timedelta(days=rng.randint(1, 10)), today)
                    sent = timezone.make_aware(datetime.combine(sent_day, time(rng.randint(8, 16), rng.choice([0, 15, 30, 45]))))
                    none = slot['category'] == 'monthly_pr' and rng.random() < 0.25
                    reviewed = status != 'submitted'
                    SKComplianceRecord.objects.create(
                        barangay=b, category=slot['category'], year=year, quarter=slot['quarter'], month=slot['month'],
                        period_end_year=year + 2 if slot['category'] == 'cbydp' else None,
                        title=sk.CATEGORY_BY_KEY[slot['category']]['label'], is_none_declaration=none,
                        description=f'{DEMO_MARK} {slot["label"]}',
                        status=status, submitted_at=sent,
                        reviewed_by=reviewer if reviewed else None, reviewed_at=sent + timedelta(days=2) if reviewed else None,
                        review_remarks='Please attach the signed copy.' if status == 'returned' else '',
                    )
                    made += 1
        self.stdout.write(self.style.SUCCESS(f'Added {made} sample SK compliance records for {year}.'))

    def _ppa_monitoring(self):
        """Project Monitoring: PPA proposals at every stage, policies, and activity reports still waiting for LYDO."""
        User = get_user_model()
        sender = (User.objects.filter(role='youth', youth_type='sk', is_active=True).first()
                  or User.objects.filter(is_superuser=True).first())
        reviewer = User.objects.filter(role__in=('lgu_admin', 'super_admin'), is_active=True).first() or sender
        if sender is None:
            raise CommandError('There is no SK account or superuser to put as the sender of the sample proposals.')
        org = YouthOrganization.objects.order_by('id').first()
        rng = random.Random(7)
        today = timezone.localdate()
        now = timezone.now()

        def at(days_ago, hour=9):
            return timezone.make_aware(datetime.combine(today - timedelta(days=days_ago), time(hour, rng.choice([0, 15, 30, 45]))))

        def make(kind, title, cat, days_ago, status, by_org=False, **extra):
            barangay = rng.choice(BARANGAYS)
            sent = at(days_ago)
            held = (sent + timedelta(days=rng.randint(10, 30))).date()
            people = rng.randint(40, 150)
            fields = dict(
                submission_type=kind, submitter_type='youth_org' if by_org and org else 'sk', submitted_by=sender,
                organization=org if by_org else None, barangay='' if by_org and org else barangay,
                title=title if by_org and org else f'SK {barangay} {title}', description=f'{DEMO_MARK} {title}.', category=cat,
                objectives=f'To carry out the {title.lower()} for the youth of the barangay.',
                target_beneficiaries='Youth aged 15 to 30', start_date=held, end_date=held, location=barangay,
                expected_participants=people, estimated_budget=rng.choice([15000, 25000, 30000, 50000, 75000]),
                responsible='SK Chairperson', status=status,
            )
            fields.update(extra)
            if status not in ('pending',):
                fields.setdefault('reviewed_by', reviewer)
                fields.setdefault('reviewed_at', sent + timedelta(days=2))
            sub = ProgramSubmission.objects.create(**fields)
            ProgramSubmission.objects.filter(pk=sub.pk).update(submitted_at=sent)
            log = SubmissionReviewLog.objects.create(submission=sub, action='submitted', actor=sender)
            SubmissionReviewLog.objects.filter(pk=log.pk).update(created_at=sent)
            return sub, sent, held, people

        def approved(title, cat, days_ago, stage, by_org=False):
            sub, sent, held, people = make('proposal', title, cat, days_ago, 'approved', by_org)
            program = YouthProgram.objects.create(
                title=sub.title, category=cat, status={'not_started': 'upcoming', 'ongoing': 'ongoing'}.get(stage, 'completed'),
                submitter_type=sub.submitter_type, source=sub.submitter_type, organization=sub.organization, barangay=sub.barangay,
                description=sub.description, start_date=held, end_date=held, location=sub.location, submitted_by=sender, is_published=False)
            upd = dict(registry_program=program, implementation_status=stage, approved_at=sent + timedelta(days=2))
            if stage == 'ongoing':
                upd.update(progress_percent=rng.choice([30, 50, 70]), progress_notes='Preparations and venue are set.',
                           progress_updated_at=now - timedelta(days=2), actual_start_date=held)
            if stage in ('completion_submitted', 'completed'):
                actual = people + rng.randint(-10, 25)
                male = actual // 2 + rng.randint(-8, 8)
                upd.update(progress_percent=100, actual_start_date=held, actual_end_date=held, actual_participants=actual,
                           male_participants=male, female_participants=actual - male,
                           actual_activities='Orientation, workshop proper and closing program.',
                           outcomes_narrative='The activity was held as planned and the participants gave good feedback.',
                           actual_disbursement=sub.estimated_budget - rng.choice([0, 1500, 3200]),
                           completion_submitted_at=timezone.make_aware(datetime.combine(held + timedelta(days=3), time(14))))
            if stage == 'completed':
                upd.update(completed_at=timezone.make_aware(datetime.combine(held + timedelta(days=6), time(10))),
                           completion_notes='Verified by LYDO.')
            ProgramSubmission.objects.filter(pk=sub.pk).update(**upd)

        n = 0
        with transaction.atomic():
            # 1. Proposal Review
            for title, cat, days, status in [
                ('Youth Mental Health Caravan Proposal', 'health', 3, 'pending'),
                ('Barangay Sports League Proposal', 'peace_building', 5, 'pending'),
                ('Out-of-School Youth Tutorial Proposal', 'education', 8, 'pending'),
                ('Coastal Clean-Up Proposal', 'environment', 12, 'resubmitted'),
                ('Youth Entrepreneurship Fair Proposal', 'economic', 20, 'revision_requested'),
                ('Leadership Camp Proposal', 'governance', 26, 'revision_requested'),
                ('Inter-Barangay Concert Proposal', 'active_citizenship', 40, 'rejected'),
                ('Summer Swimming Lessons Proposal', 'health', 55, 'cancelled'),
            ]:
                extra = {}
                if status == 'revision_requested':
                    extra['revision_notes'] = 'Please attach the detailed budget breakdown.'
                if status == 'rejected':
                    extra['admin_notes'] = 'Not part of the approved ABYIP for this year.'
                make('proposal', title, cat, days, status, by_org=(n % 3 == 2), **extra)
                n += 1
            # 2. Implementation and 3. Accomplishment Review
            for title, cat, days, stage in [
                ('Digital Literacy Workshop', 'education', 15, 'not_started'),
                ('Tree Growing Activity', 'environment', 18, 'not_started'),
                ('Youth Health Fair', 'health', 35, 'ongoing'),
                ('Values Formation Seminar', 'active_citizenship', 45, 'ongoing'),
                ('Livelihood Skills Training', 'economic', 60, 'completion_submitted'),
                ('Anti-Drug Abuse Symposium', 'peace_building', 70, 'awaiting_verification'),
                ('Youth Volunteer Blood Drive', 'health', 90, 'completed'),
                ('SK Youth Assembly', 'governance', 110, 'completed'),
                ('Urban Gardening Program', 'agriculture', 130, 'completed'),
            ]:
                approved(title, cat, days, stage, by_org=(n % 4 == 3))
                n += 1
            # Activities Without Proposal: reports that still wait for LYDO
            for title, cat, days, status in [
                ('Christmas Gift-Giving Activity Report', 'social_inclusion', 4, 'pending'),
                ('Barangay Clean-Up Drive Activity Report', 'environment', 9, 'pending'),
                ('Youth Fun Run Activity Report', 'health', 16, 'revision_requested'),
            ]:
                make('ppa', title, cat, days, status, male_participants=rng.randint(20, 60), female_participants=rng.randint(20, 60),
                     revision_notes='Please add the attendance sheet.' if status == 'revision_requested' else '')
                n += 1
            # Policy
            for title, ptype, days, status in [
                ('Ordinance on Youth Curfew Hours', 'Ordinance', 6, 'pending'),
                ('Resolution Supporting the Local Youth Development Plan', 'Resolution', 10, 'pending'),
                ('Resolution Creating the SK Committee on Education', 'Resolution', 30, 'approved'),
                ('Ordinance Promoting Youth Volunteerism', 'Ordinance', 50, 'approved'),
                ('Resolution on the Youth Sports Program', 'Resolution', 65, 'revision_requested'),
                ('Ordinance on Youth Night Market', 'Ordinance', 80, 'rejected'),
            ]:
                make('policy', title, 'governance', days, status, policy_type=ptype,
                     policy_date_passed=today - timedelta(days=days + 7),
                     revision_notes='Please attach the signed copy of the resolution.' if status == 'revision_requested' else '',
                     admin_notes='This is outside the powers of the SK.' if status == 'rejected' else '')
                n += 1
        self.stdout.write(self.style.SUCCESS(f'Added {n} sample PPA proposals, policies and activity reports for Project Monitoring.'))

    @staticmethod
    def _demo_requirements():
        return SKRequirement.objects.filter(notes__startswith=DEMO_MARK)

    def _other_requirements(self):
        """The five documents LYDO checks on the SK Requirement row itself (Annex H, Policies, Minutes...). Only rows nobody has
        touched (Not Yet Submitted, no file, never reviewed) are used; they are tagged in `notes`, and --remove puts them back."""
        User = get_user_model()
        reviewer = User.objects.filter(role__in=('lgu_admin', 'super_admin'), is_active=True).first()
        rng = random.Random(10)
        today = timezone.localdate()
        untouched = (SKRequirement.objects.exclude(requirement_type__in=MONITORED)
                     .filter(status='pending', reviewed_at__isnull=True, compliance_records__isnull=True)
                     .filter(Q(file='') | Q(file__isnull=True)).order_by('id'))
        made = 0
        with transaction.atomic():
            for req in untouched:
                roll = rng.random()
                if roll > 0.7:
                    continue  # stays Not Yet Submitted
                when = timezone.make_aware(datetime.combine(date(today.year, rng.randint(1, max(1, today.month - 1)), rng.randint(1, 28)), time(10)))
                returned = roll > 0.6
                req.status = 'pending' if returned else 'submitted'
                req.submitted_at = when
                req.reviewed_at = when + timedelta(days=2)
                req.reviewed_by = reviewer
                req.review_remarks = 'Please submit the signed copy.' if returned else 'Checked by LYDO.'
                req.notes = f'{DEMO_MARK} {req.notes}'.strip()
                req.save(update_fields=['status', 'submitted_at', 'reviewed_at', 'reviewed_by', 'review_remarks', 'notes', 'updated_at'])
                made += 1
        self.stdout.write(self.style.SUCCESS(f'Marked {made} SK requirement row(s) (Annex H, Policies, Minutes...) as checked or returned.'))

    def _programs_and_reports(self):
        User = get_user_model()
        sender = (User.objects.filter(role='youth', youth_type='sk', is_active=True).first()
                  or User.objects.filter(is_superuser=True).first())
        if sender is None:
            raise CommandError('There is no SK account or superuser to put as the sender of the sample reports.')
        reviewer = User.objects.filter(is_superuser=True).first() or sender

        rng = random.Random(2026)
        today = timezone.localdate()
        with transaction.atomic():
            made_programs = 0
            for year in (today.year - 1, today.year):
                last_month = 12 if year < today.year else today.month
                for month in range(1, last_month + 1):
                    for title, cat, cat2 in rng.sample(PROGRAMS, rng.randint(2, 4)):
                        last_day = today.day if (year, month) == (today.year, today.month) else 28
                        held = date(year, month, rng.randint(1, max(1, last_day)))
                        male, female = rng.randint(15, 90), rng.randint(15, 100)
                        YouthProgram.objects.create(
                            title=title, category=cat, second_category=cat2, status='completed', source='lydo',
                            barangay=rng.choice(BARANGAYS), description=f'{DEMO_MARK} {title} held in Lucena City.',
                            male_participants=male, female_participants=female, start_date=held, end_date=held,
                            location='Lucena City', is_published=False,
                        )
                        made_programs += 1

            made_reports = 0
            for i, (title, cat) in enumerate(REPORTS):
                held = today - timedelta(days=12 + i * 21 + rng.randint(0, 6))
                sent = timezone.make_aware(datetime.combine(held + timedelta(days=3), time(9, 30)))
                barangay = rng.choice(BARANGAYS)
                sub = ProgramSubmission.objects.create(
                    submission_type='ppa', submitter_type='sk', submitted_by=sender, barangay=barangay,
                    title=f'SK {barangay} {title}', description=f'{DEMO_MARK} {title}.', category=cat,
                    start_date=held, end_date=held, actual_start_date=held, actual_end_date=held, location=barangay,
                    male_participants=rng.randint(20, 80), female_participants=rng.randint(20, 90),
                    lgbtq_participants=rng.randint(0, 8), prefer_not_say_participants=rng.randint(0, 4),
                    status='approved', reviewed_by=reviewer,
                )
                ProgramSubmission.objects.filter(pk=sub.pk).update(submitted_at=sent, reviewed_at=sent + timedelta(days=1),
                                                                   approved_at=sent + timedelta(days=1))
                log = SubmissionReviewLog.objects.create(submission=sub, action='submitted', actor=sender)
                SubmissionReviewLog.objects.filter(pk=log.pk).update(created_at=sent)
                made_reports += 1

        self.stdout.write(self.style.SUCCESS(
            f'Added {made_programs} sample programs and {made_reports} accepted sample reports for the Analytics page.'))
