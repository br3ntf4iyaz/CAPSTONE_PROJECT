"""Adds the Healthy Public Policy Advocacy Campaign (Linggo ng Kabataan 2025, August 30) as an Activity Slide.

It is a real activity that already happened, so it belongs to News & Updates and the home slider (Featured Posts > Activity Slides)
and not to the Events calendar (upcoming, with registration) or Programs (PPA records). It does nothing when a slide with this
title already exists, and nothing when its picture cannot be found in the repository. LYDO can edit or remove it in the admin.
"""
import os
import sys

from django.conf import settings
from django.core.files.base import ContentFile
from django.db import migrations

SLIDE = {
    "order": 5,
    "image": "/images/activities/hpp-campaign-2025.webp",
    "tag_type": "lydo_program",
    "title": "Healthy Public Policy Advocacy Campaign — Linggo ng Kabataan 2025",
    "description": "Talakayan hinggil sa Social and Behavior Communication para sa mga SK Chairpersons at Youth Leaders ng Lungsod ng Lucena, ginanap noong Agosto 30 sa Queen Margarette Hotel-Downtown.",
    "body": "Isinagawa ang makabuluhang talakayan hinggil sa Social and Behavior Communication para sa mga SK Chairpersons at Youth Leaders ng Lungsod ng Lucena sa pamamagitan ng Healthy Public Policy Advocacy Campaign na ginanap sa Queen Margarette Hotel-Downtown noong Sabado, Agosto 30.\n\nPinangunahan ito ng Local Youth Development Office sa pangunguna ni LYDO Head Rick Anthony Misiera katuwang ang City Health Office sa pamumuno ni Dr. Jocelyn Chua, OIC-CHO at Lucena City DOH Office headed by Brian Villanueva, Developmental Management Officer V gayundin ang SK Federation-Lucena City, BFP Lucena, National Agencies at Department of Health-Center for Health Development IV-A CALABARZON.\n\nNakiisa at dumalo si City Councilor Dr. Edwin Pureza bilang Chairman ng SP Committee on Health.\n\nDinaluhan ang seminar ng iba’t ibang SK Chairpersons, SK Kagawad, gayundin ng mga Dalubcenians kabilang ang DLL Youth Leaders.\n\nNagpahatid din ng suporta sina Mayor Mark Alcala at Vice Mayor Roderick “Dondon” Alcala na kinatawan ni DLL OSAS Director John Mark Cuario.\n\nTinalakay sa 1-day event ang Health Promotion Framework Strategies and Road Safety, Awareness Campaign on Teenage Pregnancy, HIV and Smoking, Social Media, Policy Making, at Youth Action Plan.\n\nAng aktibidad na ito ay bahagi ng pagdiriwang ng Linggo ng Kabataan 2025.",
    "organizer": "Local Youth Development Office",
}


def seed(apps, schema_editor):
    if 'test' in sys.argv[1:2]:
        return   # building the database for the tests must not copy pictures into the media folder
    create_slide(apps)


def create_slide(apps):
    FeaturedSlide = apps.get_model('programs', 'FeaturedSlide')
    if FeaturedSlide.objects.filter(title=SLIDE['title']).exists():
        return
    path = os.path.join(os.path.dirname(str(settings.BASE_DIR)), 'frontend', 'public', *SLIDE['image'].strip('/').split('/'))
    if not os.path.exists(path):
        return
    slide = FeaturedSlide(title=SLIDE['title'], description=SLIDE['description'], body=SLIDE['body'], organizer=SLIDE['organizer'],
                          tag_type=SLIDE['tag_type'], order=SLIDE['order'], is_active=True)
    with open(path, 'rb') as handle:
        slide.image.save(os.path.basename(path), ContentFile(handle.read()), save=False)
    slide.save()


class Migration(migrations.Migration):
    dependencies = [('programs', '0016_seed_activity_slides')]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
