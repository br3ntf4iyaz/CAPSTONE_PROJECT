from django.db import migrations, models


def to_new_values(apps, schema_editor):
    """The organizations are only listed: nobody applies to join one through the system. NYC registration is only a recorded result."""
    Org = apps.get_model('youth_orgs', 'YouthOrganization')
    Org.objects.filter(application_mode='in_app').update(application_mode='contact')
    Org.objects.exclude(nyc_status='registered').update(nyc_status='not_registered')


class Migration(migrations.Migration):

    dependencies = [
        ('youth_orgs', '0014_registration_has_no_expiry'),
    ]

    operations = [
        migrations.RunPython(to_new_values, migrations.RunPython.noop),
        migrations.DeleteModel(name='OrgMembershipEvent'),
        migrations.DeleteModel(name='OrgMembershipApplication'),
        migrations.DeleteModel(name='OrgReport'),
        migrations.DeleteModel(name='OrgRenewal'),
        migrations.DeleteModel(name='OrgOpportunityRecord'),
        migrations.DeleteModel(name='OrgOpportunity'),
        migrations.DeleteModel(name='OrgLydcNomination'),
        migrations.RemoveField(model_name='youthorganization', name='registration_valid_until'),
        migrations.RemoveField(model_name='youthorganization', name='nyc_endorsement_ref'),
        migrations.RemoveField(model_name='youthorganization', name='nyc_endorsed_at'),
        migrations.RemoveField(model_name='youthorganization', name='nyc_remarks'),
        migrations.RemoveField(model_name='registrysettings', name='validity_years'),
        migrations.RemoveField(model_name='registrysettings', name='reminder_days'),
        migrations.AlterField(
            model_name='youthorganization', name='application_mode',
            field=models.CharField(choices=[('external', "Apply through the organization's own link"), ('contact', 'Contact the organization')], default='contact', max_length=10),
        ),
        migrations.AlterField(
            model_name='youthorganization', name='nyc_status',
            field=models.CharField(choices=[('not_registered', 'Not registered with NYC'), ('registered', 'NYC Registered / YORP Verified')], default='not_registered', max_length=15),
        ),
    ]
