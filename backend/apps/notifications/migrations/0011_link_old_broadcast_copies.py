from datetime import timedelta

from django.db import migrations


def link(apps, schema_editor):
    """Messages sent before inbox copies pointed to their broadcast: match them by their words and the moment they were made.

    The copies were created right after the broadcast row, so only rows made within ten minutes of it are taken.
    A message that cannot be matched stays as it is; nothing is deleted.
    """
    Broadcast = apps.get_model('notifications', 'BroadcastNotification')
    Notification = apps.get_model('notifications', 'Notification')
    # newest first, so two broadcasts with the same words each keep their own copies
    for b in Broadcast.objects.all().order_by('-sent_at', '-id'):
        Notification.objects.filter(
            broadcast__isnull=True, notification_type='announcement', title=b.title, message=b.message,
            created_at__gte=b.sent_at - timedelta(seconds=5), created_at__lte=b.sent_at + timedelta(minutes=10),
        ).update(broadcast=b)


class Migration(migrations.Migration):

    dependencies = [('notifications', '0010_notification_broadcast')]

    operations = [migrations.RunPython(link, migrations.RunPython.noop)]
