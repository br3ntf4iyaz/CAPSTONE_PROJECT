"""Remove the fictional demonstration organizations (is_demo = True) and everything that belongs to them.

    python manage.py remove_demo_orgs          # lists what it would remove, changes nothing
    python manage.py remove_demo_orgs --yes    # removes them, their uploaded sample files and the sample opportunity

Real organizations and real applications are never touched.
"""
from django.core.management.base import BaseCommand
from django.db import transaction

from apps.youth_orgs.models import OrgOpportunity, YouthOrganization


class Command(BaseCommand):
    help = 'Delete the demonstration organizations.'

    def add_arguments(self, parser):
        parser.add_argument('--yes', action='store_true')

    def handle(self, *args, **opts):
        demos = YouthOrganization.objects.filter(is_demo=True)
        self.stdout.write(f'Demonstration organizations ({demos.count()}):')
        for o in demos:
            self.stdout.write(f'  - {o.name}')
        if not opts['yes']:
            self.stdout.write('Nothing changed. Run again with --yes to delete them.')
            return
        with transaction.atomic():
            for o in demos:
                for d in o.documents.all():
                    if d.file:
                        d.file.delete(save=False)
                for r in o.reports.all():
                    if r.file:
                        r.file.delete(save=False)
                if o.nyc_document:
                    o.nyc_document.delete(save=False)
            demos.delete()
            OrgOpportunity.objects.filter(title__startswith='[DEMO]').delete()
        self.stdout.write(self.style.SUCCESS('Done. The demonstration organizations were deleted.'))
