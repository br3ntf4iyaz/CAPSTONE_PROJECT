from django.db import migrations
from django.utils import timezone

KEY = ('cbydp', 'abyip', 'annual_budget')


def accept_waiting(apps, schema_editor):
    """Only CBYDP, ABYIP and the Annual Budget wait for LYDO now. What the SK already sent of the other documents counts."""
    now = timezone.now()
    SKRequirement = apps.get_model('sk_requirements', 'SKRequirement')
    (SKRequirement.objects.filter(status='submitted', reviewed_at__isnull=True)
     .exclude(requirement_type__in=KEY).exclude(file='').exclude(file__isnull=True).update(reviewed_at=now))
    Record = apps.get_model('compliance', 'SKComplianceRecord')
    Record.objects.filter(status__in=('submitted', 'under_verification')).exclude(category__in=KEY).update(status='verified', reviewed_at=now)


class Migration(migrations.Migration):
    dependencies = [('sk_requirements', '0018_feedback_sender_backfill'), ('compliance', '0006_remove_demo_participation')]
    operations = [migrations.RunPython(accept_waiting, migrations.RunPython.noop)]
