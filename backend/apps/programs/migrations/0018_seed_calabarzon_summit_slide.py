"""Adds Lucena City's participation in the CALABARZON Youth Summit 2026 (November 29, Bacoor) as an Activity Slide.

Like 0017, it is a real activity that already happened, so it belongs to News & Updates and the home slider (Featured Posts > Activity Slides),
not to the Events calendar (upcoming, with registration) or Programs (PPA records). It does nothing when a slide with this title already
exists, and nothing when its picture cannot be found in the repository. LYDO can edit or remove it in the admin.
"""
import os
import sys

from django.conf import settings
from django.core.files.base import ContentFile
from django.db import migrations

SLIDE = {
    "order": 6,
    "image": "/images/activities/calabarzon-youth-summit-2026.webp",
    "tag_type": "lydo_assembly",
    "title": "Building Bridges, Empowering Youth: Lucena City at the CALABARZON Youth Summit 2026",
    "description": "The Lucena City delegation of LYDO, SK Federation Officers and LYDC Members took part in the CALABARZON Youth Summit 2026 on November 29 in the City of Bacoor.",
    "body": "The City of Lucena, through its delegation composed of the Local Youth Development Office (LYDO), SK Federation Officers, and the Local Youth Development Council (LYDC) Members, actively participated in the CALABARZON Youth Summit 2026 last November 29 held in the \"Marching Band Capital of the Philippines\", City of Bacoor.\n\nThe regional gathering provided valuable opportunities to learn and connect with fellow youth leaders and development advocates. Among the key topics explored were the 10 Centers of Youth Participation, the Youth Organization Registration Program (YORP), and the various programs and services offered by partner agencies through their respective regional offices.\n\nLucena City also took part in the program's key activities, with the designated LYDO, Mr. Rick Anthony Misiera, having the honor of serving as the event's Master of Ceremony, while SK Sophia Mae Zoleta of Brgy. Barra led the participants in the Pledge of Commitment.\n\nBeyond participation, the experience strengthened partnerships, broadened perspectives, and inspired our delegation to bring home valuable insights that can help improve youth programs and initiatives in our city.\n\nOur sincere appreciation to Mayor Mark Alcala and the City Government of Lucena for their continued support, and to Dalubhasaan ng Lungsod ng Lucena (DLL) for its assistance in making this participation possible.\n\nWe also extend our gratitude to the National Youth Commission (NYC CALABARZON) and the City Government of Bacoor, the host city, for organizing and welcoming the youth delegates to this meaningful regional gathering.\n\nTogether, let us turn learning into action and strengthen the voice, leadership, and participation of every Kabataang Lucenahin!",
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
    dependencies = [('programs', '0017_seed_hppac_slide')]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
