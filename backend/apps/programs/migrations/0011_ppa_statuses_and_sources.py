"""Brings the existing rows into the new, single set of statuses and says where each program came from. Nothing is deleted."""
from django.db import migrations


def forwards(apps, schema_editor):
    Submission = apps.get_model('programs', 'ProgramSubmission')
    Program = apps.get_model('programs', 'YouthProgram')
    # "reviewed" was never one of the statuses: such a report is still waiting for LYDO's decision
    Submission.objects.filter(status='reviewed').update(status='pending')
    # programs entered by a youth account came from that side; everything else was entered by LYDO
    for kind in ('sk', 'youth_org'):
        Program.objects.filter(submitter_type=kind, submitted_by__role='youth').update(source=kind)


class Migration(migrations.Migration):
    dependencies = [('programs', '0010_programsubmission_actual_activities_and_more')]
    operations = [migrations.RunPython(forwards, migrations.RunPython.noop)]
