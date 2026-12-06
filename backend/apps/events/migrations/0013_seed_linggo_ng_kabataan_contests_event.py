"""Adds the Malikhaing Pagpapakilala and Short Inspirational Video Contest of the Linggo ng Kabataan 2026 (September 8, 2026, SM City Event Center)
as a past Event, with its cover photo and five more photos.

It already happened, so it is published as a finished event under "Past events", without registration. The hours were not in the post, so
the working day is only an estimate. It does nothing when an event with this title already exists, and it only adds the pictures it can
find in the repository. LYDO can edit or remove it in the admin.
"""
import datetime
import os
import sys

from django.conf import settings
from django.core.files.base import ContentFile
from django.db import migrations

MANILA = datetime.timezone(datetime.timedelta(hours=8))

EVENT = {
    "title": "Malikhaing Pagpapakilala and Short Inspirational Video Contest (Linggo ng Kabataan 2026)",
    "event_type": "other",
    "location": "SM City Event Center, SM City Lucena",
    "start": datetime.datetime(2026, 9, 8, 8, 0, tzinfo=MANILA),
    "end": datetime.datetime(2026, 9, 8, 17, 0, tzinfo=MANILA),
    "description": "Bilang bahagi ng selebrasyon ng Citywide Linggo ng Kabataan 2026, nagpasiklaban ang mga kabataang Lucenahin sa Malikhaing Pagpapakilala at Short Inspirational Video Contest sa SM City Event Center, Martes, ika-8 ng Setyembre.\n\nIpinamalas ng 7 kalahok mula sa junior and senior high school students ang talento at kakayahan sa pagpapahayag at pagpapakilala ng kanilang mga sarili at eskwelahan.\n\nHabang 8 kabataan naman mula sa iba’t-ibang barangay sa lungsod ang nagpakita ng natatanging kwento, karanasan at pangarap ng kabataan sa pamamagitan ng short inspirational video.\n\nNaging posible ang programa sa pamamagitan ng Local Youth Development Office sa pangunguna ni Rick Anthony Misiera, Head, katuwang ang Lucena City SK Federation sa pamumuno ni City Councilor Angelica Alcala, SK Federation President.",
    "cover": "/images/events/linggo-ng-kabataan-2026-contests-cover.webp",
    "photos": ["/images/events/linggo-ng-kabataan-2026-contests-%02d.webp" % n for n in range(1, 6)],
}


def seed(apps, schema_editor):
    if 'test' in sys.argv[1:2]:
        return   # building the database for the tests must not copy pictures into the media folder
    create_event(apps)


def _read(public, url):
    path = os.path.join(public, *url.strip('/').split('/'))
    if not os.path.exists(path):
        return None, None
    with open(path, 'rb') as handle:
        return os.path.basename(path), ContentFile(handle.read())


def create_event(apps):
    Event = apps.get_model('events', 'Event')
    EventPhoto = apps.get_model('events', 'EventPhoto')
    if Event.objects.filter(title=EVENT['title']).exists():
        return
    public = os.path.join(os.path.dirname(str(settings.BASE_DIR)), 'frontend', 'public')
    event = Event(title=EVENT['title'], description=EVENT['description'], event_type=EVENT['event_type'], location=EVENT['location'],
                  start_datetime=EVENT['start'], end_datetime=EVENT['end'], is_published=True, is_active=True,
                  is_featured=False, requires_approval=False)
    name, content = _read(public, EVENT['cover'])
    if content is not None:
        event.thumbnail.save(name, content, save=False)
    event.save()
    for order, url in enumerate(EVENT['photos']):
        name, content = _read(public, url)
        if content is None:
            continue
        photo = EventPhoto(event=event, order=order)
        photo.image.save(name, content, save=False)
        photo.save()


class Migration(migrations.Migration):
    dependencies = [('events', '0012_seed_anino_ng_suob_event')]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
