from django.db import migrations

NEW = 'lydolucenacity@gmail.com'
OLD = ('lydo@lucenacity.gov.ph', 'lydo@lucena.gov.ph')


def use_real_email(apps, schema_editor):
    """The policy pages are saved in the database, so changing the code does not change them. Replace the old contact here."""
    Policy = apps.get_model('policies', 'PolicyDocument')
    for doc in Policy.objects.all():
        text = doc.content
        for old in OLD:
            text = text.replace(old, NEW)
        if text != doc.content:
            Policy.objects.filter(pk=doc.pk).update(content=text)   # the version is not raised: nobody has to accept again for a changed email


class Migration(migrations.Migration):
    dependencies = [('policies', '0001_initial')]
    operations = [migrations.RunPython(use_real_email, migrations.RunPython.noop)]
