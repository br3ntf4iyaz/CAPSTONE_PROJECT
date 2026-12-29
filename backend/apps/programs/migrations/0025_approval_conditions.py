from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('programs', '0024_ppa_notes')]
    operations = [migrations.AddField(model_name='programsubmission', name='approval_conditions', field=models.TextField(blank=True))]
