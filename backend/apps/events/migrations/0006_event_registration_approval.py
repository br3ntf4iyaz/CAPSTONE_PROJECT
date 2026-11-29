from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('events', '0005_event_checkin'),
    ]

    operations = [
        migrations.AddField(
            model_name='event',
            name='requires_approval',
            field=models.BooleanField(default=False),
        ),
        # every registration that exists today was confirmed at once, so it stays approved
        migrations.AddField(
            model_name='eventregistration',
            name='status',
            field=models.CharField(choices=[('pending', 'Pending approval'), ('approved', 'Approved'), ('declined', 'Declined')], default='approved', max_length=10),
        ),
        migrations.AddField(
            model_name='eventregistration',
            name='reviewed_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
