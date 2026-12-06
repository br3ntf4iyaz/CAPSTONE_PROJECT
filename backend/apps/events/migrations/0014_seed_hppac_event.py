"""Moves the Healthy Public Policy Advocacy Campaign (August 30, 2025) from the Activity Slides to Events, where it belongs: it already happened, has a date and a place, and has many photos.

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
    "title": 'Healthy Public Policy Advocacy Campaign (Linggo ng Kabataan 2025)',
    "event_type": 'training',
    "location": 'Queen Margarette Hotel-Downtown, Lucena City',
    "start": datetime.datetime(2025, 8, 30, 8, 0, tzinfo=MANILA),
    "end": datetime.datetime(2025, 8, 30, 17, 0, tzinfo=MANILA),
    "description": 'Isinagawa ang makabuluhang talakayan hinggil sa Social and Behavior Communication para sa mga SK Chairpersons at Youth Leaders ng Lungsod ng Lucena sa pamamagitan ng Healthy Public Policy Advocacy Campaign na ginanap sa Queen Margarette Hotel-Downtown noong Sabado, Agosto 30.\n\nPinangunahan ito ng Local Youth Development Office sa pangunguna ni LYDO Head Rick Anthony Misiera katuwang ang City Health Office sa pamumuno ni Dr. Jocelyn Chua, OIC-CHO at Lucena City DOH Office headed by Brian Villanueva, Developmental Management Officer V gayundin ang SK Federation-Lucena City, BFP Lucena, National Agencies at Department of Health-Center for Health Development IV-A CALABARZON.\n\nNakiisa at dumalo si City Councilor Dr. Edwin Pureza bilang Chairman ng SP Committee on Health.\n\nDinaluhan ang seminar ng iba’t ibang SK Chairpersons, SK Kagawad, gayundin ng mga Dalubcenians kabilang ang DLL Youth Leaders.\n\nNagpahatid din ng suporta sina Mayor Mark Alcala at Vice Mayor Roderick “Dondon” Alcala na kinatawan ni DLL OSAS Director John Mark Cuario.\n\nTinalakay sa 1-day event ang Health Promotion Framework Strategies and Road Safety, Awareness Campaign on Teenage Pregnancy, HIV and Smoking, Social Media, Policy Making, at Youth Action Plan.\n\nAng aktibidad na ito ay bahagi ng pagdiriwang ng Linggo ng Kabataan 2025.',
    "cover": "/images/events/hppac-2025-cover.webp",
    "photos": ["/images/events/hppac-2025-%02d.webp" % n for n in range(1, 9)],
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
    dependencies = [('events', '0013_seed_linggo_ng_kabataan_contests_event')]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
