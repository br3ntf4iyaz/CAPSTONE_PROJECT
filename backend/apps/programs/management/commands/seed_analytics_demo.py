"""Sample numbers for the Analytics page, so its charts are not empty during a demo or defense.

    python manage.py seed_analytics_demo            # adds the sample programs and reports (skips if they are already there)
    python manage.py seed_analytics_demo --remove   # deletes every sample record this command made, and nothing else

What it adds (all of 2025 and 2026 up to today):
  * LYDO programs with male and female participants: "Participants by Month", the stat tiles, "Most Active Category"
    and "Programs by Category". They are NOT published, so the public site never lists them.
  * Activity reports (no proposal) already accepted by LYDO: "Gender Breakdown of Recent Accomplishment Reports".

Every record carries the DEMO_MARK in its description, which is how --remove finds them. Real records are never touched.
"""
import random
from datetime import date, datetime, time, timedelta

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from apps.programs.models import ProgramSubmission, SubmissionReviewLog, YouthProgram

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
        if remove:
            with transaction.atomic():
                n_reports = reports.delete()[0]
                n_programs = programs.delete()[0]
            self.stdout.write(self.style.SUCCESS(f'Removed the analytics sample data ({n_programs} program record(s), {n_reports} report record(s)).'))
            return
        if programs.exists() or reports.exists():
            self.stdout.write('The analytics sample data is already there. Run with --remove first to make it again.')
            return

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
            f'Added {made_programs} sample programs and {made_reports} accepted sample reports for the Analytics page. '
            f'Remove them with: python manage.py seed_analytics_demo --remove'))
