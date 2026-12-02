"""The history of who held each SK seat.

The directory (SKBarangay.sk_chairperson and SKMember) shows only who is there now, and an edit replaces the name. Every change is
therefore also written to SKOfficialTerm: the old holder's row is closed with a date and a new row is opened. Rows are never
deleted by the system. It listens to the models themselves, so the admin portal, an SK editing their own council, Django admin and
management commands are all recorded. (A queryset .update() or bulk_create() skips model signals; nothing in the portal uses them
for officials.)
"""
import re

from django.db.models.signals import post_delete, post_save
from django.dispatch import receiver
from django.utils import timezone

from .models import SKBarangay, SKMember, SKOfficialTerm

# the stand-in names written by `ensure_sk_officials` for seats nobody has been entered in yet: not a person
PLACEHOLDER = re.compile(r'^\s*sk\s+(chair(person|man)?|kagawad|secretary|treasurer)(\s*#?\d+)?\s*$', re.I)


def is_real_name(name):
    return bool((name or '').strip()) and not PLACEHOLDER.match(name)


def _norm(name):
    return ' '.join((name or '').lower().split())


def record_seat(barangay, position, name, member_id=None, origin='change'):
    """Make the history agree with the seat as it is now."""
    current = SKOfficialTerm.objects.filter(end_date__isnull=True, closed=False)
    current = current.filter(seat_member_id=member_id) if member_id else current.filter(barangay=barangay, position='chairperson', seat_member_id__isnull=True)
    current = list(current)
    name = ' '.join((name or '').split())
    same = [t for t in current if _norm(t.name) == _norm(name) and t.position == position and t.barangay_id == barangay.pk]
    if same:
        return same[0]
    for term in current:
        term.close()
    if not is_real_name(name):
        return None
    return SKOfficialTerm.objects.create(
        barangay=barangay, barangay_name=barangay.barangay_name, position=position, seat_member_id=member_id, name=name,
        # when someone replaces or joins, today is when the directory changed; for the first snapshot the start is unknown
        start_date=None if origin == 'snapshot' else timezone.localdate(), origin=origin,
    )


def close_seat(member_id=None, barangay_id=None):
    qs = SKOfficialTerm.objects.filter(end_date__isnull=True, closed=False)
    qs = qs.filter(seat_member_id=member_id) if member_id else qs.filter(barangay_id=barangay_id)
    for term in qs:
        term.close()


@receiver(post_save, sender=SKMember, dispatch_uid='sk_history_member_saved')
def member_saved(sender, instance, raw=False, **kwargs):
    if not raw:
        record_seat(instance.barangay, instance.position, instance.name, member_id=instance.pk)


@receiver(post_delete, sender=SKMember, dispatch_uid='sk_history_member_deleted')
def member_deleted(sender, instance, **kwargs):
    close_seat(member_id=instance.pk)


@receiver(post_save, sender=SKBarangay, dispatch_uid='sk_history_barangay_saved')
def barangay_saved(sender, instance, raw=False, **kwargs):
    if not raw:
        record_seat(instance, 'chairperson', instance.sk_chairperson)


@receiver(post_delete, sender=SKBarangay, dispatch_uid='sk_history_barangay_deleted')
def barangay_deleted(sender, instance, **kwargs):
    for term in SKOfficialTerm.objects.filter(barangay_name=instance.barangay_name, end_date__isnull=True, closed=False):
        term.close()
