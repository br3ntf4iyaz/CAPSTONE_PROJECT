from django.core.management.base import BaseCommand

from apps.knowledge.reconcile import reconcile


class Command(BaseCommand):
    help = ('Check that the SK history and record versions are in step with the database, and record any difference. '
            'Use --check to look without writing. May be run daily as a scheduled task; safe to run again.')

    def add_arguments(self, parser):
        parser.add_argument('--check', action='store_true', help='Report only')

    def handle(self, *args, **opts):
        result = reconcile(fix=not opts['check'])
        word = 'behind' if opts['check'] else 'recorded'
        self.stdout.write(f'SK seats {word}: {result["sk_seats_behind"]}; record versions {word}: {sum(result["versions_behind"].values())} {result["versions_behind"] or ""}')
