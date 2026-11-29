from django.db import migrations

# The courses whose content is only about one track. A course still labelled General Youth gets its own track, so an SK member
# sees SK courses and an organization leader sees organization courses. A course an admin already gave another label is left alone.
TRACKS = {
    'SK Governance Fundamentals': 'sk_officials',
    'Financial Literacy for SK': 'sk_officials',
}


def label(apps, schema_editor):
    from apps.courses import lms_content_org
    Course = apps.get_model('courses', 'Course')
    tracks = dict(TRACKS)
    tracks[lms_content_org.TITLE] = lms_content_org.AUDIENCE
    for title, audience in tracks.items():
        Course.objects.filter(title=title, audience='general_youth').update(audience=audience)


class Migration(migrations.Migration):

    dependencies = [
        ('courses', '0009_local_youth_development_office_names'),
    ]

    operations = [
        migrations.RunPython(label, migrations.RunPython.noop),
    ]
