from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('accounts', '0009_profile_id_card_details'),
    ]

    operations = [
        migrations.AddField(
            model_name='profile',
            name='office_address',
            field=models.CharField(blank=True, max_length=255),
        ),
    ]
