"""LYDO's Reports page: what SK councils and youth organizations reported in a month, quarter or year.

It reads the same records as "PPAs & Reports" in the youth portal. A report is counted in the period in which it
reached LYDO: for an approved PPA proposal that is the day its accomplishment report was sent (not the day the
proposal was typed), for the other reports the day they were first submitted.
"""
import calendar
from datetime import date

from django.db.models import Case, DateTimeField, F, OuterRef, Q, Subquery, When
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from .models import CATEGORY_CHOICES, SUBMITTER_TYPE, ProgramSubmission, SubmissionReviewLog, YouthProgram

REPORTS = ('ppa', 'policy')                      # sent on their own, without an approved proposal
# What LYDO has done with a report. "completion_submitted" is the sender's own completion report: it waits for LYDO.
ACCEPTED = ('approved', 'completed', 'in_progress')
WAITING = ('pending', 'resubmitted', 'completion_submitted')
REVISION = ('revision_requested',)

IS_ACCEPTED = Q(submission_type__in=REPORTS, status__in=ACCEPTED) | Q(submission_type='proposal', status='approved', implementation_status='completed')
IS_WAITING = Q(submission_type__in=REPORTS, status__in=WAITING) | Q(submission_type='proposal', status='approved', implementation_status__in=('completion_submitted', 'awaiting_verification'))
IS_REVISION = Q(submission_type__in=REPORTS, status__in=REVISION) | Q(submission_type='proposal', status='approved', implementation_status='revision_requested')

STATE_LABEL = {'accepted': 'Accepted by LYDO', 'waiting': 'Waiting for LYDO', 'revision': 'Revision requested'}

KINDS = {'proposal': 'PPA (approved proposal)', 'ppa': 'Accomplishment report (no proposal)', 'policy': 'Policy'}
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


def _reports(with_revisions=False):
    """Every report LYDO has to count, each with the moment it reached LYDO (one row per submission, so a resubmission is never counted twice).

    A report LYDO sent back for revision is left out unless asked for: it is neither accepted nor waiting.
    """
    first_sent = SubmissionReviewLog.objects.filter(submission=OuterRef('pk'), action='submitted').order_by('created_at').values('created_at')[:1]
    wanted = IS_ACCEPTED | IS_WAITING | (IS_REVISION if with_revisions else Q(pk__in=[]))
    return ProgramSubmission.objects.filter(wanted).annotate(reported_at=Case(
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


def _state(sub):
    """accepted, waiting or revision: what LYDO has done with this report."""
    if sub.submission_type == 'proposal':
        return 'accepted' if sub.implementation_status == 'completed' else ('revision' if sub.implementation_status == 'revision_requested' else 'waiting')
    return 'accepted' if sub.status in ACCEPTED else ('revision' if sub.status in REVISION else 'waiting')


def _in_barangay(name):
    """The barangay written on the report, else that of its youth organization (an organization may have none)."""
    return Q(barangay__iexact=name) | Q(barangay='', organization__barangay__iexact=name)   # exact, so "Barangay 1" never takes in Barangay 10


def _where(sub):
    return sub.barangay or (sub.organization.barangay if sub.organization else '')


def _people(sub):
    """Participants of a report: the breakdown by sex, else the total the sender typed (counted once, never both)."""
    people = {key: getattr(sub, key) or 0 for key in PARTICIPANTS}
    return people, (0 if sum(people.values()) else (sub.actual_participants or 0))


def _date(value):
    return timezone.localtime(value).date().isoformat() if value else ''


def build(params):
    from . import monitoring

    period, year, start, end, label = _period(params)
    barangay = (params.get('barangay') or '').strip()
    category = (params.get('category') or '').strip()
    categories, senders = dict(CATEGORY_CHOICES), dict(SUBMITTER_TYPE)

    qs = _reports(with_revisions=True).filter(reported_at__date__gte=start, reported_at__date__lte=end)
    if barangay:
        qs = qs.filter(_in_barangay(barangay))
    if category:
        qs = qs.filter(category=category)

    items, totals, unspecified = [], dict.fromkeys(PARTICIPANTS, 0), 0
    waiting_people = spent = budget = 0
    for sub in qs.select_related('organization').order_by('-reported_at', '-pk'):
        state = _state(sub)
        people, loose = _people(sub)
        count = sum(people.values()) + loose
        policy = sub.submission_type == 'policy'
        if not policy:
            if state == 'accepted':   # only what LYDO accepted is counted as done; the rest is shown apart
                for key, n in people.items():
                    totals[key] += n
                unspecified += loose
                spent += sub.actual_disbursement or 0
                budget += sub.estimated_budget or 0
            else:
                waiting_people += count
        sender = senders.get(sub.submitter_type, sub.submitter_type)
        held = sub.policy_date_passed if policy else (sub.actual_start_date or sub.start_date)
        items.append({
            'id': sub.pk, 'title': sub.title, 'type': sub.submission_type, 'kind': KINDS.get(sub.submission_type, sub.submission_type),
            'state': state, 'status_label': STATE_LABEL[state], 'accepted': state == 'accepted',
            'submitter': sub.organization.name if sub.organization else (f'SK {sub.barangay}' if sub.submitter_type == 'sk' and sub.barangay else sender),
            'submitter_type': sender, 'barangay': _where(sub), 'category': categories.get(sub.category, ''),
            'reported_on': _date(sub.reported_at), 'activity_on': held.isoformat() if held else '',
            'accepted_on': _date(sub.completed_at or sub.approved_at or sub.reviewed_at) if state == 'accepted' else '',
            'participants': 0 if policy else count,
            'spent': 0.0 if policy else float(sub.actual_disbursement or 0),
            'expected': 0 if policy else (sub.expected_participants or 0), 'budget': 0.0 if policy else float(sub.estimated_budget or 0),
        })

    def tally(kind, state=None):
        return sum(1 for i in items if (kind is None or (i['type'] == 'policy') == (kind == 'policy')) and (state is None or i['state'] == state))

    total, policies = len(items), tally('policy')
    activities = total - policies
    pending, revisions = tally(None, 'waiting'), tally(None, 'revision')
    accepted = tally(None, 'accepted')
    participants = sum(totals.values()) + unspecified
    by_category = _count(items, 'category')
    by_barangay = _count(items, 'barangay')
    reached = {i['barangay'].lower(): i['barangay'] for i in items if i['accepted'] and i['type'] != 'policy' and i['barangay']}
    by_month = {}
    for i in items:
        m = int(i['reported_on'][5:7])
        by_month[m] = by_month.get(m, 0) + 1

    # the PPA proposals sent in this period, counted by the same rules as Project Monitoring
    proposals = ProgramSubmission.objects.filter(submission_type='proposal').exclude(status='draft').select_related('organization')
    proposals = proposals.filter(submitted_at__date__gte=start, submitted_at__date__lte=end)
    if barangay:
        proposals = proposals.filter(_in_barangay(barangay))
    if category:
        proposals = proposals.filter(category=category)
    proposals = list(proposals)
    ppa = monitoring.card_counts(proposals)
    done = [i for i in items if i['type'] == 'proposal' and i['accepted']]
    by_org = _count([{'o': s.organization.name} for s in proposals if s.organization], 'o')

    where = f' from Barangay {barangay}' if barangay else (f' from {_s(len(by_barangay), "barangay")}' if by_barangay else '')
    if not total:
        narrative = f'No accomplishment or policy report reached LYDO in {label}{where}.'
    else:
        parts = [f'In {label}, LYDO received {_s(total, "report")}{where}: {_s(activities, "accomplishment report")} and {_s(policies, "policy report")}.',
                 f'{accepted:,} accepted by LYDO, {pending:,} still waiting for LYDO' + (f' and {revisions:,} sent back for revision.' if revisions else '.')]
        if participants:
            parts.append(f'The accepted activities reported {_s(participants, "participant")} '
                         f'({totals["male_participants"]:,} male, {totals["female_participants"]:,} female, '
                         f'{totals["lgbtq_participants"]:,} LGBTQ+, {totals["prefer_not_say_participants"]:,} prefer not to say).')
        if spent:
            parts.append(f'Reported spending was ₱{spent:,.2f}.')
        if by_category:
            parts.append(f'The most frequent category was {by_category[0]["label"]} ({_s(by_category[0]["count"], "report")}).')
        narrative = ' '.join(parts)

    used = {_where(s) for s in ProgramSubmission.objects.exclude(status='draft').select_related('organization')}
    return {
        'period_label': label, 'period': period, 'year': year,
        'filters': {'barangay': barangay, 'category': category, 'category_label': categories.get(category, '')},
        'summary': {
            'total': total, 'activity_reports': activities, 'policy_reports': policies, 'accepted': accepted, 'waiting': pending, 'revision': revisions,
            'accomplishments': {'received': activities, 'accepted': tally('activity', 'accepted'), 'waiting': tally('activity', 'waiting'), 'revision': tally('activity', 'revision')},
            'policies': {'received': policies, 'accepted': tally('policy', 'accepted'), 'waiting': tally('policy', 'waiting'), 'revision': tally('policy', 'revision')},
            'participants': participants, **totals, 'unspecified_participants': unspecified, 'participants_waiting': waiting_people,
            'budget': float(budget), 'spent': float(spent), 'barangays_reached': len(reached),
        },
        'ppa': ppa,
        'plan_vs_actual': {   # verified PPAs of this period: what was proposed against what was reported
            'verified': len(done), 'expected_participants': sum(i['expected'] for i in done), 'actual_participants': sum(i['participants'] for i in done),
            'proposed_budget': sum(i['budget'] for i in done), 'actual_spent': sum(i['spent'] for i in done),
        },
        'by_category': by_category, 'by_barangay': by_barangay[:10], 'by_submitter_type': _count(items, 'submitter_type'),
        'by_organization': by_org[:10],
        'by_month': [{'label': calendar.month_name[m], 'count': n} for m, n in sorted(by_month.items())] if period != 'monthly' else [],
        'items': items, 'narrative': narrative,
        'options': {'categories': [{'value': v, 'label': t} for v, t in CATEGORY_CHOICES], 'barangays': sorted(b for b in used if b)},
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
            'key': f'p{program.pk}', 'id': None, 'title': program.title, 'held_on': program.start_date, 'category': ' / '.join(program.category_labels),
            'by': program.organization.name if program.organization else (f'Barangay {program.barangay}' if program.barangay else 'LYDO'),
            'accepted': True, 'male_participants': program.male_participants, 'female_participants': program.female_participants,
            'lgbtq_participants': 0, 'prefer_not_say_participants': 0,
        }


def recent_gender(params, limit=15):
    """Male and female participants of the latest ACCEPTED accomplishment reports (Analytics).

    Only reports LYDO accepted are used: a report that waits, was sent back, was rejected, a proposal without an accepted
    report and a policy never take part. ?date_from= and ?date_to= (YYYY-MM-DD) limit them by the day they reached LYDO.
    """
    qs = _reports().filter(IS_ACCEPTED).exclude(submission_type='policy')
    for key, lookup in (('date_from', 'reported_at__date__gte'), ('date_to', 'reported_at__date__lte')):
        value = (params.get(key) or '').strip()
        if value:
            try:
                qs = qs.filter(**{lookup: date.fromisoformat(value)})
            except ValueError:
                raise ValidationError({'detail': f'"{key}" is a date, like 2026-06-30.'})
    rows = []
    for sub in qs.order_by('-reported_at', '-pk'):
        if (sub.male_participants or 0) + (sub.female_participants or 0) == 0:
            continue
        rows.append({'id': sub.pk, 'title': sub.title, 'male': sub.male_participants or 0, 'female': sub.female_participants or 0,
                     'reported_on': _date(sub.reported_at)})
    return {'basis': 'accepted accomplishment reports', 'available': len(rows), 'rows': rows[:limit]}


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
