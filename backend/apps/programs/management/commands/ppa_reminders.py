from django.core.management.base import BaseCommand

from apps.programs import ppa


class Command(BaseCommand):
    help = ('Tell authors once that an approved PPA starts within a week. The same check runs when they open their PPAs, '
            'so a daily scheduled task is optional.')

    def handle(self, *args, **opts):
        self.stdout.write(f'Approved PPAs starting soon: {ppa.remind_approaching()}')
