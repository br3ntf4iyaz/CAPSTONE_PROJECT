"""The PPA workflow: proposal -> LYDO review -> approval -> Programs registry -> implementation -> accomplishment report -> verification.

One ProgramSubmission row (submission_type 'proposal') carries a PPA through all of it, so nothing is typed or stored twice:
`status` is where the proposal stands, `implementation_status` is how the approved activity is going. Every step is written to
the review history. Who may do what is decided here, on the server.
"""
import datetime as dt

import bleach
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.accounts.verification import is_id_verified
from apps.notifications.models import Notification

from .models import ProgramSubmission, SubmissionReviewLog, YouthProgram

ADMINS = ('lgu_admin', 'super_admin')

EDITABLE = ('draft', 'revision_requested')                       # the proposal may be changed
UNDER_REVIEW = ('pending', 'resubmitted')
REPORTABLE = ('not_started', 'ongoing', 'revision_requested')    # progress and the accomplishment report may be sent
AT_LYDO = ('completion_submitted', 'awaiting_verification')
EVIDENCE = ('completion_photo', 'attendance', 'completion_document')
REMIND_DAYS = 7


def is_admin(user):
    return bool(user and user.is_authenticated and user.role in ADMINS)


# ── who a person submits for ─────────────────────────────────────────────────

def submitter_type_of(user):
    if getattr(user, 'role', '') != 'youth':
        return None
    return {'sk': 'sk', 'youth_org_leader': 'youth_org'}.get(getattr(user, 'youth_type', ''))


def sk_barangay_of(user):
    from apps.sk_requirements.views import _own_barangay

    own = _own_barangay(user)
    return own.barangay_name if own else ''


def organizations_of(user):
    """Approved organizations this leader registered or is recorded as an officer of."""
    from apps.youth_orgs.models import YouthOrganization

    if submitter_type_of(user) != 'youth_org':
        return YouthOrganization.objects.none()
    return YouthOrganization.objects.filter(Q(submitted_by=user) | Q(officers__user=user), status='approved').distinct()


def context_for(user):
    """What the proposal form needs to know about this account, and why it may not propose (if so)."""
    kind = submitter_type_of(user)
    out = {'submitter_type': kind, 'verified': is_id_verified(user), 'barangay': '', 'organizations': [], 'can_propose': False, 'reason': ''}
    if kind is None:
        out['reason'] = 'Only SK officials propose PPAs.'
        return out
    if kind != 'sk':
        out['organizations'] = [{'id': o.pk, 'name': o.name, 'barangay': o.barangay} for o in organizations_of(user)]
        out['reason'] = 'Only SK officials propose PPAs. A youth organization sends its reports instead.'
        return out
    if kind == 'sk':
        out['barangay'] = sk_barangay_of(user)
    else:
        out['organizations'] = [{'id': o.pk, 'name': o.name, 'barangay': o.barangay} for o in organizations_of(user)]
    if not out['verified']:
        out['reason'] = 'Verify your identity first (Verify ID). LYDO must know who is proposing.'
    elif kind == 'sk' and not out['barangay']:
        out['reason'] = 'Add your barangay to your profile. It must be a barangay with an SK council in the system.'
    elif kind == 'youth_org' and not out['organizations']:
        out['reason'] = 'You need a youth organization that you registered and LYDO approved.'
    else:
        out['can_propose'] = True
    return out


def accessible(user, qs):
    """The submissions a person may open. Drafts are their author's alone; after that a verified SK of the same barangay, or a
    leader of the same organization, sees them too."""
    if is_admin(user):
        return qs
    mine = Q(submitted_by=user)
    if submitter_type_of(user) == 'sk' and is_id_verified(user):
        barangay = sk_barangay_of(user)
        if barangay:
            mine |= Q(submitter_type='sk', barangay__iexact=barangay) & ~Q(status='draft')
    orgs = list(organizations_of(user).values_list('pk', flat=True)) if is_id_verified(user) else []
    if orgs:
        mine |= Q(organization_id__in=orgs) & ~Q(status='draft')
    return qs.filter(mine).distinct()


def may_work_on(user, sub):
    """May update progress and send the accomplishment report: the author, or a colleague who may open it."""
    return sub.submitted_by_id == user.id or (not is_admin(user) and accessible(user, ProgramSubmission.objects.filter(pk=sub.pk)).exists())


# ── history and notifications ────────────────────────────────────────────────

def log(sub, action, actor, notes=''):
    return SubmissionReviewLog.objects.create(submission=sub, action=action, actor=actor, notes=notes)


def _send(user, key, title, message, link):
    """One notification for one event: the key is unique per person, so a retry or a double click cannot send it twice."""
    Notification.objects.get_or_create(user=user, submission_key=key[:60], defaults={
        'title': title[:255], 'message': message, 'notification_type': 'project', 'link': link})


def _event_key(sub, event):
    n = sub.review_logs.filter(action=event).count()
    return f'ppa:{sub.pk}:{event}:{n}'


def tell_submitter(sub, event, title, message):
    if sub.submitted_by:
        _send(sub.submitted_by, _event_key(sub, event), title, message, f'/submissions/{sub.pk}')


def tell_admins(sub, event, title, message):
    for admin in get_user_model().objects.filter(role__in=ADMINS, is_active=True):
        _send(admin, _event_key(sub, event), title, message, f'/admin/projects?review={sub.pk}')


def _who(sub):
    return sub.organization.name if sub.organization_id and sub.organization else (f'SK {sub.barangay}' if sub.barangay else 'A submitter')


def _name(sub):
    return f'"{sub.title[:60]}"'


def _locked(sub):
    return ProgramSubmission.objects.select_for_update().get(pk=sub.pk)


def _need(condition, message):
    if not condition:
        raise ValidationError({'detail': message})


def _text(data, key, label, limit=5000):
    value = str(data.get(key, '') or '').strip()
    if not value:
        raise ValidationError({key: [f'{label} is required.'], 'detail': f'{label} is required.'})
    return value[:limit]


# ── a report of an activity done without an approved proposal ─────────────────

ACTIVITY_REQUIRED = (('title', 'Title'), ('category', 'Center of Participation'), ('actual_start_date', 'Date conducted'),
                     ('location', 'Venue'), ('actual_beneficiaries', 'Who benefited'), ('actual_disbursement', 'Actual disbursement'))

# what is written about an activity is in the attached report, so these fields point there instead of being typed again
IN_REPORT = 'See the attached accomplishment report.'
REPORT_DOCUMENTS = ('completion_document', 'supporting')


def ready_activity_report(sub):
    """Checks the report is complete before it goes to LYDO, and fills in what follows from it."""
    missing = [label for name, label in ACTIVITY_REQUIRED if getattr(sub, name) in (None, '')]
    total = sum(getattr(sub, k) or 0 for k in ('male_participants', 'female_participants', 'lgbtq_participants', 'prefer_not_say_participants'))
    if not total:
        missing.append('Number of participants')
    if not (sub.file or sub.attachments.filter(kind__in=REPORT_DOCUMENTS).exists()):
        missing.append('The accomplishment report document')
    _need(not missing, 'Fill in before submitting: ' + ', '.join(missing) + '.')
    end = sub.actual_end_date or sub.actual_start_date
    _need(sub.actual_start_date <= timezone.localdate(), 'The date conducted cannot be in the future. For an activity still to be done, send a PPA proposal.')
    _need(end >= sub.actual_start_date, 'The end date is before the start date.')
    sub.start_date, sub.end_date, sub.actual_participants = sub.actual_start_date, end, total
    sub.actual_activities = sub.actual_activities or IN_REPORT
    sub.outcomes_narrative = sub.outcomes_narrative or IN_REPORT


def ready_policy(sub):
    missing = [label for name, label in (('title', 'Title'), ('policy_type', 'Type of policy'), ('policy_date_passed', 'Date passed'), ('description', 'Brief description'))
               if getattr(sub, name) in (None, '')]
    if not (sub.file or sub.attachments.exists()):
        missing.append('The policy document')
    _need(not missing, 'Fill in before submitting: ' + ', '.join(missing) + '.')
    _need(sub.policy_date_passed <= timezone.localdate(), 'The date passed cannot be in the future.')


def kind_words(sub):
    return 'policy report' if sub.submission_type == 'policy' else 'accomplishment report'


# ── the proposal ─────────────────────────────────────────────────────────────

REQUIRED = (('title', 'PPA title'), ('category', 'Category'),
            ('target_beneficiaries', 'Target beneficiaries'), ('expected_participants', 'Expected number of participants'),
            ('start_date', 'Proposed implementation date'), ('location', 'Location or venue'), ('estimated_budget', 'Proposed budget'),
            ('responsible', 'Person or organization responsible'))


@transaction.atomic
def submit(sub, user):
    sub = _locked(sub)
    if sub.submitted_by_id != user.id:
        raise PermissionDenied('Only the person who wrote the proposal sends it.')
    _need(sub.status in EDITABLE, 'Only a draft, or a proposal sent back for revision, can be submitted.')
    _need(context_for(user)['can_propose'], context_for(user)['reason'])
    missing = [label for name, label in REQUIRED if getattr(sub, name) in (None, '')]
    # the description, objectives and expected outcomes are written in this document
    if not (sub.file or sub.attachments.filter(kind__in=('main_proposal', 'supporting')).exists()):
        missing.append('The proposal document')
    _need(not missing, 'Fill in before submitting: ' + ', '.join(missing) + '.')
    again = sub.status == 'revision_requested'
    sub.status = 'resubmitted' if again else 'pending'
    sub.received_at = None
    sub.submitted_at = timezone.now() if not again else sub.submitted_at
    sub.save()
    event = 'resubmitted' if again else 'submitted'
    log(sub, event, user, 'Resubmitted after revision.' if again else 'Submitted for review.')
    tell_submitter(sub, event, 'Proposal submitted', f'Your PPA proposal {_name(sub)} was sent to LYDO for review.')
    tell_admins(sub, event, f'{"Proposal resubmitted" if again else "New PPA proposal"}: {sub.title[:60]}', f'{_who(sub)} {"resubmitted" if again else "submitted"} a PPA proposal.')
    return sub


@transaction.atomic
def receive(sub, admin):
    """LYDO opened the proposal: noted once for each time it was sent."""
    sub = _locked(sub)
    if sub.status in UNDER_REVIEW and sub.received_at is None:
        sub.received_at = timezone.now()
        sub.save(update_fields=['received_at'])
        log(sub, 'received', admin)
        tell_submitter(sub, 'received', 'Proposal received by LYDO', f'LYDO has received and opened your proposal {_name(sub)}.')
    return sub


@transaction.atomic
def approve(sub, admin, notes='', conditions=''):
    sub = _locked(sub)
    _need(sub.status in UNDER_REVIEW, 'This proposal is not waiting for review.')
    now = timezone.now()
    program = sub.registry_program
    if program is None:
        program = YouthProgram.objects.create(
            title=sub.title, category=sub.category, status='upcoming', submitter_type=sub.submitter_type, source=sub.submitter_type,
            organization=sub.organization, barangay=sub.barangay, description=sub.description, objectives=sub.objectives,
            target_beneficiaries=sub.target_beneficiaries, start_date=sub.start_date, end_date=sub.end_date, location=sub.location,
            submitted_by=sub.submitted_by, contact_person=sub.responsible[:150],
            is_published=False)   # approval and publication are separate decisions
    sub.registry_program = program
    sub.status, sub.implementation_status = 'approved', 'not_started'
    sub.admin_notes, sub.reviewed_by, sub.reviewed_at, sub.approved_at = notes, admin, now, now
    sub.approval_conditions = conditions.strip()
    sub.save()
    log(sub, 'approved', admin, (notes + (' Conditions: ' + sub.approval_conditions if sub.approval_conditions else '')).strip())
    tell_submitter(sub, 'approved', 'Proposal approved' + (' with conditions' if sub.approval_conditions else ''),
                   f'Your PPA proposal {_name(sub)} was approved.' + (f' Conditions: {sub.approval_conditions[:200]}' if sub.approval_conditions else '') + (f' LYDO: {notes[:160]}' if notes else ''))
    return sub


@transaction.atomic
def request_revision(sub, admin, notes):
    sub = _locked(sub)
    _need(sub.status in UNDER_REVIEW, 'This proposal is not waiting for review.')
    _need(notes.strip(), 'Say what has to be revised.')
    sub.status, sub.revision_notes, sub.reviewed_by, sub.reviewed_at = 'revision_requested', notes.strip(), admin, timezone.now()
    sub.save()
    log(sub, 'revision_requested', admin, notes.strip())
    tell_submitter(sub, 'revision_requested', 'Proposal revision requested', f'Please revise {_name(sub)}: {notes.strip()[:200]}')
    return sub


@transaction.atomic
def reject(sub, admin, notes):
    sub = _locked(sub)
    _need(sub.status in UNDER_REVIEW, 'This proposal is not waiting for review.')
    _need(notes.strip(), 'Give the reason for rejecting.')
    sub.status, sub.admin_notes, sub.reviewed_by, sub.reviewed_at = 'rejected', notes.strip(), admin, timezone.now()
    sub.save()
    log(sub, 'rejected', admin, notes.strip())
    tell_submitter(sub, 'rejected', 'Proposal not approved', f'{_name(sub)} was not approved. Reason: {notes.strip()[:200]}')
    return sub


@transaction.atomic
def cancel(sub, user, reason):
    sub = _locked(sub)
    if not (is_admin(user) or sub.submitted_by_id == user.id):
        raise PermissionDenied('Only the author or LYDO can cancel this PPA.')
    _need(sub.status in ('pending', 'resubmitted', 'revision_requested', 'approved') and sub.implementation_status != 'completed',
          'This PPA can no longer be cancelled.')
    _need(reason.strip(), 'Give the reason for cancelling.')
    sub.status = 'cancelled'
    sub.save(update_fields=['status', 'updated_at'])
    if sub.registry_program:
        YouthProgram.objects.filter(pk=sub.registry_program_id).update(status='cancelled', updated_at=timezone.now())
    log(sub, 'cancelled', user, reason.strip())
    if is_admin(user):
        tell_submitter(sub, 'cancelled', 'PPA cancelled', f'{_name(sub)} was cancelled by LYDO. Reason: {reason.strip()[:200]}')
    else:
        tell_admins(sub, 'cancelled', f'PPA cancelled: {sub.title[:60]}', f'{_who(sub)} cancelled it. Reason: {reason.strip()[:200]}')
    return sub


# ── implementation and the accomplishment report ─────────────────────────────

def _set_program(sub, status, **extra):
    if sub.registry_program_id:
        program = sub.registry_program
        program.status = status
        for key, value in extra.items():
            setattr(program, key, value)
        program.save()


def _working(sub, user):
    if not may_work_on(user, sub):
        raise PermissionDenied('This PPA belongs to another barangay or organization.')
    _need(sub.status == 'approved', 'Only an approved PPA has an implementation.')
    _need(sub.implementation_status in REPORTABLE, 'The accomplishment report is already with LYDO, or the PPA is completed.')


@transaction.atomic
def update_progress(sub, user, data):
    sub = _locked(sub)
    _working(sub, user)
    try:
        percent = int(data.get('progress_percent', sub.progress_percent))
    except (TypeError, ValueError):
        raise ValidationError({'detail': 'Progress is a number from 0 to 100.'})
    _need(0 <= percent <= 100, 'Progress is a number from 0 to 100.')
    state = str(data.get('implementation_status') or ('ongoing' if percent else sub.implementation_status))
    _need(state in ('not_started', 'ongoing') or state == sub.implementation_status, 'Progress can be set to Not Started or Ongoing.')
    notes = str(data.get('progress_notes', '') or '').strip()[:2000]
    sub.implementation_status, sub.progress_percent, sub.progress_notes, sub.progress_updated_at = state, percent, notes, timezone.now()
    sub.save()
    _set_program(sub, 'ongoing' if state == 'ongoing' else 'upcoming')
    log(sub, 'progress_updated', user, f'{percent}%' + (f' - {notes}' if notes else ''))
    tell_admins(sub, 'progress_updated', f'Progress updated: {sub.title[:60]}', f'{_who(sub)} reports {percent}% progress.')
    return sub


def _whole(data, key):
    raw = data.get(key, 0)
    try:
        value = int(raw or 0)
    except (TypeError, ValueError):
        raise ValidationError({'detail': 'Participant counts are whole numbers.'})
    _need(0 <= value <= 1_000_000, 'Participant counts cannot be negative.')
    return value


@transaction.atomic
def submit_accomplishment(sub, user, data):
    sub = _locked(sub)
    _working(sub, user)
    try:
        start = dt.date.fromisoformat(str(data.get('actual_start_date', '')))
        end = dt.date.fromisoformat(str(data.get('actual_end_date') or start.isoformat()))
    except ValueError:
        raise ValidationError({'detail': 'Give the actual implementation date.'})
    _need(start <= timezone.localdate(), 'The actual date cannot be in the future.')
    _need(end >= start, 'The actual end date is before the start date.')
    counts = {k: _whole(data, k) for k in ('male_participants', 'female_participants', 'lgbtq_participants', 'prefer_not_say_participants')}
    total = sum(counts.values())
    _need(total > 0, 'Enter the actual number of participants.')
    spent = str(data.get('actual_disbursement', '')).strip()
    _need(spent != '', 'Enter the actual expenditure (0 if nothing was spent).')
    try:
        spent = round(float(spent), 2)
    except ValueError:
        raise ValidationError({'detail': 'The expenditure is a number.'})
    _need(0 <= spent < 10 ** 12, 'The expenditure cannot be negative.')
    activities = str(data.get('actual_activities', '') or '').strip()[:5000] or IN_REPORT
    beneficiaries = _text(data, 'actual_beneficiaries', 'Actual beneficiaries')
    outcomes = str(data.get('outcomes_narrative', '') or '').strip()[:5000] or IN_REPORT
    _need(sub.attachments.filter(kind='completion_document').exists(), 'Attach your accomplishment report document.')
    sub.report_note = bleach.clean(str(data.get('report_note', '') or ''), tags=[], strip=True).strip()[:500]
    for key, value in counts.items():
        setattr(sub, key, value)
    sub.actual_start_date, sub.actual_end_date, sub.actual_participants, sub.actual_disbursement = start, end, total, spent
    sub.actual_activities, sub.actual_beneficiaries, sub.outcomes_narrative = activities, beneficiaries, outcomes
    sub.implementation_status, sub.progress_percent, sub.completion_submitted_at = 'completion_submitted', 100, timezone.now()
    sub.save()
    _set_program(sub, 'ongoing')   # not completed until LYDO verifies it
    log(sub, 'completion_submitted', user, 'Accomplishment report submitted.')
    tell_submitter(sub, 'completion_submitted', 'Accomplishment report submitted', f'Your report for {_name(sub)} was sent to LYDO.')
    tell_admins(sub, 'completion_submitted', f'New accomplishment report: {sub.title[:60]}', f'{_who(sub)} filed the accomplishment report.')
    return sub


@transaction.atomic
def acknowledge_report(sub, admin, notes=''):
    sub = _locked(sub)
    _need(sub.status == 'approved' and sub.implementation_status == 'completion_submitted', 'There is no new accomplishment report to acknowledge.')
    sub.implementation_status, sub.completion_notes = 'awaiting_verification', notes
    sub.save()
    log(sub, 'acknowledged', admin, notes)
    tell_submitter(sub, 'acknowledged', 'Accomplishment report received', f'LYDO received your report for {_name(sub)} and will verify it.')
    return sub


@transaction.atomic
def request_report_revision(sub, admin, notes):
    sub = _locked(sub)
    _need(sub.status == 'approved' and sub.implementation_status in AT_LYDO, 'There is no accomplishment report under review.')
    _need(notes.strip(), 'Say what has to be corrected or added.')
    sub.implementation_status, sub.completion_notes = 'revision_requested', notes.strip()
    sub.save()
    log(sub, 'completion_revision_requested', admin, notes.strip())
    tell_submitter(sub, 'completion_revision_requested', 'Accomplishment report: revision requested', f'{_name(sub)}: {notes.strip()[:200]}')
    return sub


@transaction.atomic
def verify(sub, admin, notes=''):
    sub = _locked(sub)
    _need(sub.status == 'approved' and sub.implementation_status in AT_LYDO, 'A PPA is completed only after its accomplishment report is submitted and checked.')
    sub.implementation_status, sub.completion_notes, sub.completed_at = 'completed', notes, timezone.now()
    sub.reviewed_by, sub.reviewed_at = admin, timezone.now()
    sub.save()
    _set_program(sub, 'completed', male_participants=sub.male_participants or 0, female_participants=sub.female_participants or 0)
    log(sub, 'completed', admin, notes)
    tell_submitter(sub, 'completed', 'PPA verified and completed', f'{_name(sub)} was verified and marked Completed.' + (f' LYDO: {notes[:160]}' if notes else ''))
    return sub


# ── deleting ─────────────────────────────────────────────────────────────────

def may_delete(user, sub):
    """LYDO may remove any record. The author may remove their own report until LYDO has verified it, and a proposal only while
    it was never part of the registry: a draft, or one that was rejected or cancelled before approval."""
    if is_admin(user):
        return True
    if not (user and user.is_authenticated) or sub.submitted_by_id != user.id:
        return False
    if sub.submission_type == 'proposal':
        return sub.status in ('draft', 'rejected', 'cancelled') and sub.registry_program_id is None
    return sub.status != 'completed'


@transaction.atomic
def delete(sub, user, ip=None):
    """Removes the record for good, with its files and (for LYDO) the program it created. What was removed, and by whom, stays in the audit log."""
    from apps.accounts.models import AuditLog

    sub = _locked(sub)
    if not may_delete(user, sub):
        raise PermissionDenied('This record can no longer be deleted. Ask LYDO if it has to be removed.')
    AuditLog.objects.create(user=user, action='ppa_record_deleted', model_name='ProgramSubmission', object_id=sub.pk, ip_address=ip, details={
        'title': sub.title[:200], 'type': sub.submission_type, 'status': sub.status, 'barangay': sub.barangay,
        'submitted_by': sub.submitted_by_id, 'program': sub.registry_program_id})
    if is_admin(user) and sub.submitted_by and sub.submitted_by_id != user.id:
        _send(sub.submitted_by, f'ppa:{sub.pk}:deleted', 'Record removed by LYDO', f'LYDO removed {_name(sub)} from your PPAs and reports.', '/submissions')
    # the pictures of a program stay out of this list: a published program may show the same one
    files = [f for f in (sub.file, sub.completion_report_file, *(f for a in sub.attachments.all() for f in (a.file, a.private_file))) if f]
    program = sub.registry_program
    sub.delete()
    if program is not None:
        program.delete()
    transaction.on_commit(lambda: [f.delete(save=False) for f in files])


def remind_approaching(user=None):
    """Tell the author once that an approved PPA starts within a week and has not been started. Returns how many are due."""
    today = timezone.localdate()
    qs = ProgramSubmission.objects.filter(submission_type='proposal', status='approved', implementation_status='not_started',
                                          start_date__gte=today, start_date__lte=today + dt.timedelta(days=REMIND_DAYS))
    if user is not None:
        qs = qs.filter(submitted_by=user)
    for sub in qs.select_related('submitted_by'):
        if sub.submitted_by:
            _send(sub.submitted_by, f'ppa:{sub.pk}:soon:{sub.start_date}', 'PPA implementation approaching',
                  f'{_name(sub)} is scheduled to start on {sub.start_date:%B} {sub.start_date.day}, {sub.start_date.year}.', f'/submissions/{sub.pk}')
    return len(qs)
