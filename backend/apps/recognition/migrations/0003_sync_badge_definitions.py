from django.db import migrations


class Migration(migrations.Migration):
    """The badge text is now synced by 0005, after the course and only_for columns exist. Kept so the history stays in order."""

    dependencies = [
        ('recognition', '0002_remove_leaderboardentry_mentorship_score_and_more'),
    ]

    operations = []
