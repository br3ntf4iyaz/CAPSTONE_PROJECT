from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from apps.accounts.backup_tools import BackupError, default_backup_dir, make_backup


class Command(BaseCommand):
    help = 'Saves the database and all uploaded files (including the ID photos) into one zip backup.'

    def add_arguments(self, parser):
        parser.add_argument('--dest', help=f'Folder for the backups (default: {default_backup_dir()})')
        parser.add_argument('--keep', type=int, default=14, help='How many of the newest backups to keep (default 14)')

    def handle(self, *args, **opts):
        try:
            path, manifest = make_backup(Path(opts['dest']) if opts['dest'] else None, opts['keep'])
        except BackupError as e:
            raise CommandError(str(e))
        size = path.stat().st_size / (1024 * 1024)
        self.stdout.write(self.style.SUCCESS(f'Backup saved: {path} ({size:.1f} MB)'))
        self.stdout.write(f"  private files: {manifest['files']['private_media']}, public files: {manifest['files']['media']}")
