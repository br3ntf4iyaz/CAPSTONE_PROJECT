from django.db import migrations, models


def merge_statuses(apps, schema_editor):
    """Under review is waiting. Rejected and suspended are returned to the person with a reason."""
    V = apps.get_model('verification', 'IDVerification')
    V.objects.filter(status='reviewing').update(status='pending')
    V.objects.filter(status__in=['rejected', 'suspended']).update(status='revision')


class Migration(migrations.Migration):

    dependencies = [
        ('verification', '0008_check_token'),
    ]

    operations = [
        migrations.RunPython(merge_statuses, migrations.RunPython.noop),
        migrations.AlterField(
            model_name='idverification',
            name='status',
            field=models.CharField(
                choices=[('pending', 'Waiting for review'), ('approved', 'Verified'), ('revision', 'Returned')],
                default='pending', max_length=20),
        ),
    ]
