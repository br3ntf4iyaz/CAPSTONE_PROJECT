from django.db import migrations

# (text in the saved pages, what it becomes): the blanks about who to contact are filled with the real LYDO email.
REPLACEMENTS = [
    ('Questions: [LYDO contact details to be confirmed], or email ', 'Questions: contact LYDO at '),
    ('Data protection officer / privacy contact: [to be completed by LYDO]. General contact: ', 'Privacy contact: LYDO, at '),
]


def fill(apps, schema_editor):
    Policy = apps.get_model('policies', 'PolicyDocument')
    for doc in Policy.objects.all():
        text = doc.content
        for old, new in REPLACEMENTS:
            text = text.replace(old, new)
        if text != doc.content:
            Policy.objects.filter(pk=doc.pk).update(content=text)   # the version stays: it is the same policy, only the contact is filled


class Migration(migrations.Migration):
    dependencies = [('policies', '0002_real_lydo_email')]
    operations = [migrations.RunPython(fill, migrations.RunPython.noop)]
