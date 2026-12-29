from django.db import migrations


def clear_expiry(apps, schema_editor):
    """A registration lasts until LYDO revokes it: the end dates set under the old three-year rule no longer mean anything."""
    apps.get_model('youth_orgs', 'YouthOrganization').objects.exclude(registration_valid_until=None).update(registration_valid_until=None)


class Migration(migrations.Migration):
    dependencies = [('youth_orgs', '0013_member_count')]
    operations = [migrations.RunPython(clear_expiry, migrations.RunPython.noop)]
