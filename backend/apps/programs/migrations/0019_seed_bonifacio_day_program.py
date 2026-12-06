"""Adds LYDO's part in the 163rd Birth Anniversary of Gat Andres Bonifacio (November 30, 2026) as a completed Program.

It is an activity under the Active Citizenship center of the Philippine Youth Development Plan, so it lives in Programs, with its
Primary Cover Photo and additional photos. It does nothing when a program with this title already exists, and it only adds the
pictures it can find in the repository. LYDO can edit or remove it in the admin.
"""
import datetime
import os
import sys

from django.conf import settings
from django.core.files.base import ContentFile
from django.db import migrations

PROGRAM = {
    "title": "Paggunita sa Ika-163 Anibersaryo ng Kapanganakan ni Gat Andres Bonifacio",
    "category": "active_citizenship",
    "status": "completed",
    "start_date": datetime.date(2026, 11, 30),
    "end_date": datetime.date(2026, 11, 30),
    "location": "Bonifacio Drive, Heroes Lane, Lucena City",
    "description": "Sa kabila ng maulang panahon, nakiisa ang Local Youth Development Office (LYDO) sa paggunita ng ika-163 Anibersaryo ng Kapanganakan ni Gat Andres Bonifacio na may temang “Maging Tapat sa Gawa, Maging Tapat sa Bayan.”\n\nKaugnay ng Active Citizenship Center of Participation ng Philippine Youth Development Plan (PYDP), binibigyang-diin ng pagdiriwang ang kahalagahan ng pakikilahok, pagiging responsableng mamamayan, at aktibong pakikibahagi sa pag-unlad ng bayan.\n\nNagkaroon din ng karangalan ang Designated LYDO, Mr. Rick Anthony Misiera, na maging katuwang at magsilbing Master of Ceremonies sa nasabing programa. Pasasalamat at pagbati sa Lucena Council for Culture and the Arts sa tagumpay ng programa sa pangunguna ni Dr. Luzviminda Calzado.\n\nNawa’y magsilbing inspirasyon ang kabayanihan ni Andres Bonifacio upang patuloy tayong manindigan, makilahok, at magliingkod nang may katapatan at malasakit.",
    "cover": "/images/programs/bonifacio-day-2026-cover.webp",
    "photos": [
        "/images/programs/bonifacio-day-2026-monument.webp",
        "/images/programs/bonifacio-day-2026-emcee.webp",
        "/images/programs/bonifacio-day-2026-program.webp",
    ],
}


def seed(apps, schema_editor):
    if 'test' in sys.argv[1:2]:
        return   # building the database for the tests must not copy pictures into the media folder
    create_program(apps)


def _read(public, url):
    path = os.path.join(public, *url.strip('/').split('/'))
    if not os.path.exists(path):
        return None, None
    with open(path, 'rb') as handle:
        return os.path.basename(path), ContentFile(handle.read())


def create_program(apps):
    YouthProgram = apps.get_model('programs', 'YouthProgram')
    ProgramPhoto = apps.get_model('programs', 'ProgramPhoto')
    if YouthProgram.objects.filter(title=PROGRAM['title']).exists():
        return
    public = os.path.join(os.path.dirname(str(settings.BASE_DIR)), 'frontend', 'public')
    program = YouthProgram(title=PROGRAM['title'], category=PROGRAM['category'], status=PROGRAM['status'],
                           source='lydo', submitter_type='', description=PROGRAM['description'],
                           start_date=PROGRAM['start_date'], end_date=PROGRAM['end_date'], location=PROGRAM['location'],
                           is_published=True, is_featured=False)
    name, content = _read(public, PROGRAM['cover'])
    if content is not None:
        program.thumbnail.save(name, content, save=False)
    program.save()
    for order, url in enumerate(PROGRAM['photos']):
        name, content = _read(public, url)
        if content is None:
            continue
        photo = ProgramPhoto(program=program, order=order)
        photo.image.save(name, content, save=False)
        photo.save()


class Migration(migrations.Migration):
    dependencies = [('programs', '0018_seed_calabarzon_summit_slide')]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
