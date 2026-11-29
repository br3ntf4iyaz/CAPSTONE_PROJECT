from django.db import migrations


def sync(apps, schema_editor):
    """Every badge now says exactly how it is earned; the one that cannot be earned on the platform is hidden."""
    from apps.recognition.awards import sync_badges
    sync_badges(apps.get_model('recognition', 'Badge'))


class Migration(migrations.Migration):

    dependencies = [
        ('recognition', '0002_remove_leaderboardentry_mentorship_score_and_more'),
    ]

    operations = [
        migrations.RunPython(sync, migrations.RunPython.noop),
    ]
