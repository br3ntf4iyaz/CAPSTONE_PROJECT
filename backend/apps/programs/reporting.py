"""LYDO's Reports page: what SK councils and youth organizations reported in a month, quarter or year.

It reads the same records as "PPAs & Reports" in the youth portal. A report is counted in the period in which it
reached LYDO: for an approved PPA proposal that is the day its accomplishment report was sent (not the day the
proposal was typed), for the other reports the day they were first submitted.
"""
import calendar

from django.db.models import Case, DateTimeField, F, OuterRef, Q, Subquery, When
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from .models import CATEGORY_CHOICES, SUBMITTER_TYPE, ProgramSubmission, SubmissionReviewLog, YouthProgram

REPORTS = ('ppa', 'policy')                      # sent on their own, without an approved proposal
ACCEPTED = ('approved', 'completed', 'in_progress', 'completion_submitted')
WAITING = ('pending', 'resubmitted')

IS_ACCEPTED = Q(submission_type__in=REPORTS, status__in=ACCEPTED) | Q(submission_type='proposal', status='approved', implementation_status='completed')
IS_WAITING = Q(submission_type__in=REPORTS, status__in=WAITING) | Q(submission_type='proposal', status='approved', implementation_status__in=('completion_submitted', 'awaiting_verification'))

KINDS = {'proposal': 'PPA (approved proposal)', 'ppa': 'Activity without proposal', 'policy': 'Policy'}
PARTICIPANTS = ('male_participants', 'female_participants', 'lgbtq_participants', 'prefer_not_say_participants')
QUARTERS = {1: 'Q1 (Jan–Mar)', 2: 'Q2 (Apr–Jun)', 3: 'Q3 (Jul–Sep)', 4: 'Q4 (Oct–Dec)'}


def _number(params, key, default, low, high):
    try:
        value = int(params.get(key) or default)
    except (TypeError, ValueError):
        raise ValidationError({'detail': f'"{key}" is a number.'})
    if not low <= value <= high:
        raise ValidationError({'detail': f'"{key}" is from {low} to {high}.'})
    return value


def _period(params):
    today = timezone.localdate()
    period = params.get('period') or 'monthly'
    if period not in ('monthly', 'quarterly', 'annual'):
        raise ValidationError({'detail': 'The period is monthly, quarterly or annual.'})
    year = _number(params, 'year', today.year, 2000, 2100)
    if period == 'annual':
        first, last, label = 1, 12, f'Full Year {year}'
    elif period == 'quarterly':
        quarter = _number(params, 'quarter', (today.month - 1) // 3 + 1, 1, 4)
        first, last, label = quarter * 3 - 2, quarter * 3, f'{QUARTERS[quarter]} {year}'
    else:
        first = last = _number(params, 'month', today.month, 1, 12)
        label = f'{calendar.month_name[first]} {year}'
    start = today.replace(year=year, month=first, day=1)
    end = today.replace(year=year, month=last, day=calendar.monthrange(year, last)[1])
    return period, year, start, end, label


def _reports():
    """Every report LYDO has to count, each with the moment it reached LYDO."""
    first_sent = SubmissionReviewLog.objects.filter(submission=OuterRef('pk'), action='submitted').order_by('created_at').values('created_at')[:1]
    return ProgramSubmission.objects.filter(IS_ACCEPTED | IS_WAITING).annotate(reported_at=Case(
        When(submission_type='proposal', then=Coalesce(F('completion_submitted_at'), F('completed_at'), F('submitted_at'))),
        default=Coalesce(Subquery(first_sent), F('submitted_at')),
        output_field=DateTimeField(),
    ))


def _count(rows, key):
    tally = {}
    for row in rows:
        if row[key]:
            tally[row[key]] = tally.get(row[key], 0) + 1
    return [{'label': label, 'count': n} for label, n in sorted(tally.items(), key=lambda kv: (-kv[1], kv[0]))]


def _s(n, word, many=None):
    return f'{n:,} {word if n == 1 else (many or word + "s")}'


def build(params):
    period, year, start, end, label = _period(params)
    barangay = (params.get('barangay') or '').strip()
    category = (params.get('category') or '').strip()
    categories, senders = dict(CATEGORY_CHOICES), dict(SUBMITTER_TYPE)

    qs = _reports().filter(reported_at__date__gte=start, reported_at__date__lte=end)
    if barangay:
        qs = qs.filter(barangay__iexact=barangay)   # exact, so "Barangay 1" never takes in Barangay 10 and 11
    if category:
        qs = qs.filter(category=category)
    waiting = set(_reports().filter(IS_WAITING).values_list('pk', flat=True))

    items, totals = [], dict.fromkeys(PARTICIPANTS, 0)
    spent = budget = 0
    for sub in qs.select_related('organization').order_by('-reported_at', '-pk'):
        people = {key: getattr(sub, key) or 0 for key in PARTICIPANTS}
        if sub.submission_type != 'policy':
            for key, n in people.items():
                totals[key] += n
            spent += sub.actual_disbursement or 0
            budget += sub.estimated_budget or 0
        sender = senders.get(sub.submitter_type, sub.submitter_type)
        items.append({
            'id': sub.pk, 'title': sub.title, 'type': sub.submission_type, 'kind': KINDS.get(sub.submission_type, sub.submission_type),
            'accepted': sub.pk not in waiting,
            'submitter': sub.organization.name if sub.organization else (f'SK {sub.barangay}' if sub.submitter_type == 'sk' and sub.barangay else sender),
            'submitter_type': sender, 'barangay': sub.barangay, 'category': categories.get(sub.category, ''),
            'reported_on': timezone.localtime(sub.reported_at).date().isoformat(),
            'participants': 0 if sub.submission_type == 'policy' else sum(people.values()),
            'spent': 0.0 if sub.submission_type == 'policy' else float(sub.actual_disbursement or 0),
        })

    total = len(items)
    policies = sum(1 for i in items if i['type'] == 'policy')
    activities = total - policies
    pending = sum(1 for i in items if not i['accepted'])
    participants = sum(totals.values())
    by_category = _count(items, 'category')
    by_barangay = _count(items, 'barangay')

    where = f' from Barangay {barangay}' if barangay else (f' from {_s(len(by_barangay), "barangay")}' if by_barangay else '')
    if not total:
        narrative = f'No accomplishment or policy report reached LYDO in {label}{where}.'
    else:
        parts = [f'In {label}, LYDO received {_s(total, "report")}{where}: {_s(activities, "accomplishment report")} and {_s(policies, "policy report")}.',
                 f'{total - pending:,} accepted by LYDO and {pending:,} still waiting for LYDO.']
        if participants:
            parts.append(f'The activities reported {_s(participants, "participant")} '
                         f'({totals["male_participants"]:,} male, {totals["female_participants"]:,} female, '
                         f'{totals["lgbtq_participants"]:,} LGBTQ+, {totals["prefer_not_say_participants"]:,} prefer not to say).')
        if spent:
            parts.append(f'Reported spending was ₱{spent:,.2f}.')
        if by_category:
            parts.append(f'The most frequent category was {by_category[0]["label"]} ({_s(by_category[0]["count"], "report")}).')
        narrative = ' '.join(parts)

    used = ProgramSubmission.objects.exclude(status='draft').exclude(barangay='').values_list('barangay', flat=True)
    return {
        'period_label': label, 'period': period, 'year': year,
        'filters': {'barangay': barangay, 'category': category, 'category_label': categories.get(category, '')},
        'summary': {
            'total': total, 'activity_reports': activities, 'policy_reports': policies, 'accepted': total - pending, 'waiting': pending,
            'participants': participants, **totals, 'budget': float(budget), 'spent': float(spent), 'barangays_reached': len(by_barangay),
        },
        'by_category': by_category, 'by_barangay': by_barangay[:10], 'by_submitter_type': _count(items, 'submitter_type'),
        'items': items, 'narrative': narrative,
        'options': {'categories': [{'value': v, 'label': t} for v, t in CATEGORY_CHOICES], 'barangays': sorted(set(used))},
    }


# ---------------------------------------------------------------------------
# Participants by month (Analytics)
# ---------------------------------------------------------------------------

def _activities():
    """Every activity with participants, once: the reports sent from "PPAs & Reports", and the programs LYDO typed itself.

    An activity belongs to the month it was held. A program made from an approved proposal is counted through its report only.
    """
    waiting = set(_reports().filter(IS_WAITING).values_list('pk', flat=True))
    categories = dict(CATEGORY_CHOICES)
    for sub in _reports().exclude(submission_type='policy').select_related('organization'):
        people = {key: getattr(sub, key) or 0 for key in PARTICIPANTS}
        if not sum(people.values()):
            continue
        held = sub.actual_start_date or sub.start_date or timezone.localtime(sub.reported_at).date()
        yield {
            'key': f's{sub.pk}', 'id': sub.pk, 'title': sub.title, 'held_on': held, 'category': categories.get(sub.category, ''),
            'by': sub.organization.name if sub.organization else (f'SK {sub.barangay}' if sub.barangay else ''),
            'accepted': sub.pk not in waiting, **people,
        }
    own = YouthProgram.objects.filter(proposal__isnull=True, submissions__isnull=True, start_date__isnull=False).exclude(status='cancelled')
    for program in own.select_related('organization'):
        if not (program.male_participants or program.female_participants):
            continue
        yield {
            'key': f'p{program.pk}', 'id': None, 'title': program.title, 'held_on': program.start_date, 'category': categories.get(program.category, ''),
            'by': program.organization.name if program.organization else (f'Barangay {program.barangay}' if program.barangay else 'LYDO'),
            'accepted': True, 'male_participants': program.male_participants, 'female_participants': program.female_participants,
            'lgbtq_participants': 0, 'prefer_not_say_participants': 0,
        }


def monthly_participants(params):
    """January to December of one year, with the activities behind each month."""
    this_year = timezone.localdate().year
    year = _number(params, 'year', this_year, 2000, 2100)
    everything = list(_activities())
    keys = dict(zip(('male', 'female', 'lgbtq', 'prefer_not_say'), PARTICIPANTS))
    group = params.get('participant') or ''
    if group and group not in keys:
        raise ValidationError({'detail': 'The participant category is male, female, lgbtq or prefer_not_say.'})
    chosen = params.get('activity') or ''
    # the activities of the year, for the "program" filter (listed before any filter, so another one can be picked)
    options = [{'key': a['key'], 'title': a['title']} for a in sorted(everything, key=lambda a: a['title'].lower()) if a['held_on'].year == year]
    if chosen:
        everything_shown = [a for a in everything if a['key'] == chosen]
    else:
        everything_shown = everything
    if group:   # only that category is counted; an activity with nobody of it drops out
        field = keys[group]
        everything_shown = [{**a, **{f: (a[f] if f == field else 0) for f in PARTICIPANTS}} for a in everything_shown if a[field]]

    def empty():
        return {**dict.fromkeys(keys, 0), 'total': 0, 'waiting': 0, 'activities': 0}

    months = [{'month': m, 'label': calendar.month_name[m], **empty(), 'rows': []} for m in range(1, 13)]
    totals, by_category = empty(), {}
    for item in sorted((a for a in everything_shown if a['held_on'].year == year), key=lambda a: (a['held_on'], a['title'])):
        people = sum(item[field] for field in PARTICIPANTS)
        for bucket in (months[item['held_on'].month - 1], totals):
            for key, field in keys.items():
                bucket[key] += item[field]
            bucket['total'] += people
            bucket['activities'] += 1
            bucket['waiting'] += 0 if item['accepted'] else people
        months[item['held_on'].month - 1]['rows'].append({
            'id': item['id'], 'title': item['title'], 'held_on': item['held_on'].isoformat(), 'by': item['by'],
            'category': item['category'], 'participants': people, 'accepted': item['accepted'],
        })
        if item['category']:
            by_category[item['category']] = by_category.get(item['category'], 0) + 1
    return {
        'year': year,
        'years': sorted({a['held_on'].year for a in everything} | {this_year, year}, reverse=True),
        'months': months,
        'totals': totals,
        'top_category': max(sorted(by_category), key=by_category.get) if by_category else '',
        'activity_options': options,
        'attendance': attendance_by_month(year, params.get('account') or ''),
    }


def attendance_by_month(year, account=''):
    """Event check-ins, which belong to accounts, so one person can be told apart from many visits.

    The accomplishment reports above only give numbers, so "unique people" can never be worked out from them.
    """
    from apps.events.models import EventRegistration

    if account and account not in ('general_youth', 'sk', 'youth_org_leader'):
        raise ValidationError({'detail': 'The account type is general_youth, sk or youth_org_leader.'})
    rows = EventRegistration.objects.filter(attended=True, status='approved')
    if account:
        rows = rows.filter(user__youth_type=account)
    months = [{'month': m, 'label': calendar.month_name[m], 'participations': 0, 'people': set()} for m in range(1, 13)]
    everyone, total = set(), 0
    for user_id, start in rows.values_list('user_id', 'event__start_datetime'):
        if not start:
            continue
        when = timezone.localtime(start)
        if when.year != year:
            continue
        month = months[when.month - 1]
        month['participations'] += 1
        month['people'].add(user_id)
        everyone.add(user_id)
        total += 1
    return {
        'months': [{'month': m['month'], 'label': m['label'], 'participations': m['participations'], 'unique': len(m['people'])} for m in months],
        'participations': total,
        'unique': len(everyone),
    }
