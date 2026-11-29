from django.db import migrations

# The four demo records the seed command used to add to every youth account.
DEMO = [
    ('event_attendance', 'Attended SK Leadership Summit', 10),
    ('course_completion', 'Completed Leadership Fundamentals', 20),
    ('volunteer_activity', 'Participated in Clean-up Drive', 5),
    ('governance_participation', 'Attended Barangay Council Meeting', 10),
]


def remove_demo(apps, schema_editor):
    """Only rows that match a demo record exactly (type, text and credits) are deleted; anything LYDO typed in itself stays."""
    ComplianceRecord = apps.get_model('compliance', 'ComplianceRecord')
    for record_type, description, value in DEMO:
        ComplianceRecord.objects.filter(record_type=record_type, description=description, value=value, recorded_by__isnull=False).delete()


class Migration(migrations.Migration):

    dependencies = [
        ('compliance', '0005_skcompliancerecord'),
    ]

    operations = [
        migrations.RunPython(remove_demo, migrations.RunPython.noop),
    ]
