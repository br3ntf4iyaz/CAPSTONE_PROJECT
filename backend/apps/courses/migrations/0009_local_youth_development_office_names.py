from django.db import migrations, models

# LYDO is the Local Youth Development Office and LYDOP is the Local Youth Development Office Platform.
OLD_NEW = {
    'organization_name': ('Lucena City Youth Development Office', 'Local Youth Development Office'),
    'platform_name': ('LYDOP | Lucena Youth Leadership Hub', 'LYDOP | Local Youth Development Office Platform'),
    'footer_note': (
        'Issued through the LYDOP learning platform of the Lucena City Youth Development Office.',
        'Issued through the LYDOP learning platform of the Local Youth Development Office.',
    ),
}


def rename(apps, schema_editor):
    """Only rows that still hold the old default text are changed; text an administrator wrote is left alone."""
    CertificateSetting = apps.get_model('courses', 'CertificateSetting')
    for field, (old, new) in OLD_NEW.items():
        CertificateSetting.objects.filter(**{field: old}).update(**{field: new})


class Migration(migrations.Migration):

    dependencies = [
        ('courses', '0008_lesson_video_topic_and_resources'),
    ]

    operations = [
        migrations.AlterField(
            model_name='certificatesetting',
            name='organization_name',
            field=models.CharField(default='Local Youth Development Office', max_length=200),
        ),
        migrations.AlterField(
            model_name='certificatesetting',
            name='platform_name',
            field=models.CharField(default='LYDOP | Local Youth Development Office Platform', max_length=200),
        ),
        migrations.AlterField(
            model_name='certificatesetting',
            name='footer_note',
            field=models.CharField(default='Issued through the LYDOP learning platform of the Local Youth Development Office.', max_length=255),
        ),
        migrations.RunPython(rename, migrations.RunPython.noop),
    ]
