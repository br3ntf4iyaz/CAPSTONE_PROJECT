"""Adds LYDO's part in the 2026 Drug Abuse Prevention and Control (DAPC) Week as a completed Program, with its poster as the Primary Cover Photo.

It is an awareness campaign under the Health category, so it lives in Programs. The dates of the week were not in the post, so
they are left empty for LYDO to fill in. It does nothing when a program with this title already exists, and it only adds the
picture when it can find it in the repository. LYDO can edit or remove it in the admin.
"""
import os
import sys

from django.conf import settings
from django.core.files.base import ContentFile
from django.db import migrations

PROGRAM = {
    "title": "2026 Drug Abuse Prevention and Control (DAPC) Week",
    "category": "health",
    "status": "completed",
    "description": "“Nagkakaisang Pamilya at Pamayanan Laban sa Ilegal na Droga, Para sa Ligtas at Malusog na Kinabukasan.”\n\nNakikiisa ang Lucena City Local Youth Development Office (LYDO) sa pagdiriwang ng 2026 Drug Abuse Prevention and Control (DAPC) Week.\n\nBilang katuwang sa paghubog ng isang ligtas, malusog, at responsableng henerasyon, hinihikayat natin ang bawat Kabataang Lucenahin na maging mapanuri, gumawa ng matalinong desisyon, humingi ng tulong kung kinakailangan, at makiisa sa pagbuo ng komunidad na malaya sa ilegal na droga.\n\nNgayong huling araw ng ating pagdiriwang, nawa’y tandaan natin na hindi nagtatapos sa DAPC Week ang ating adbokasiya. Ang pagsusulong ng kamalayan, pag-iwas sa ilegal na droga, at pagtataguyod ng ligtas at malusog na pamayanan ay isang patuloy na responsibilidad na dapat isabuhay araw-araw.\n\nSa pamamagitan ng matatag na ugnayan ng pamilya at pamayanan, tamang kaalaman, at makabuluhang pakikilahok ng kabataan, sama-sama nating hubugin ang kinabukasang nararapat sa bawat isa.\n\nLearn. Choose. Seek Help. Connect. Create.\n\nKabataang Lucenahin, piliin ang buhay, pangarap, at kinabukasang walang droga!\n\nDahil ang isang ligtas at malusog na kinabukasan ay nagsisimula sa ating sama-samang pagkilos, ngayon at sa mga susunod pang araw.\n\nAng mga infographics na tampok sa poster na ito ay likhang-orihinal ng mga kabataang Lucenahin mula sa Brgy. 4 na sina Isiah Viene D. Consolacion at Kyan P. Consolacion. Maraming salamat sa pagbabahagi ng inyong talento at pagkamalikhain para sa adbokasiyang ito!",
    "cover": "/images/programs/dapc-week-2026-cover.webp",
}


def seed(apps, schema_editor):
    if 'test' in sys.argv[1:2]:
        return   # building the database for the tests must not copy pictures into the media folder
    create_program(apps)


def create_program(apps):
    YouthProgram = apps.get_model('programs', 'YouthProgram')
    if YouthProgram.objects.filter(title=PROGRAM['title']).exists():
        return
    program = YouthProgram(title=PROGRAM['title'], category=PROGRAM['category'], status=PROGRAM['status'],
                           source='lydo', submitter_type='', description=PROGRAM['description'],
                           is_published=True, is_featured=False)
    path = os.path.join(os.path.dirname(str(settings.BASE_DIR)), 'frontend', 'public', *PROGRAM['cover'].strip('/').split('/'))
    if os.path.exists(path):
        with open(path, 'rb') as handle:
            program.thumbnail.save(os.path.basename(path), ContentFile(handle.read()), save=False)
    program.save()


class Migration(migrations.Migration):
    dependencies = [('programs', '0019_seed_bonifacio_day_program')]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
