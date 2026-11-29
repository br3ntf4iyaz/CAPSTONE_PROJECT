from django.db import migrations
from django.utils import timezone


def turn_on(apps, schema_editor):
    """Every event that has not ended yet now needs LYDO approval. Past events are left as they were."""
    Event = apps.get_model('events', 'Event')
    Event.objects.filter(end_datetime__gte=timezone.now(), requires_approval=False).update(requires_approval=True)


class Migration(migrations.Migration):

    dependencies = [
        ('events', '0006_event_registration_approval'),
    ]

    operations = [
        migrations.RunPython(turn_on, migrations.RunPython.noop),
    ]
