"""Who is told what about a feedback. Nobody is told about their own action."""
from django.contrib.auth import get_user_model

from apps.notifications.views import create_notification

from .access import leaders_of, sk_officials_of

ADMIN_ROLES = ('lgu_admin', 'super_admin')


def _admins(except_for=None):
    return get_user_model().objects.filter(role__in=ADMIN_ROLES, is_active=True).exclude(pk=except_for)


def _about(feedback):
    if feedback.recipient == 'sk' and feedback.barangay:
        return f'SK {feedback.barangay.barangay_name}'
    if feedback.organization:
        return feedback.organization.name
    return feedback.get_recipient_display()


def announce(feedback):
    """LYDO gets a link to that very message, with the sender. The people it is addressed to get a notice;
    a sender who hid their name from the recipient is not named in it."""
    kind, about = feedback.get_category_display().lower(), _about(feedback)
    for admin in _admins(feedback.submitted_by_id):
        create_notification(admin, 'New user feedback', f'{feedback.sender_name} sent a {kind} for {about}: “{feedback.subject}”',
                            'system', f'/admin/user-feedback?feedback={feedback.pk}')
    if feedback.recipient == 'sk' and feedback.barangay:
        readers, title = sk_officials_of(feedback.barangay.barangay_name), 'New feedback for your SK'
    elif feedback.recipient == 'org_leader' and feedback.organization:
        readers, title = leaders_of(feedback.organization), 'New feedback for your organization'
    else:
        return
    who = 'A member (name hidden)' if feedback.is_anonymous else feedback.sender_name
    for reader in readers:
        if reader.pk != feedback.submitted_by_id:
            create_notification(reader, title, f'{who} sent a {kind} to {about}: “{feedback.subject}”', 'system', '/sk-feedback?tab=received')


def tell_sender(feedback, title, message):
    if feedback.submitted_by:
        link = '/sk-feedback?tab=mine' if feedback.deleted_by_sender_at else f'/sk-feedback?tab=mine&feedback={feedback.pk}'
        create_notification(feedback.submitted_by, title, message, 'system', link)


def announce_report(report):
    for admin in _admins(report.reporter_id):
        create_notification(admin, 'Feedback reported',
                            f'{report.reporter_name} reported the feedback “{report.feedback.subject}” ({report.get_reason_display()}). It is waiting for review.',
                            'system', f'/admin/user-feedback?feedback={report.feedback_id}')
