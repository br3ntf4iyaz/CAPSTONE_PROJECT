"""Older feedback gets its sender copied in, from the account that is still linked to it.

All of it was written to the SK, so `recipient` keeps its default. The earlier system kept no copy of the sender, so
this one is the account as it is on the day of the migration; `sender_details.copied_later` records that.
"""
from django.db import migrations

from apps.sk_requirements.identity import snapshot


def fill(apps, schema_editor):
    Feedback = apps.get_model('sk_requirements', 'SKFeedback')
    for feedback in Feedback.objects.filter(sender_ref__isnull=True, submitted_by__isnull=False):
        data = snapshot(feedback.submitted_by, apps.get_model)
        data['sender_details'] = {**data['sender_details'], 'copied_later': True}
        # it was sent to the SK of the sender's own barangay, so that is where the sender lived then
        if feedback.barangay_id:
            data['sender_barangay'] = feedback.barangay.barangay_name
        Feedback.objects.filter(pk=feedback.pk).update(**data)


class Migration(migrations.Migration):

    dependencies = [
        ('sk_requirements', '0017_skfeedback_deleted_by_sender_at_and_more'),
        ('accounts', '0012_accountsanction'),
        ('youth_orgs', '0011_app_status_backfill'),
    ]

    operations = [migrations.RunPython(fill, migrations.RunPython.noop)]
