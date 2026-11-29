from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('verification', '0007_revision_suspended_history'),
    ]

    operations = [
        migrations.AddField(
            model_name='idverification',
            name='check_token',
            field=models.CharField(blank=True, max_length=64, null=True, unique=True),
        ),
        migrations.AddField(
            model_name='idverification',
            name='check_count',
            field=models.PositiveIntegerField(default=0),
        ),
        migrations.AddField(
            model_name='idverification',
            name='last_checked_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
