"""Tells an SK council what it still has to submit.

Checked when an SK official's app asks for notifications (no scheduled task is needed, so it works on hosting without one) and by the
daily `send_compliance_reminders` command. One notice per requirement per period, and one more when LYDO sets or changes a deadline:
the (person, key) pair is unique, so checking often never repeats a notice.

When is something "due"?
    MIL, RCB                     once the month or quarter has ended
    CBYDP, ABYIP, Annual Budget  during the year
    Linggo ng Kabataan           from August, when it is held
    the other documents          only when LYDO sets a deadline (LYDOP knows no schedule for them)
    anything                     also when an official deadline is 14 days away or less, or has passed
No deadline is ever invented: a date is mentioned only when LYDO configured it.
"""
import logging

from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.notifications.models import Notification

from . import sk_compliance as sk

logger = logging.getLogger(__name__)

SOON_DAYS = 14
CHECK_EVERY = 600                                   # seconds between two checks for the same person
NEEDS = ('not_submitted', 'overdue', 'draft')       # a returned document already has its own notice
ANNUAL = ('cbydp', 'abyip', 'annual_budget')


def _day(d):
    return f'{d:%B} {d.day}, {d.year}'


def _when(deadline, today):
    if deadline is None:
        return ''
    return f' It was due on {_day(deadline)}.' if deadline < today else f' It is due on {_day(deadline)}.'


def _close(deadline, today):
    return deadline is not None and (deadline - today).days <= SOON_DAYS


def _periodic(barangay, category, today):
    """(key, title, message) for the RCB or the MIL, or None."""
    years = [today.year - 1, today.year] if today.month == 1 else [today.year]     # December and Q4 are still owed in January
    slots = [(y, s) for y in years for s in sk.slot_details(barangay, category, y, today)]
    eligible = [(y, s) for y, s in slots if s['start'] <= today and (s['end'] < today or _close(s['deadline'], today))]
    missing = [s for _, s in eligible if s['status'] in NEEDS]
    if not missing:
        return None
    year, newest = eligible[-1]
    period = f"{year}-Q{newest['quarter']}" if newest['quarter'] else f"{year}-{newest['month']:02d}"
    short = sk.CATEGORY_BY_KEY[category]['short']
    latest = missing[-1]
    label = latest['label'] if latest['quarter'] is None else f"{latest['label']} {latest['start'].year}"
    earlier = len(missing) - 1
    more = f' {earlier} earlier {"period is" if earlier == 1 else "periods are"} also not submitted.' if earlier else ''
    return (f'due:{category}:{period}:{newest["deadline"] or ""}', f'Please submit your {short}',
            f'Your {short} for {label} has not been submitted.{_when(latest["deadline"], today)}{more}')


def due_items(barangay, today=None):
    """[(key, title, message, link)] of what this council has to submit now."""
    from apps.sk_requirements.states import directory_states
    today = today or timezone.localdate()
    out = []
    for row in directory_states([barangay], today)[barangay.id]:
        code, deadline = row['key'], row['due_date']
        if code in ('quarterly_cash', 'monthly_pr'):
            item = _periodic(barangay, code, today)
            if item:
                out.append((*item, '/sk-compliance'))
            continue
        if row['status'] not in NEEDS:
            continue
        yearly = code in ANNUAL or (code == 'linggo_kabataan' and today.month >= 8)
        if not (yearly or _close(deadline, today)):
            continue
        name = sk.CATEGORY_BY_KEY[code]['short'] if code in sk.CATEGORY_BY_KEY else row['label']
        state = 'is still a draft and has not been sent to LYDO' if row['status'] == 'draft' else 'has not been submitted'
        out.append((f'due:{code}:{today.year}:{deadline or ""}', f'Please submit your {name}',
                    f'Your {name} for {today.year} {state}.{_when(deadline, today)}', '/sk-compliance'))
    return out


def remind(users, barangay, today=None):
    """Send what is due to these people; what a person was already told is skipped. Returns how many notices were made."""
    items = due_items(barangay, today)
    sent = 0
    for user in users:
        told = set(Notification.objects.filter(user=user, submission_key__startswith='due:').values_list('submission_key', flat=True))
        for key, title, message, link in items:
            if key in told:
                continue
            try:
                with transaction.atomic():
                    Notification.objects.create(user=user, title=title, message=message, notification_type='system', link=link, submission_key=key)
                sent += 1
            except IntegrityError:
                pass    # another request made it at the same moment
    return sent


def remind_on_visit(user):
    """Called when a signed-in person's notifications are read. Only SK officials; never lets a problem break the inbox."""
    if getattr(user, 'role', '') != 'youth' or getattr(user, 'youth_type', '') != 'sk':
        return 0
    if not cache.add(f'sk-due-check:{user.pk}', 1, CHECK_EVERY):
        return 0
    try:
        barangay = sk.own_barangay(user)
        # only the representative submits, so only the representative is told what is due
        from apps.sk_requirements import representative
        return remind([user], barangay) if barangay and representative.is_representative(user, barangay) else 0
    except Exception:
        logger.exception('Could not check what SK user %s has to submit', user.pk)
        return 0
