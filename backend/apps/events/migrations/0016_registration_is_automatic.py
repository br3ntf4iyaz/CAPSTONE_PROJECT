from django.db import migrations


def confirm_waiting(apps, schema_editor):
    """Registration no longer waits for LYDO: whoever was waiting is registered, and no event asks for approval."""
    EventRegistration = apps.get_model('events', 'EventRegistration')
    Event = apps.get_model('events', 'Event')
    EventRegistration.objects.filter(status='pending').update(status='approved')
    Event.objects.filter(requires_approval=True).update(requires_approval=False)


class Migration(migrations.Migration):
    dependencies = [('events', '0015_seed_calabarzon_summit_event')]
    operations = [migrations.RunPython(confirm_waiting, migrations.RunPython.noop)]
