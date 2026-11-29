from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from apps.accounts.backup_tools import BackupError, read_manifest, restore_backup


class Command(BaseCommand):
    help = 'Puts a backup made by backup_data back (database and files). The current database is saved first.'

    def add_arguments(self, parser):
        parser.add_argument('archive', help='Path of the backup zip')
        parser.add_argument('--check', action='store_true', help='Only check that the backup is whole; change nothing')
        parser.add_argument('--yes', action='store_true', help='Do not ask for confirmation')

    def handle(self, *args, **opts):
        archive = Path(opts['archive'])
        if not archive.is_file():
            raise CommandError(f'No such file: {archive}')
        try:
            manifest = read_manifest(archive)
        except BackupError as e:
            raise CommandError(str(e))
        self.stdout.write(f"Backup of {manifest['created_at']}: OK ({manifest['files']['private_media']} private files, {manifest['files']['media']} public files)")
        if opts['check']:
            return
        if not opts['yes']:
            self.stdout.write(self.style.WARNING('This REPLACES the current database with the one in the backup.'))
            if input('Type RESTORE to continue: ').strip() != 'RESTORE':
                raise CommandError('Cancelled. Nothing was changed.')
        try:
            safety = restore_backup(archive)
        except BackupError as e:
            raise CommandError(str(e))
        self.stdout.write(self.style.SUCCESS('Restored. Now press Reload on the Web tab.'))
        self.stdout.write(f'The database from before the restore was kept at: {safety}')
