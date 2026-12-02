"""The day a name was typed into the directory is not the day that person took office.

Rows recorded automatically had that day as their start date. It is cleared; the day stays in `recorded_on`. Dates LYDO entered
by hand are left as they are.
"""
from django.db import migrations
from django.db.models import F


def clear(apps, schema_editor):
    Term = apps.get_model('sk_requirements', 'SKOfficialTerm')
    Term.objects.filter(origin='change', start_date=F('recorded_on')).update(start_date=None)


class Migration(migrations.Migration):
    dependencies = [('sk_requirements', '0015_snapshot_current_officials')]
    operations = [migrations.RunPython(clear, migrations.RunPython.noop)]
