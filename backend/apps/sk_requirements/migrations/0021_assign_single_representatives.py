from django.db import migrations


def assign(apps, schema_editor):
    """A barangay with exactly one verified SK account gets it as its representative. Where several exist, they ask and LYDO decides."""
    Barangay = apps.get_model('sk_requirements', 'SKBarangay')
    User = apps.get_model('accounts', 'User')
    for b in Barangay.objects.filter(representative__isnull=True):
        people = list(User.objects.filter(role='youth', youth_type='sk', is_active=True, profile__barangay__iexact=b.barangay_name,
                                          id_verification__status='approved')[:2])
        if len(people) == 1:
            b.representative = people[0]
            b.save(update_fields=['representative'])


class Migration(migrations.Migration):
    dependencies = [('sk_requirements', '0020_sk_representative'), ('verification', '0001_initial')]
    operations = [migrations.RunPython(assign, migrations.RunPython.noop)]
