from django.db import migrations


def sync(apps, schema_editor):
    """Hide the badges that were earned by the same actions as another badge (anyone who already holds one keeps it)."""
    from apps.recognition.awards import sync_badges
    sync_badges(apps.get_model('recognition', 'Badge'))


class Migration(migrations.Migration):

    dependencies = [
        ('recognition', '0005_sync_badges_and_courses'),
    ]

    operations = [
        migrations.RunPython(sync, migrations.RunPython.noop),
    ]
