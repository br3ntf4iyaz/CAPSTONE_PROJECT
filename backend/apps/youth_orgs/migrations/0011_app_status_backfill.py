from django.db import migrations


def backfill(apps, schema_editor):
    Org = apps.get_model('youth_orgs', 'YouthOrganization')
    Org.objects.filter(status='pending').update(app_status='pending_review')
    Org.objects.filter(status='rejected').update(app_status='rejected')


class Migration(migrations.Migration):
    dependencies = [('youth_orgs', '0010_registry_workflow')]
    operations = [migrations.RunPython(backfill, migrations.RunPython.noop)]
