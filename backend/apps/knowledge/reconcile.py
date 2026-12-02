"""A backup check on the history.

Reading is always live. What can fall behind is the history, if something writes to the database around the models (a bulk
.update(), SQL run by hand, a restored table). This finds those differences and, when asked, records them.
"""
import datetime as dt

from django.apps import apps
from django.utils import timezone

from apps.chatbot.models import RecordVersion
from apps.chatbot.versions import TRACKED, snapshot
from apps.sk_requirements.history import is_real_name, record_seat
from apps.sk_requirements.models import SKBarangay, SKMember, SKOfficialTerm

KEEP_LOG_DAYS = 90


def _norm(name):
    return ' '.join((name or '').lower().split())


def _versions(fix):
    out = {}
    for label in TRACKED:
        model = apps.get_model(label)
        latest = {}
        for v in RecordVersion.objects.filter(model_label=label).order_by('id').iterator():
            latest[v.object_id] = v
        live = {o.pk: o for o in model.objects.filter(pk__in=latest.keys())}
        changed = [o for pk, o in live.items() if latest[pk].action == 'deleted' or snapshot(o) != latest[pk].data]
        gone = [v for pk, v in latest.items() if pk not in live and v.action != 'deleted']
        if fix:
            for o in changed:
                RecordVersion.objects.create(model_label=label, object_id=o.pk, action='updated', title=str(snapshot(o).get('title') or '')[:255], data=snapshot(o))
            for v in gone:
                RecordVersion.objects.create(model_label=label, object_id=v.object_id, action='deleted', title=v.title, data=v.data)
        if changed or gone:
            out[label] = len(changed) + len(gone)
    return out


def _officials(fix):
    open_terms = {}
    for t in SKOfficialTerm.objects.filter(closed=False).exclude(origin='manual'):
        key = ('member', t.seat_member_id) if t.seat_member_id else ('chair', t.barangay_id)
        open_terms[key] = t
    behind = 0
    seats = [(('chair', b.pk), b, 'chairperson', b.sk_chairperson, None) for b in SKBarangay.objects.all()]
    seats += [(('member', m.pk), m.barangay, m.position, m.name, m.pk) for m in SKMember.objects.select_related('barangay')]
    for key, barangay, position, name, member_id in seats:
        t = open_terms.pop(key, None)
        if t is None:
            differs = is_real_name(name)
        else:
            differs = _norm(t.name) != _norm(name) or t.position != position or t.barangay_id != barangay.pk
        if differs:
            behind += 1
            if fix:
                record_seat(barangay, position, name, member_id=member_id)
    for key, t in open_terms.items():   # the seat itself is gone
        behind += 1
        if fix:
            t.close()
    return behind


def reconcile(fix=False):
    from .models import RetrievalLog

    result = {'versions_behind': _versions(fix), 'sk_seats_behind': _officials(fix), 'fixed': fix, 'checked_at': timezone.now().isoformat()}
    if fix:
        RetrievalLog.objects.filter(created_at__lt=timezone.now() - dt.timedelta(days=KEEP_LOG_DAYS)).delete()
    return result
