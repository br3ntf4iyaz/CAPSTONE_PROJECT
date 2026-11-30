"""Tell the leader of a registered organization that its registration is close to ending or has ended.

Run it once a day (PythonAnywhere: Tasks tab, daily):   python manage.py send_renewal_reminders
It never repeats itself: an organization is reminded at most once every 14 days.
"""
from datetime import timedelta

from django.core.management.base import BaseCommand
from django.utils import timezone

from apps.notifications.views import create_notification
from apps.youth_orgs.models import OrgRegistryEvent, RegistrySettings, YouthOrganization


class Command(BaseCommand):
    help = 'Send renewal reminders for registrations that end soon or already ended.'

    def handle(self, *args, **opts):
        today = timezone.localdate()
        window = today + timedelta(days=RegistrySettings.get().reminder_days)
        sent = 0
        for org in YouthOrganization.objects.filter(app_status='approved', lifecycle='active', registration_valid_until__lte=window).exclude(org_kind=''):
            if OrgRegistryEvent.objects.filter(organization=org, kind='renewal', action='reminder', created_at__gte=timezone.now() - timedelta(days=14)).exists():
                continue
            days = (org.registration_valid_until - today).days
            text = (f'The registration of "{org.name}" ended {-days} day(s) ago. Submit your renewal so LYDO can review it.' if days < 0
                    else f'The registration of "{org.name}" ends in {days} day(s) ({org.registration_valid_until:%B %d, %Y}). Open your organization and submit your renewal.')
            if org.submitted_by:
                create_notification(org.submitted_by, 'Registration renewal reminder', text, 'system', link='/organizations')
            OrgRegistryEvent.objects.create(organization=org, kind='renewal', action='reminder', note=text)
            sent += 1
        self.stdout.write(f'{sent} reminder(s) sent.')
