"""Adds ANINO NG SUOB of the Dulayan Theater Organization, Inc. (October 22-25, 2026, Event Theater, Pacific Mall Lucena) as a past Event,
with its cover photo and twelve more photos.

It is a production of a local youth organization registered with the National Youth Commission (YORP), shown in Lucena City, and it
already happened, so it is published as a finished event under "Past events", without registration. The ticket links and promo code of
the post are left out, because they no longer apply. The hours were not in the post, so the evening hours are only an estimate. It does
nothing when an event with this title already exists, and it only adds the pictures it can find in the repository. LYDO can edit or remove
it in the admin.
"""
import datetime
import os
import sys

from django.conf import settings
from django.core.files.base import ContentFile
from django.db import migrations

MANILA = datetime.timezone(datetime.timedelta(hours=8))

EVENT = {
    "title": "ANINO NG SUOB by Dulayan Theater Organization, Inc.",
    "event_type": "other",
    "location": "Event Theater, Pacific Mall Lucena",
    "start": datetime.datetime(2026, 10, 22, 18, 0, tzinfo=MANILA),
    "end": datetime.datetime(2026, 10, 25, 21, 0, tzinfo=MANILA),
    "description": "Matagumpay na natapos ang unang linggo ng pagtatanghal ng ANINO NG SUOB ng Dulayan Theater Organization, Inc. Maraming salamat sa lahat ng nanood at sumuporta sa lokal na produksiyong ito!\n\nMuling nagbukas ang kurtina noong October 22-25, 2026 sa Event Theater, Pacific Mall Lucena, at muling nabuhay ang mga lihim, tradisyon, at katotohanang nagtatago sa dilim.\n\nAng Dulayan Theater Organization, Inc. ay isang local at NYC YORP-registered youth-serving organization based in Lucena City, na patuloy na nagbibigay-buhay sa sining, kultura, at talento ng ating mga kabataan at kababayan.\n\nSuportahan natin ang lokal na teatro at ang mga kuwentong nararapat mapakinggan.",
    "cover": "/images/events/anino-ng-suob-2026-cover.webp",
    "photos": ["/images/events/anino-ng-suob-2026-%02d.webp" % n for n in range(1, 13)],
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
    dependencies = [('events', '0011_seed_peer_advocates_event')]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
