"""Removes the two Activity Slides that moved to Events: the Healthy Public Policy Advocacy Campaign and the CALABARZON Youth Summit 2026.

They are now past events (events 0014 and 0015), with all their photos, so the home slider and News & Updates no longer show them twice.
Only these two slides are removed, found by their exact titles, together with their picture files. A slide LYDO made itself is never touched,
and nothing happens when the slides are already gone (for example when LYDO deleted them in the admin).
"""
from django.db import migrations

TITLES = [
    "Healthy Public Policy Advocacy Campaign — Linggo ng Kabataan 2025",
    "Building Bridges, Empowering Youth: Lucena City at the CALABARZON Youth Summit 2026",
]


def remove_slides(apps, schema_editor=None):
    FeaturedSlide = apps.get_model('programs', 'FeaturedSlide')
    for slide in FeaturedSlide.objects.filter(title__in=TITLES):
        if slide.image:
            slide.image.delete(save=False)   # the picture file goes with the slide
        slide.delete()


class Migration(migrations.Migration):
    dependencies = [('programs', '0022_seed_peer_support_program')]
    operations = [migrations.RunPython(remove_slides, migrations.RunPython.noop)]
