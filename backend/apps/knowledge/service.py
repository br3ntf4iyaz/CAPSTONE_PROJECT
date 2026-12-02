"""The one way into the records of the portal.

Every call reads the database at that moment: there is no copy of the records and no cache, so there is nothing to synchronise or
invalidate for what is asked. Permissions are applied inside each source, before anything is returned.
"""
import logging
import re
import time

from .sources import SOURCES

logger = logging.getLogger(__name__)


class UnknownSource(Exception):
    pass


class NotAllowed(Exception):
    pass


def source(key, user):
    found = SOURCES.get(key)
    if found is None:
        raise UnknownSource(key)
    if not found.allowed(user):
        raise NotAllowed(key)
    return found


def queryset(key, user):
    """The rows of one module that this person may see (empty if none). For callers that need the model objects."""
    return SOURCES[key].queryset(user)


def allowed_sources(user):
    return [s for s in SOURCES.values() if s.allowed(user)]


def log(channel, user, source_key, outcome, count=0, started=None, error=''):
    """One line of monitoring. It never holds the words of a question or anything about a record."""
    from .models import RetrievalLog

    try:
        role = getattr(user, 'role', '') if user and user.is_authenticated else 'visitor'
        elapsed = int((time.monotonic() - started) * 1000) if started else 0
        RetrievalLog.objects.create(channel=channel, source=source_key[:30], outcome=outcome, results=count, duration_ms=elapsed, role=role, error=error[:80])
    except Exception:  # noqa: BLE001 - monitoring must never break an answer
        logger.exception('retrieval log failed')


def tokens_of(text):
    return [t for t in re.findall(r'[\wñ\-]+', (text or '').lower()) if len(t) >= 2][:8]


def _keep(record, f):
    if f.get('barangay'):
        wanted = f['barangay'].lower().removeprefix('barangay ').strip()
        if record.barangay.lower().removeprefix('barangay ').strip() != wanted:
            return False
    if f.get('category') and f['category'].lower() not in record.category.lower():
        return False
    if f.get('position') and record.category != f['position']:
        return False
    if f.get('status') and record.status != f['status']:
        return False
    if f.get('first') and not record.overlaps(f['first'], f['last']):
        return False
    return True


def search(user, text='', sources=None, filters=None, limit=20, channel='api'):
    """filters: barangay, category, position, status, history (bool), first and last (dates)."""
    filters = filters or {}
    chosen = [source(k, user) for k in sources] if sources else allowed_sources(user)
    tokens = tokens_of(text)
    results, total, searched, failed = [], 0, [], []
    for s in chosen:
        started = time.monotonic()
        try:
            found = [r for r in s.records(user, tokens, filters) if _keep(r, filters)]
        except Exception as exc:  # noqa: BLE001 - one broken module must not hide the others
            logger.exception('retrieval failed: %s', s.key)
            failed.append(s.key)
            log(channel, user, s.key, 'error', started=started, error=type(exc).__name__)
            continue
        searched.append(s.key)
        total += len(found)
        results.extend(found[: max(0, limit - len(results))])
        if sources:
            log(channel, user, s.key, 'found' if found else 'not_found', len(found), started)
    if not sources:
        log(channel, user, 'all', 'found' if total else 'not_found', total)
    return {'results': results, 'total': total, 'searched': searched, 'failed': failed}


def get(user, key, record_id, channel='api'):
    s = source(key, user)
    started = time.monotonic()
    record = s.get(user, record_id)
    log(channel, user, key, 'found' if record else 'not_found', int(bool(record)), started)
    return record
