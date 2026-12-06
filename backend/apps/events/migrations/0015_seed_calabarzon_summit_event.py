"""Moves the CALABARZON Youth Summit 2026 (November 29, 2026) from the Activity Slides to Events, where it belongs: it already happened, has a date and a place, and has many photos.

It is published as a finished event under "Past events", without registration. The hours were not in the post, so the working day is only
an estimate. It does nothing when an event with this title already exists, and it only adds the pictures it can find in the repository.
LYDO can edit or remove it in the admin. The slide it replaces is removed by programs 0023.
"""
import datetime
import os
import sys

from django.conf import settings
from django.core.files.base import ContentFile
from django.db import migrations

MANILA = datetime.timezone(datetime.timedelta(hours=8))

EVENT = {
    "title": 'CALABARZON Youth Summit 2026',
    "event_type": 'other',
    "location": 'STRIKE Gymnasium, City of Bacoor, Cavite',
    "start": datetime.datetime(2026, 11, 29, 8, 0, tzinfo=MANILA),
    "end": datetime.datetime(2026, 11, 29, 17, 0, tzinfo=MANILA),
    "description": 'The City of Lucena, through its delegation composed of the Local Youth Development Office (LYDO), SK Federation Officers, and the Local Youth Development Council (LYDC) Members, actively participated in the CALABARZON Youth Summit 2026 last November 29 held in the "Marching Band Capital of the Philippines", City of Bacoor.\n\nThe regional gathering provided valuable opportunities to learn and connect with fellow youth leaders and development advocates. Among the key topics explored were the 10 Centers of Youth Participation, the Youth Organization Registration Program (YORP), and the various programs and services offered by partner agencies through their respective regional offices.\n\nLucena City also took part in the program\'s key activities, with the designated LYDO, Mr. Rick Anthony Misiera, having the honor of serving as the event\'s Master of Ceremony, while SK Sophia Mae Zoleta of Brgy. Barra led the participants in the Pledge of Commitment.\n\nBeyond participation, the experience strengthened partnerships, broadened perspectives, and inspired our delegation to bring home valuable insights that can help improve youth programs and initiatives in our city.\n\nOur sincere appreciation to Mayor Mark Alcala and the City Government of Lucena for their continued support, and to Dalubhasaan ng Lungsod ng Lucena (DLL) for its assistance in making this participation possible.\n\nWe also extend our gratitude to the National Youth Commission (NYC CALABARZON) and the City Government of Bacoor, the host city, for organizing and welcoming the youth delegates to this meaningful regional gathering.\n\nTogether, let us turn learning into action and strengthen the voice, leadership, and participation of every Kabataang Lucenahin!',
    "cover": "/images/events/calabarzon-youth-summit-2026-cover.webp",
    "photos": ["/images/events/calabarzon-youth-summit-2026-%02d.webp" % n for n in range(1, 13)],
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
    dependencies = [('events', '0014_seed_hppac_event')]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
