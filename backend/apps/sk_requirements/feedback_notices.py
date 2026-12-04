"""Who is told when a youth sends feedback about their SK."""
from django.contrib.auth import get_user_model

from apps.notifications.views import create_notification


def announce(feedback):
    """LYDO admins get a link to that very message; the SK officials of the barangay get a link to their inbox.
    An anonymous message stays anonymous in both notices."""
    User = get_user_model()
    who = 'A youth (anonymous)' if feedback.is_anonymous or not feedback.submitted_by else (feedback.submitted_by.full_name or 'A youth')
    barangay = feedback.barangay.barangay_name
    message = f'{who} sent a {feedback.get_category_display().lower()} to SK {barangay}: “{feedback.subject}”'
    for admin in User.objects.filter(role__in=['lgu_admin', 'super_admin'], is_active=True):
        create_notification(admin, 'New SK feedback', message, 'system', f'/admin/sk-feedback?feedback={feedback.pk}')
    officials = User.objects.filter(role='youth', youth_type='sk', is_active=True, profile__barangay__iexact=barangay)
    for official in officials.exclude(pk=feedback.submitted_by_id):
        create_notification(official, 'New feedback for your SK', message, 'system', '/sk-inbox')
