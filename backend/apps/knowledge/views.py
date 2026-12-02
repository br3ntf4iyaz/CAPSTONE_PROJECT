"""/api/knowledge/ : read-only access to the records of the portal, with the same permissions as the pages."""
import datetime as dt
import time

from django.db.models import Avg, Count, Max
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle
from rest_framework.views import APIView

from apps.accounts.permissions import IsAdminRole

from . import service
from .models import RetrievalLog
from .reconcile import reconcile
from .sources import SOURCES, is_admin

POSITIONS = ('chairperson', 'kagawad', 'secretary', 'treasurer')


class KnowledgeThrottle(SimpleRateThrottle):
    scope = 'knowledge'
    rate = '60/min'

    def get_cache_key(self, request, view):
        ident = request.user.pk if request.user and request.user.is_authenticated else self.get_ident(request)
        return self.cache_format % {'scope': self.scope, 'ident': ident}


class _Public(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [KnowledgeThrottle]


def _bad(message):
    return Response({'detail': message}, status=status.HTTP_400_BAD_REQUEST)


def _refused(request):
    if request.user.is_authenticated:
        return Response({'detail': 'You do not have access to these records.'}, status=status.HTTP_403_FORBIDDEN)
    return Response({'detail': 'Sign in to see these records.'}, status=status.HTTP_401_UNAUTHORIZED)


def _filters(params):
    """The filters of a search, or an error message."""
    out = {}
    for name in ('barangay', 'category', 'status'):
        value = params.get(name, '').strip()
        if value:
            out[name] = value[:80]
    position = params.get('position', '').strip().lower()
    if position:
        if position not in POSITIONS:
            return None, f'position must be one of: {", ".join(POSITIONS)}.'
        out['position'] = position
    if params.get('history') in ('1', 'true'):
        out['history'] = True
    try:
        year = params.get('year', '').strip()
        first, last = params.get('date_from', '').strip(), params.get('date_to', '').strip()
        if year:
            if not (year.isdigit() and 1900 <= int(year) <= 2100):
                return None, 'year must be a four digit year.'
            out['first'], out['last'] = dt.date(int(year), 1, 1), dt.date(int(year), 12, 31)
        elif first or last:
            out['first'] = dt.date.fromisoformat(first) if first else dt.date(1900, 1, 1)
            out['last'] = dt.date.fromisoformat(last) if last else dt.date(2100, 12, 31)
            if out['first'] > out['last']:
                return None, 'date_from is after date_to.'
    except ValueError:
        return None, 'Dates are written YYYY-MM-DD.'
    return out, None


class SourcesView(_Public):
    def get(self, request):
        return Response([{'key': s.key, 'label': s.label, 'access': s.access, 'page': s.page} for s in service.allowed_sources(request.user)])


class SearchView(_Public):
    """GET search/?q=&source=a,b&barangay=&category=&position=&status=&year=&date_from=&date_to=&history=1&limit="""

    def get(self, request):
        p = request.query_params
        filters, error = _filters(p)
        if error:
            return _bad(error)
        text = p.get('q', '').strip()
        keys = [k for k in p.get('source', '').split(',') if k]
        if not (text or keys):
            return _bad('Give q (words to look for) or source.')
        if len(text) > 100:
            return _bad('q is limited to 100 characters.')
        limit = p.get('limit', '20')
        if not (limit.isdigit() and 1 <= int(limit) <= 50):
            return _bad('limit is a number from 1 to 50.')
        try:
            found = service.search(request.user, text, keys or None, filters, int(limit))
        except service.UnknownSource as exc:
            return _bad(f'Unknown source "{exc}".')
        except service.NotAllowed:
            return _refused(request)
        return Response({'total': found['total'], 'searched': found['searched'], 'failed': found['failed'], 'results': [r.as_dict() for r in found['results']]})


class RecordView(_Public):
    def get(self, request, key, record_id):
        try:
            record = service.get(request.user, key, record_id)
        except service.UnknownSource:
            record = None
        except service.NotAllowed:
            return _refused(request)
        if record is None:   # missing and not permitted look the same, so nothing can be probed
            return Response({'detail': 'No such record is available.'}, status=status.HTTP_404_NOT_FOUND)
        return Response(record.as_dict())


class RecordHistoryView(APIView):
    """The earlier copies of a record, including deleted ones. LYDO only: they may hold what is no longer published."""
    permission_classes = [IsAuthenticated, IsAdminRole]

    def get(self, request, key, record_id):
        from apps.chatbot.models import RecordVersion
        from apps.chatbot.versions import TRACKED

        s = SOURCES.get(key)
        if s is None or s.model not in TRACKED:
            return Response({'detail': 'No version history is kept for this source.'}, status=status.HTTP_404_NOT_FOUND)
        if not record_id.isdigit():
            return Response({'detail': 'No such record is available.'}, status=status.HTTP_404_NOT_FOUND)
        rows = RecordVersion.objects.filter(model_label=s.model, object_id=int(record_id)).order_by('id')[:200]
        return Response([{'action': v.action, 'recorded_at': v.recorded_at, 'title': v.title, 'data': v.data} for v in rows])


class StatusView(APIView):
    """GET: is every module readable, what has been asked, and is the history in step. POST: record what is behind."""
    permission_classes = [IsAuthenticated, IsAdminRole]

    def get(self, request):
        assert is_admin(request.user)
        since = timezone.now() - dt.timedelta(days=7)
        logs = RetrievalLog.objects.filter(created_at__gte=since)
        used = {}
        for row in logs.values('source', 'outcome').annotate(n=Count('id')):
            used.setdefault(row['source'], {})[row['outcome']] = row['n']
        modules = []
        for s in SOURCES.values():
            started = time.monotonic()
            entry = {'key': s.key, 'label': s.label, 'access': s.access, 'ok': True, 'records': 0, 'last_change': None, 'error': ''}
            try:
                records = list(s.records(request.user))
                entry['records'] = len(records)
                stamps = [r.updated_at or r.created_at for r in records if r.updated_at or r.created_at]
                entry['last_change'] = max((x.isoformat() for x in stamps), default=None)
            except Exception as exc:  # noqa: BLE001
                entry.update(ok=False, error=type(exc).__name__)
            entry['duration_ms'] = int((time.monotonic() - started) * 1000)
            entry['last_7_days'] = used.get(s.key, {})
            modules.append(entry)
        totals = {r['outcome']: r['n'] for r in logs.values('outcome').annotate(n=Count('id'))}
        slow = logs.aggregate(average_ms=Avg('duration_ms'), slowest_ms=Max('duration_ms'))
        failures = [{'source': x.source, 'error': x.error, 'at': x.created_at} for x in logs.filter(outcome='error')[:20]]
        missing = list(logs.filter(outcome='not_found').values('source').annotate(n=Count('id')).order_by('-n')[:10])
        return Response({'modules': modules, 'last_7_days': {**totals, **slow}, 'failures': failures, 'not_found_by_source': missing,
                         'cache': 'none: every request reads the database', 'sync': reconcile(fix=False)})

    def post(self, request):
        from apps.accounts.models import AuditLog

        result = reconcile(fix=True)
        AuditLog.objects.create(user=request.user, action='knowledge_reconciled', model_name='Knowledge', details={'sk_seats': result['sk_seats_behind'], 'versions': result['versions_behind']})
        return Response(result)
