from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('courses', '0009_local_youth_development_office_names'),
        ('recognition', '0003_sync_badge_definitions'),
    ]

    operations = [
        migrations.AddField(
            model_name='badge',
            name='course',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='badges', to='courses.course'),
        ),
        migrations.AddField(
            model_name='badge',
            name='only_for',
            field=models.CharField(blank=True, max_length=80),
        ),
    ]
