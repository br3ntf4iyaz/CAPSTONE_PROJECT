"""Adds the Lucena City Youth Peer Support System and Mental Wellness Program as an ongoing Program, with its Primary Cover Photo and five more photos.

Its first activity, the Peer Advocates Training of November 4, 2026, is already in Events. The program has no end date: it has just
begun. It does nothing when a program with this title already exists, and it only adds the pictures it can find in the repository.
LYDO can edit or remove it in the admin.
"""
import datetime
import os
import sys

from django.conf import settings
from django.core.files.base import ContentFile
from django.db import migrations

PROGRAM = {
    "title": "Lucena City Youth Peer Support System and Mental Wellness Program",
    "category": "health",
    "status": "ongoing",
    "start_date": datetime.date(2026, 11, 4),
    "description": "With the support of the City Government of Lucena under the leadership of Mayor Mark Alcala, the Lucena City Youth Peer Support System and Mental Wellness Program officially kicks off its first activity through the Peer Wellness Advocates Training!\n\nIn collaboration with DepEd Lucena, through the Youth Formation Division, and the Philippine Guidance Counselors Association - Quezon Chapter, LYDO empowers young leaders to promote mental wellness, peer support, and a more caring school community.\n\nIsang hakbang tungo sa isang Lucena na mas nakikinig, nagmamalasakit, at sumusuporta sa mental at emosyonal na kapakanan ng bawat kabataan.\n\nManindigan. Tumugon. Kumalinga.",
    "cover": "/images/programs/peer-support-program-cover.webp",
    "photos": [
        "/images/programs/peer-support-program-hall.webp",
        "/images/programs/peer-support-program-lydo.webp",
        "/images/programs/peer-support-program-registration.webp",
        "/images/programs/peer-support-program-objectives.webp",
        "/images/programs/peer-support-program-think-pair-share.webp",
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
                           start_date=PROGRAM['start_date'], is_published=True, is_featured=False)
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
    dependencies = [('programs', '0021_seed_dll_social_workers_slide')]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
