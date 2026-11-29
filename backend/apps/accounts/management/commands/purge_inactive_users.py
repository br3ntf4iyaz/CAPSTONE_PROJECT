from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand

from apps.accounts.user_removal import delete_user_completely

User = get_user_model()


class Command(BaseCommand):
    help = (
        'Deletes the inactive accounts (and their ID photos). Staff and Super Admin accounts are never touched. '
        'Without --yes it only shows what would be deleted.'
    )

    def add_arguments(self, parser):
        parser.add_argument('--yes', action='store_true', help='Really delete. Without it nothing is changed.')

    def handle(self, *args, **opts):
        inactive = User.objects.filter(is_active=False, is_staff=False, is_superuser=False).exclude(role__in=['lgu_admin', 'super_admin']).order_by('date_joined')
        keep = User.objects.filter(is_active=True).order_by('date_joined')
        self.stdout.write(f'Will KEEP {keep.count()} active account(s):')
        for u in keep:
            self.stdout.write(f'  keep    {u.email}  ({u.get_full_name() or "no name"}, {u.role})')
        self.stdout.write(f'Inactive accounts to delete: {inactive.count()}')
        for u in inactive:
            self.stdout.write(f'  DELETE  {u.email}  ({u.get_full_name() or "no name"})')
        if not opts['yes']:
            self.stdout.write(self.style.WARNING('Nothing was deleted. Run again with --yes to delete the accounts listed above.'))
            return
        deleted = files = 0
        for u in list(inactive):
            files += delete_user_completely(u)
            deleted += 1
        self.stdout.write(self.style.SUCCESS(f'Deleted {deleted} account(s) and {files} file(s).'))
