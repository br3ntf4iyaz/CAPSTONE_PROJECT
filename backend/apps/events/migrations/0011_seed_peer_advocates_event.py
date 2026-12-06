"""Adds the Peer Advocates Training (November 4, 2026, Lucena City National High School) as a past Event, with its cover photo and three more photos.

It already happened, so it is published as a finished event: it shows under "Past events", without registration. The hours were not
in the post, so the day is simply kept as a whole working day. It does nothing when an event with this title already exists, and
it only adds the pictures it can find in the repository. LYDO can edit or remove it in the admin.
"""
import datetime
import os
import sys

from django.conf import settings
from django.core.files.base import ContentFile
from django.db import migrations

MANILA = datetime.timezone(datetime.timedelta(hours=8))

EVENT = {
    "title": "Peer Advocates Training",
    "event_type": "training",
    "location": "Lucena City National High School, Lucena City",
    "start": datetime.datetime(2026, 11, 4, 8, 0, tzinfo=MANILA),
    "end": datetime.datetime(2026, 11, 4, 17, 0, tzinfo=MANILA),
    "description": "Building Peer Leaders, Promoting Child Protection, Supporting Mental Wellness.\n\nStudent leaders from Mayao Parada Agricultural Integrated High School actively participated in the Peer Advocates Training held at Lucena City National High School on November 4, 2026, organized by the SDO Lucena Youth Formation Division in collaboration with the Lucena Youth Division Office and PGCA-Quezon Chapter.\n\nTogether with selected SSLG Officers, the student peer advocate leaders engaged in meaningful workshops to strengthen peer support, promote mental health awareness, and lead with empathy in their school community.\n\nKudos to the passionate student leaders for stepping up to make a positive impact!",
    "cover": "/images/events/peer-advocates-training-2026-cover.webp",
    "photos": [
        "/images/events/peer-advocates-training-2026-hall.webp",
        "/images/events/peer-advocates-training-2026-speaker.webp",
        "/images/events/peer-advocates-training-2026-smart.webp",
    ],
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
    dependencies = [('events', '0010_seed_gawad_suhay_event')]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
