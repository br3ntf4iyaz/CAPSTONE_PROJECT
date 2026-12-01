"""Add the School Finder information that was READ on an official page (not guessed).

Every item below was read by a person or by Claude on the page named as its source, on the date in CHECKED. Nothing else is added:
a school whose programs, strands or qualifications could not be read on an official source keeps an empty list, and the student is sent to
the school's own website or Facebook page instead (when one is known).

Rules:
  * Safe to run again: schools are found by name, programs by name, and nothing is removed or overwritten with a blank.
  * An existing address or link is not replaced; an empty one is filled.
  * Schools with nothing verifiable and no links are marked "Information unavailable" for the administrator; the students do not see it.

    python manage.py apply_verified_school_info
"""
import datetime
import re
from urllib.parse import quote

from django.core.management.base import BaseCommand
from django.utils import timezone

from apps.schools.models import Program, School, SchoolOffering, SchoolProgram

CHECKED = datetime.date(2026, 12, 1)
DLL_PAGE = 'https://dll.edu.ph/departments'
SLSU_PAGE = 'https://www.slsu.edu.ph/slsu-lucena/'

# (name, program_type, field_of_study)
DLL = [
    ('Bachelor of Arts in English Language Studies', 'bachelor', 'arts_sciences'),
    ('Bachelor of Science in Accountancy', 'bachelor', 'business'),
    ('Bachelor of Science in Accounting Information System', 'bachelor', 'business'),
    ('Bachelor of Science in Entrepreneurship', 'bachelor', 'business'),
    ('Bachelor of Science in Information Technology', 'bachelor', 'it_computing'),
    ('Bachelor of Science in Public Administration', 'bachelor', 'arts_sciences'),
    ('Bachelor of Science in Social Work', 'bachelor', 'arts_sciences'),
    ('Bachelor of Technical-Vocational Teacher Education', 'bachelor', 'education'),
    ('Diploma in Hotel and Restaurant Services', 'diploma', 'hospitality'),
]
SLSU = [
    ('Bachelor of Industrial Technology major in Computer Technology', 'bachelor', 'engineering'),
] + [
    ('Bachelor of Technical-Vocational Teacher Education major in ' + m, 'bachelor', 'education')
    for m in ('Automotive Technology', 'Computer Programming', 'Civil Technology', 'Electrical Technology',
              'Electronics Technology', 'Food & Service Management', 'Mechanical Technology')
]

# per school: phrases that find the record, fields to fill when empty, programs, status, the note kept for the administrator
SCHOOLS = [
    dict(find=['Dalubhasaan ng Lungsod ng Lucena'], status='verified', programs=DLL, source=DLL_PAGE,
         fill={'website': 'https://dll.edu.ph/', 'facebook_url': 'https://www.facebook.com/DLLOnlinePage', 'phone': '(042) 797-1671',
               'barangay': 'Isabang', 'source_url': DLL_PAGE},
         note='Programs read on dll.edu.ph/departments (9 programs). The same page lists the Lucena Manpower Skills Training Center (LMSTC), a DLL-run '
              'training center; its TESDA qualifications are not published there. Facebook page @DLLOnlinePage is linked from the DLL website.'),
    dict(find=['Southern Luzon State University'], status='verified', programs=SLSU, source=SLSU_PAGE,
         fill={'website': 'https://www.slsu.edu.ph/slsu-lucena/', 'source_url': SLSU_PAGE},
         note='Programs read on the SLSU Lucena Campus page. The Facebook page linked on the SLSU site covers the whole university, so none is set for this campus.'),
    dict(find=['International School for Better Beginnings'], status='website_only', programs=[], source='',
         fill={'website': 'https://isbb.edu.ph/', 'facebook_url': 'https://www.facebook.com/ISBB.edu/'},
         note='The ISBB website confirms Senior High School (Grade 11 scholarship page) but does not name its strands. Facebook page is linked from the website.'),
    dict(find=['Maryhill'], status='website_only', programs=[], source='',
         fill={'website': 'https://maryhillcollege.edu.ph/', 'facebook_url': 'https://www.facebook.com/maryhillcollege'},
         note='On the checking date the Maryhill website showed a maintenance page and no program list. Programs not added.'),
]

# TESDA qualifications read in the official TESDA registry of institutions with registered programs (tesda.gov.ph/Tvi), searched by the
# institution name with the location "Lucena" on the checking date. "MTP-" (mobile training) duplicates of a course are not listed again.
# (phrase that finds the school here, the name searched in the registry, [qualifications])
TESDA = [
    ('Dalubhasaan ng Lungsod ng Lucena', 'Dalubhasaan', ['Bread and Pastry Production NC II', 'Food and Beverage Services NC II', 'Massage Therapy NC II', 'Cookery NC II']),
    ('Lucena Technological Institute', 'Lucena Technological', ['Shielded Metal Arc Welding (SMAW) NC I', 'Shielded Metal Arc Welding (SMAW) NC II', 'Shielded Metal Arc Welding (SMAW) NC III']),
    ('Profes-Skills', 'Profes', ['Events Hosting Level II', 'Hilot (Wellness Massage) NC II', 'Events Management Services NC III']),
    ('St. Michael TVET', 'Michael', ['Electronic Products Assembly and Servicing NC II', 'Bookkeeping NC III']),
    ('Augustine School of Nursing', 'Augustine', ['Caregiving NC II']),
    ('Calayan', 'Calayan', ['Cookery NC II', 'Caregiving NC II', 'Health Care Services NC II', 'Food and Beverage Services NC II']),
    ('St. Anne College', 'Anne College', ['Bread and Pastry Production NC II', 'Cookery NC II', 'Food and Beverage Services NC II', 'Caregiving NC II']),
    ('Sacred Heart College', 'Sacred Heart', ['Bookkeeping NC III']),
    ('Ark Technological', 'Ark Tech', ['Computer Systems Servicing NC II', 'Food and Beverage Services NC II']),
    ('Hyong Yang', 'Hyong', ['Bookkeeping NC III', 'Events Management Services NC III', 'Computer Systems Servicing NC II', 'Food and Beverage Services NC II', 'Visual Graphic Design NC III']),
    ('BWEST', 'BWEST', ['Cookery NC II', 'Housekeeping NC II', 'Bread and Pastry Production NC II']),
    ('Alpha Centauri', 'Alpha Centauri', ['Caregiving (Elderly) NC II', 'Caregiving (Clients with Special Needs) NC II', 'Barangay Health Services NC II']),
    ('Community Technological College', 'Community Tech', ['Bread and Pastry Production NC II', 'Cookery NC II']),
    ('Digitech', 'Digital Communication', ['Computer Systems Servicing NC II', 'Trainers Methodology Level I', 'Driving NC II', 'Shielded Metal Arc Welding (SMAW) NC I',
                                           'Shielded Metal Arc Welding (SMAW) NC II', 'Bookkeeping NC III']),
]
LEVEL = re.compile(r'^(.*?)\s+(NC\s?[IV]+|Level\s+[IV]+)$')


class Command(BaseCommand):
    help = 'Add the school information that was read on official pages (programs, links), and mark the schools nothing could be verified for.'

    def handle(self, *args, **opts):
        now = timezone.now()
        for item in SCHOOLS:
            school = None
            for phrase in item['find']:
                school = School.objects.filter(name__icontains=phrase, is_active=True).order_by('id').first()
                if school:
                    break
            if not school:
                self.stdout.write(self.style.WARNING(f"not found: {item['find'][0]}"))
                continue
            for field, value in item['fill'].items():
                if not getattr(school, field):
                    setattr(school, field, value)
            school.info_status = item['status']
            school.last_verified_at = now
            if item['note'] and item['note'] not in school.verification_note:
                school.verification_note = (school.verification_note + '\n' if school.verification_note else '') + f"[{CHECKED}] " + item['note']
            school.save()
            added = 0
            for name, ptype, field in item['programs']:
                prog = Program.objects.filter(name__iexact=name).first() or Program.objects.create(name=name, program_type=ptype, field_of_study=field)
                sp, created = SchoolProgram.objects.get_or_create(school=school, program=prog, defaults={'verification_status': 'verified', 'source_url': item['source'], 'verified_at': now})
                if not created and sp.verification_status != 'verified':
                    sp.verification_status, sp.source_url, sp.verified_at = 'verified', item['source'], now
                    sp.save()
                added += int(created)
            self.stdout.write(f"{school.name}: {len(item['programs'])} programs ({added} new), status {item['status']}")

        # TESDA qualifications from the official registry
        for phrase, search, courses in TESDA:
            school = School.objects.filter(name__icontains=phrase, is_active=True).order_by('id').first()
            if not school:
                self.stdout.write(self.style.WARNING(f'not found: {phrase}'))
                continue
            url = f'https://tesda.gov.ph/Tvi/Result?SearchCourse=&SearchIns={quote(search)}&SearchLoc=Lucena'
            new = 0
            # the levels of one qualification (SMAW NC I, II, III) are one entry: "NC I, NC II, NC III"
            grouped = {}
            for full in courses:
                m = LEVEL.match(full)
                name, code = (m.group(1), m.group(2)) if m else (full, '')
                grouped.setdefault(name, []).append(code)
            for name, codes in grouped.items():
                code = ', '.join(c for c in codes if c)
                off, created = SchoolOffering.objects.get_or_create(
                    school=school, kind='tesda', name=name,
                    defaults={'code': code, 'verification_status': 'verified', 'source_url': url, 'source_note': 'TESDA registry of institutions with registered programs', 'verified_at': now})
                if not created and (off.verification_status != 'verified' or (code and off.code != code)):
                    off.verification_status, off.source_url, off.verified_at = 'verified', url, now
                    off.code = code or off.code
                    off.save()
                new += int(created)
            if not school.tesda_provider:
                school.tesda_provider = True
            if school.info_status in ('pending', 'unavailable'):
                school.info_status = 'partial'
            school.last_verified_at = now
            school.save()
            self.stdout.write(f'{school.name}: {len(courses)} TESDA qualifications ({new} new)')

        # nothing verifiable and no official link: mark it for the administrator (students do not see the status)
        n = 0
        for s in School.objects.filter(is_active=True, info_status='pending'):
            if not (s.website or s.facebook_url or s.school_programs.exists() or s.offerings.exists()):
                s.info_status = 'unavailable'
                s.save(update_fields=['info_status', 'updated_at'])
                n += 1
        self.stdout.write(f"{n} schools marked 'Information unavailable' (no official page could be verified).")
