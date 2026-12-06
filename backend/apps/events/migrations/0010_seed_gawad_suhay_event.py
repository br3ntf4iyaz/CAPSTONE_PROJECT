"""Adds the Gawad SUHAY 2026 recognition of LYDO (November 25, 2026) as a past Event, with its cover photo and two more photos.

It already happened, so it is published as a finished event: it shows under "Past events", without registration. It does nothing when an
event with this title already exists, and it only adds the pictures it can find in the repository. LYDO can edit or remove it in the admin.
"""
import datetime
import os
import sys

from django.conf import settings
from django.core.files.base import ContentFile
from django.db import migrations

MANILA = datetime.timezone(datetime.timedelta(hours=8))

EVENT = {
    "title": "Gawad SUHAY 2026: Stakeholder na Uliran, Haligi, Alalay at Yaman",
    "event_type": "other",
    "location": "Queen Margarette Hotel, Brgy. Domoit, Lucena City",
    "start": datetime.datetime(2026, 11, 25, 8, 0, tzinfo=MANILA),
    "end": datetime.datetime(2026, 11, 25, 17, 0, tzinfo=MANILA),
    "description": "The Lucena City Local Youth Development Office (LYDO) is honored to be one of the recipients of the Gawad SUHAY (Stakeholder na Uliran, Haligi, Alalay at Yaman), receiving a Plaque of Recognition alongside other valued education stakeholders.\n\nThe plaque was received by the City's designated Local Youth Development Officer, Mr. Rick Anthony Misiera, on November 25, 2026, at Queen Margarette Hotel, Domoit, Lucena City.\n\nOur heartfelt gratitude to the DepEd Schools Division of Lucena City, headed by Schools Division Superintendent (SDS) Dr. Gerlie M. Ilagan, CESO V, and Assistant Schools Division Superintendent (ASDS) Engr. Edenia O. Libranda, CESO VI, for this meaningful recognition.\n\nThis recognition reflects our continuing collaboration with the Youth Formation Division and the Federation of Supreme Secondary Learner Government (SSLG) in advancing youth participation, leadership, and development in Lucena City.\n\nThrough this partnership, we remain committed to a holistic approach to youth development, nurturing leadership, well-being, social responsibility, active citizenship, and the full potential of every young Lucenahin.\n\nTogether, let us continue building meaningful partnerships and creating opportunities for the youth!",
    "cover": "/images/events/gawad-suhay-2026-cover.webp",
    "photos": [
        "/images/events/gawad-suhay-2026-stage.webp",
        "/images/events/gawad-suhay-2026-banner.webp",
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
    dependencies = [('events', '0009_event_photos')]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
