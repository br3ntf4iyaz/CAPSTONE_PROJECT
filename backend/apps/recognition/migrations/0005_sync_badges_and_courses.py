from django.db import migrations


def sync(apps, schema_editor):
    """Every badge says exactly how it is earned, the badge that cannot be earned is hidden, and every course gets its own badge."""
    from apps.recognition.awards import sync_badges, sync_course_badge
    Badge = apps.get_model('recognition', 'Badge')
    Course = apps.get_model('courses', 'Course')
    sync_badges(Badge)
    for course in Course.objects.all():
        sync_course_badge(course, Badge)


class Migration(migrations.Migration):

    dependencies = [
        ('recognition', '0004_badge_course_only_for'),
    ]

    operations = [
        migrations.RunPython(sync, migrations.RunPython.noop),
    ]
