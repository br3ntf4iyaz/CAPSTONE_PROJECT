"""Start the SK history with the officials who are in the directory today.

Their real start dates were never recorded, so none is written: only the day they entered the history. Nothing earlier is made up.
"""
import re

from django.db import migrations

PLACEHOLDER = re.compile(r'^\s*sk\s+(chair(person|man)?|kagawad|secretary|treasurer)(\s*#?\d+)?\s*$', re.I)


def snapshot(apps, schema_editor):
    Barangay = apps.get_model('sk_requirements', 'SKBarangay')
    Member = apps.get_model('sk_requirements', 'SKMember')
    Term = apps.get_model('sk_requirements', 'SKOfficialTerm')
    if Term.objects.exists():
        return
    rows = []

    def add(barangay, position, name, member_id=None):
        name = ' '.join((name or '').split())
        if name and not PLACEHOLDER.match(name):
            rows.append(Term(barangay=barangay, barangay_name=barangay.barangay_name, position=position, name=name, seat_member_id=member_id, origin='snapshot'))

    for barangay in Barangay.objects.all():
        add(barangay, 'chairperson', barangay.sk_chairperson)
    for member in Member.objects.select_related('barangay'):
        add(member.barangay, member.position, member.name, member.pk)
    Term.objects.bulk_create(rows)


class Migration(migrations.Migration):
    dependencies = [('sk_requirements', '0014_skofficialterm')]
    operations = [migrations.RunPython(snapshot, migrations.RunPython.noop)]
