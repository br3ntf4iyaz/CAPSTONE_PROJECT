"""Adds LYDO's congratulations to Dalubhasaan ng Lungsod ng Lucena (DLL) for its new registered social workers as an Activity Slide.

It is news that celebrates someone else's achievement, not a program or an event of LYDO, so it goes to the home slider and News & Updates
(Featured Posts > Activity Slides). The post gave no date, so none is invented. It does nothing when a slide with this title already
exists, and nothing when its picture cannot be found in the repository. LYDO can edit or remove it in the admin.
"""
import os
import sys

from django.conf import settings
from django.core.files.base import ContentFile
from django.db import migrations

SLIDE = {
    "order": 7,
    "image": "/images/activities/dll-social-workers-2026.webp",
    "tag_type": "community_event",
    "title": "Congratulations, Dalubhasaan ng Lungsod ng Lucena, on Your New Registered Social Workers",
    "description": "LYDO joins Mayor Kuya Mark Alcala in celebrating the achievement of Dalubhasaan ng Lungsod ng Lucena (DLL) and its newly registered social workers.",
    "body": "The Lucena City Local Youth Development Office (LYDO) joins our Mayor Kuya Mark Alcala in celebrating this remarkable achievement of Dalubhasaan ng Lungsod ng Lucena!\n\nOur heartfelt gratitude to our Mayor for his continued support for DLL and his unwavering commitment to providing opportunities for Kabataang Lucenahin.\n\nCongratulations to DLL, headed by its President and Dean, Atty. Sheila De Leon, and College Administrator, Ma'am Alyssa Marie Mijares, together with the faculty, staff, and newly registered social workers!\n\nYour achievement is a source of pride and inspiration to our young Lucenahins.\n\nPadayon, DLL!",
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
    dependencies = [('programs', '0020_seed_dapc_week_program')]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
