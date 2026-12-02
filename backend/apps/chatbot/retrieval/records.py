"""Events, scholarships, jobs, programs, news, announcements, organizations, courses and SK compliance, read live.

Each function filters the records the same way the page of that module does for this person, so the assistant can never show
more than the portal itself would.
"""
import re

from django.db.models import Count, Q
from django.utils import timezone

from apps.knowledge.service import queryset
from apps.knowledge.sources import SOURCES, barangay_label

from .render import day, join, link, moment, plain, say, source
from .understand import words_of

SHOW = 5
PAST = re.compile(r'natapos|tapos\s+na|nakara[a]?n|lumipas|\bpast\b|completed|finished|previous|\bdati\b|expired|closed|sarado|nag\s*expire')
NEW = re.compile(r'\bbago(ng)?\b|\blatest\b|\bnew(est)?\b|\brecent\b|kamakailan')
DETAIL = re.compile(r'requirement|kailangan|qualification|kwalipikasyon|eligib|document|dokumento|paano|how|apply|detalye|detail|deadline|kailan|saan|venue|where|when|register|sahod|salary')
GENERIC = set('event events lydo lydop youth kabataan program programs scholarship job jobs city lucena the and for of sa ng ang mga barangay sk training seminar '
              'organization organisasyon course news announcement 2024 2025 2026 2027 2028'.split())


def named(rows, text, title=lambda r: r.title):
    """The rows whose title the question names."""
    asked = set(words_of(text))
    best, score = [], 0
    for r in rows:
        own = {w for w in words_of(title(r)) if len(w) >= 3 and w not in GENERIC}
        hit = own & asked
        if not own or not hit:
            continue
        enough = len(hit) >= 2 and len(hit) / len(own) >= 0.4 or len(hit) == len(own) and max(map(len, hit)) >= 4
        if not enough:
            continue
        value = len(hit) / len(own) + len(hit)
        if value > score:
            best, score = [r], value
        elif value == score:
            best.append(r)
    return best


def _nothing(q, *parts):
    """A reply that says the records hold nothing; noted for monitoring."""
    q.found = False
    return join(*parts)


def _more(q, total, shown):
    if total <= shown:
        return ''
    return say(q, f'May {total - shown} pa; makikita lahat sa pahina.', f'{total - shown} more are on the page.')


def _in(period, value):
    return value is not None and period.start <= value <= period.end


def _local(value):
    return timezone.localtime(value).date()


# ── events ───────────────────────────────────────────────────────────────────

def _event_state(q, e, now):
    if e.end_datetime < now:
        return say(q, 'Tapos na', 'Completed')
    if e.start_datetime <= now:
        return say(q, 'Ginaganap ngayon', 'Ongoing')
    if e.capacity and e.taken >= e.capacity:
        return say(q, 'Upcoming, puno na', 'Upcoming, full')
    return say(q, 'Upcoming, bukas ang pagpaparehistro', 'Upcoming, open for registration') + (say(q, ' (kailangan ng approval ng LYDO)', ' (LYDO approval needed)') if e.requires_approval else '')


def events(q, text, user):
    now = timezone.now()
    base = queryset('events', user).annotate(taken=Count('registrations', filter=~Q(registrations__status='declined'), distinct=True))
    rows = list(base.order_by('start_datetime'))
    picked = named(rows, text)
    if not picked and q.how_to:
        return None
    title = say(q, 'Mga upcoming na event', 'Upcoming events')
    if picked:
        chosen, title = picked, say(q, 'Event', 'Event')
    elif q.period:
        chosen = [e for e in rows if _local(e.start_datetime) <= q.period.end and _local(e.end_datetime) >= q.period.start]
        if PAST.search(q.text) and q.period.kind(timezone.localdate()) == 'current':
            chosen = [e for e in chosen if e.end_datetime < now]
        title = say(q, f'Mga event: {q.period.label}', f'Events: {q.period.label}')
    elif PAST.search(q.text):
        chosen = [e for e in reversed(rows) if e.end_datetime < now]
        title = say(q, 'Mga natapos na event', 'Past events')
    else:
        chosen = [e for e in rows if e.end_datetime >= now]
        if NEW.search(q.text):
            chosen.sort(key=lambda e: e.created_at, reverse=True)
            title = say(q, 'Mga bagong event', 'Newest events')
        elif re.search(r'\bnext\b|susunod', q.text) and chosen:
            chosen, title = chosen[:1], say(q, 'Susunod na event', 'Next event')
    if not chosen:
        return _nothing(q, say(q, 'Walang nakalathalang event sa LYDOP na tumutugma sa tanong mo.', 'LYDOP has no published event that matches your question.'),
                    source(q, 'Events Module', page=('Events', '/events')))
    blocks = []
    for e in chosen[:SHOW]:
        where = plain(e.location) or (say(q, 'Online', 'Online') if e.meeting_link else say(q, 'hindi pa nakalagay', 'not given yet'))
        lines = [f'**{plain(e.title)}**', f'- {say(q, "Kailan", "When")}: {moment(e.start_datetime)} {say(q, "hanggang", "to")} {moment(e.end_datetime)}',
                 f'- {say(q, "Saan", "Venue")}: {where}', f'- Status: {_event_state(q, e, now)}']
        if picked and e.description:
            lines.append(f'- {say(q, "Tungkol", "About")}: {plain(e.description, 300)}')
        lines.append('- ' + link(say(q, 'Tingnan ang event', 'View the event'), f'/events?event={e.pk}'))
        blocks.append('\n'.join(lines))
    how = ''
    if picked and re.search(r'register|rehistro|sumali|join|paano', q.text):
        how = say(q, 'Para magparehistro: buksan ang event at pindutin ang "Register" (kailangan ng verified na account).',
                  'To register: open the event and press "Register" (a verified account is needed).')
    return join(f'**{title}**' if not picked else '', *blocks, how, _more(q, len(chosen), SHOW), source(q, 'Events Module', chosen[:SHOW], ('Events', '/events')))


# ── scholarships ─────────────────────────────────────────────────────────────

def scholarships(q, text, user):
    from apps.applications.documents import DOCUMENT_TYPES
    today = timezone.localdate()
    rows = list(queryset('scholarships', user).order_by('-is_featured', '-created_at'))
    picked = named(rows, text)
    if not picked and q.how_to:
        return None
    states = {s.pk: SOURCES['scholarships'].state(s, today) for s in rows}
    if picked:
        chosen, title = picked, ''
    elif q.period and q.period.kind(today) != 'current' or q.period and q.period.year:
        # by the dates of the scholarship itself; only where no opening date was recorded, by the day it was posted
        chosen = [s for s in rows if (s.opens_on or _local(s.created_at)) <= q.period.end and (states[s.pk][1] is None or states[s.pk][1] >= q.period.start)]
        title = say(q, f'Mga scholarship na nakatala para sa {q.period.label}', f'Scholarships on record for {q.period.label}')
        if any(not s.opens_on for s in chosen):
            title += say(q, ' (kung walang nakatalang petsa ng pagbubukas, petsa ng pag-post ang ginamit)', ' (posting date used where no opening date was recorded)')
    elif PAST.search(q.text):
        chosen = [s for s in rows if states[s.pk][0] in ('expired', 'closed')]
        title = say(q, 'Mga sarado o expired na scholarship', 'Closed or expired scholarships')
    else:
        chosen = [s for s in rows if states[s.pk][0] == 'open']
        if NEW.search(q.text):
            chosen.sort(key=lambda s: s.created_at, reverse=True)
        title = say(q, 'Mga scholarship na bukas ngayon', 'Scholarships open now')
    if not chosen:
        upcoming = [s for s in rows if states[s.pk][0] == 'upcoming']
        extra = say(q, 'Malapit nang magbukas: ', 'Opening soon: ') + ', '.join(f'{plain(s.title)} ({day(s.opens_on)})' for s in upcoming[:3]) if upcoming else ''
        return _nothing(q, say(q, 'Walang scholarship sa LYDOP na tumutugma sa tanong mo sa ngayon.', 'LYDOP has no scholarship matching your question right now.'),
                    extra, source(q, 'Scholarships', page=('Scholarships', '/scholarships')))
    labels = dict(DOCUMENT_TYPES)
    full = bool(picked) or DETAIL.search(q.text) and len(chosen) <= 3
    names = {'open': say(q, 'Bukas', 'Open for applications'), 'expired': 'Expired', 'closed': say(q, 'Hindi tumatanggap ngayon', 'Not accepting'), 'upcoming': 'Upcoming'}
    blocks = []
    for s in chosen[:SHOW]:
        state, closes = states[s.pk]
        deadline = day(closes) or plain(s.deadline) or say(q, 'hindi nakalagay', 'not given')
        lines = [f'**{plain(s.title)}** ({plain(s.provider)})', f'- Status: {names[state]}' + (say(q, ' · sample na tala, hindi pa beripikado', ' · sample record, not verified') if s.is_sample else ''),
                 f'- Deadline: {deadline}']
        if s.amount:
            lines.append(f'- {say(q, "Halaga", "Amount")}: {plain(s.amount)}')
        if full:
            if s.eligibility:
                lines.append('- Eligibility: ' + '; '.join(plain(x) for x in s.eligibility[:8]))
            needed = [plain(x) for x in (s.requirements or [])] or [labels.get(k, k) for k in (s.required_documents or [])]
            lines.append('- Requirements: ' + ('; '.join(needed[:10]) if needed else say(q, 'wala pang nakalista', 'none listed yet')))
            if s.instructions:
                lines.append(f'- {say(q, "Paano mag-apply", "How to apply")}: {plain(s.instructions, 300)}')
            if s.application_url:
                lines.append('- ' + link(say(q, 'Link ng application', 'Application link'), s.application_url))
        blocks.append('\n'.join(lines))
    hint = '' if full else say(q, 'Sabihin ang pangalan ng scholarship para sa requirements at paraan ng pag-apply.', 'Name a scholarship for its requirements and how to apply.')
    return join(f'**{title}**' if title else '', *blocks, hint, _more(q, len(chosen), SHOW), source(q, 'Scholarships', chosen[:SHOW], ('Scholarships', '/scholarships')))


# ── jobs ─────────────────────────────────────────────────────────────────────

def jobs(q, text, user):
    today = timezone.localdate()
    rows = list(queryset('jobs', user).order_by('-is_featured', '-created_at'))
    picked = named(rows, text)
    if not picked and q.how_to:
        return None
    live = lambda j: not j.application_deadline or j.application_deadline >= today
    if picked:
        chosen, title = picked, ''
    elif q.period and q.period.year:
        chosen = [j for j in rows if _local(j.created_at) <= q.period.end and (not j.application_deadline or j.application_deadline >= q.period.start)]
        title = say(q, f'Mga trabahong nakatala para sa {q.period.label}', f'Jobs on record for {q.period.label}')
    elif PAST.search(q.text):
        chosen = [j for j in rows if not live(j)]
        title = say(q, 'Mga lampas na sa deadline', 'Past the deadline')
    else:
        chosen = [j for j in rows if live(j)]
        if NEW.search(q.text):
            chosen.sort(key=lambda j: j.created_at, reverse=True)
        title = say(q, 'Mga bukas na trabaho at internship', 'Open jobs and internships')
    if not chosen:
        return _nothing(q, say(q, 'Walang job opportunity sa LYDOP na tumutugma sa tanong mo sa ngayon.', 'LYDOP has no matching job opportunity right now.'),
                    source(q, 'Jobs', page=('Jobs', '/jobs')))
    full = bool(picked) or DETAIL.search(q.text) and len(chosen) <= 3
    blocks = []
    for j in chosen[:SHOW]:
        lines = [f'**{plain(j.title)}** ({plain(j.company_or_org)})', f'- {say(q, "Lugar", "Location")}: {plain(j.location)} · {j.get_job_type_display()}',
                 f'- Status: {say(q, "Bukas", "Open") if live(j) else "Expired"}',
                 f'- Deadline: {day(j.application_deadline) or say(q, "hindi nakalagay", "not given")}']
        if full:
            lines.append(f'- Requirements: {plain(j.requirements, 400) or say(q, "wala pang nakalista", "none listed yet")}')
            if j.salary_range:
                lines.append(f'- {say(q, "Sahod", "Salary")}: {plain(j.salary_range)}')
            if j.application_link:
                lines.append('- ' + link(say(q, 'Link ng application', 'Application link'), j.application_link))
        blocks.append('\n'.join(lines))
    hint = '' if full else say(q, 'Sabihin ang pangalan ng trabaho para sa requirements.', 'Name a job for its requirements.')
    return join(f'**{title}**' if title else '', *blocks, hint, _more(q, len(chosen), SHOW), source(q, 'Jobs', chosen[:SHOW], ('Jobs', '/jobs')))


# ── programs ─────────────────────────────────────────────────────────────────

def programs(q, text, user):
    rows = list(queryset('programs', user).select_related('organization').order_by('-created_at'))
    picked = named(rows, text)
    if not picked and q.how_to:
        return None
    wanted = None
    for status, pattern in (('ongoing', r'ongoing|kasalukuyang|ginaganap'), ('completed', r'completed|natapos|tapos\s+na'), ('upcoming', r'upcoming|paparating|darating'), ('cancelled', r'cancel|kanselado')):
        if re.search(pattern, q.text):
            wanted = status
    chosen = picked or rows
    if not picked:
        if q.barangays:
            chosen = [p for p in chosen if p.barangay.lower() in {b.lower() for b in q.barangays}]
        if q.period:
            chosen = [p for p in chosen if (p.start_date or _local(p.created_at)) <= q.period.end and (p.end_date or p.start_date or _local(p.created_at)) >= q.period.start]
        if wanted:
            chosen = [p for p in chosen if p.status == wanted]
        elif not q.period:
            chosen = [p for p in chosen if p.status in ('ongoing', 'upcoming')]
    if not chosen:
        return _nothing(q, say(q, 'Walang nakalathalang program sa LYDOP na tumutugma sa tanong mo.', 'LYDOP has no published program that matches your question.'),
                    source(q, 'Programs', page=('Programs', '/programs')))
    blocks = []
    for p in chosen[:SHOW]:
        lines = [f'**{plain(p.title)}**', f'- Status: {p.get_status_display()} · {p.get_category_display()}']
        if p.start_date:
            lines.append(f'- {say(q, "Petsa", "Dates")}: {day(p.start_date)}' + (f' – {day(p.end_date)}' if p.end_date else ''))
        if p.location or p.barangay:
            lines.append(f'- {say(q, "Lugar", "Place")}: {plain(", ".join(x for x in (p.location, p.barangay) if x))}')
        if picked:
            if p.description:
                lines.append(f'- {say(q, "Tungkol", "About")}: {plain(p.description, 300)}')
            if p.target_beneficiaries:
                lines.append(f'- {say(q, "Para kanino", "For")}: {plain(p.target_beneficiaries, 200)}')
        blocks.append('\n'.join(lines))
    title = '' if picked else f'**{say(q, "Mga program", "Programs")}{f": {q.period.label}" if q.period else ""}**'
    return join(title, *blocks, _more(q, len(chosen), SHOW), source(q, 'Programs', chosen[:SHOW], ('Programs', '/programs')))


# ── news and announcements ───────────────────────────────────────────────────

def announcements(q, text, user):
    if q.how_to:
        return None
    items = []
    for p in queryset('news', user):
        items.append((p.date_of_event or _local(p.created_at), 'News', p.title, p.content, f'/news/{p.pk}', p))
    signed_in = bool(user and user.is_authenticated)
    for a in queryset('announcements', user):   # none for a visitor
        items.append((_local(a.published_at or a.created_at), 'Announcement', a.title, a.content, None, a))
    if re.search(r'\bsk\b', q.text):
        items = [i for i in items if re.search(r'\bsk\b|sangguniang', f'{i[2]} {i[3]}', re.I)]
    if q.period:
        items = [i for i in items if _in(q.period, i[0])]
    picked = named(items, text, title=lambda i: i[2])
    chosen = picked or sorted(items, key=lambda i: i[0], reverse=True)
    note = '' if signed_in else say(q, 'Mag-sign in para makita rin ang mga announcement para sa mga miyembro.', 'Sign in to also see announcements for members.')
    if not chosen:
        return _nothing(q, say(q, 'Walang nakalathalang balita o announcement sa LYDOP na tumutugma sa tanong mo.', 'LYDOP has no published news or announcement that matches.'),
                    note, source(q, 'News and Announcements', page=('News', '/news')))
    blocks = []
    for when, kind, title, body, url, _r in chosen[:SHOW]:
        lines = [f'**{plain(title)}**', f'- {kind} · {day(when)}', f'- {plain(body, 400 if picked else 160)}']
        if url:
            lines.append('- ' + link(say(q, 'Basahin', 'Read'), url))
        blocks.append('\n'.join(lines))
    head = '' if picked else f'**{say(q, "Pinakabagong balita at announcement", "Latest news and announcements")}{f": {q.period.label}" if q.period else ""}**'
    return join(head, *blocks, note, _more(q, len(chosen), SHOW), source(q, 'News and Announcements', [i[5] for i in chosen[:SHOW]], ('News', '/news')))


# ── youth organizations ──────────────────────────────────────────────────────

def organizations(q, text, user):
    from apps.youth_orgs import officers as off

    if re.search(r'verified.{0,30}leaders?|leaders?.{0,20}verified|beripikadong\s+lider', q.text):
        if SOURCES['org_leaders'].allowed(user):
            leaders = list(SOURCES['org_leaders'].records(user))
            if not leaders:
                return _nothing(q, say(q, 'Wala pang verified na youth organization leader.', 'There is no verified youth organization leader yet.'),
                                source(q, 'Verified Youth Organization Leaders'))
            body = '\n'.join(f'- {plain(r.title)}' + (f': {plain(r.description)}' if r.description else '') for r in leaders[:15])
            return join(f'**{len(leaders)} {say(q, "verified na youth organization leader", "verified youth organization leaders")}**', body,
                        _more(q, len(leaders), 15), source(q, 'Verified Youth Organization Leaders', page=('Users', '/admin/users')))
        return join(say(q, 'Ang listahan ng verified na leader accounts ay para lang sa LYDO. Ang pampublikong opisyal ng bawat aprobadong organization ay nasa pahina nito.',
                        'The list of verified leader accounts is for LYDO only. The public officers of each approved organization are on its page.'),
                    link(say(q, 'Buksan ang Youth Organizations', 'Open Youth Organizations'), '/organizations'))
    rows = list(queryset('organizations', user).order_by('name'))
    picked = named(rows, text, title=lambda o: f'{o.name}') or [o for o in rows if o.acronym and o.acronym.lower() in words_of(text)]
    if not picked and q.how_to:
        return None
    chosen = picked or rows
    if q.barangays and not picked:
        chosen = [o for o in chosen if any(b.lower() == (o.barangay or '').lower() for b in q.barangays)]
    where = f' {say(q, "sa", "in")} {barangay_label(q.barangays[0])}' if q.barangays and not picked else ''
    if not chosen:
        return _nothing(q, say(q, f'Walang aprobadong youth organization{where} na nakalista sa LYDOP.', f'LYDOP lists no approved youth organization{where}.'),
                    source(q, 'Youth Organizations', page=('Youth Organizations', '/organizations')))
    blocks = []
    for o in chosen[:SHOW if picked else 12]:
        if not picked:
            blocks.append(f'- {plain(o.name)}' + (f' ({plain(o.barangay)})' if o.barangay else '') + ' · ' + link(say(q, 'tingnan', 'view'), f'/organizations?org={o.pk}'))
            continue
        lines = [f'**{plain(o.name)}**', f'- Barangay: {plain(o.barangay) or say(q, "hindi nakalagay", "not given")}',
                 f'- Status: {say(q, "Aprobado ng LYDO", "Approved by LYDO")}']
        if o.description:
            lines.append(f'- {say(q, "Tungkol", "About")}: {plain(o.description, 300)}')
        public = [x for x in o.officers.all() if x.position in off.PUBLIC_POSITIONS]
        for x in public:
            lines.append(f'- {plain(x.custom_title or x.get_position_display())}: {plain(x.name)}')
        if not public:
            lines.append('- ' + say(q, 'Wala pang nakalistang opisyal.', 'No officers listed yet.'))
        lines.append(f'- {say(q, "Tumatanggap ng miyembro", "Accepting members")}: {say(q, "oo" if o.accepting_members else "hindi", "yes" if o.accepting_members else "no")}')
        if o.facebook_url:
            lines.append('- ' + link('Facebook', o.facebook_url))
        lines.append('- ' + link(say(q, 'Pahina ng organization', 'Organization page'), f'/organizations?org={o.pk}'))
        blocks.append('\n'.join(lines))
    head = '' if picked else f'**{len(chosen)} {say(q, "aprobadong youth organization", "approved youth organizations")}{where}**'
    return join(head, ('\n' if not picked else '\n\n').join(blocks), _more(q, len(chosen), len(blocks)),
                source(q, 'Youth Organizations', chosen[:len(blocks)], ('Youth Organizations', '/organizations')))


# ── LYDO Learn ───────────────────────────────────────────────────────────────

def courses(q, text, user):
    if not (user and user.is_authenticated):
        if q.how_to:
            return None
        return join(say(q, 'Kailangang mag-sign in para makita ang mga course sa LYDO Learn.', 'Sign in to see the LYDO Learn courses.'), link('Sign in', '/login'))
    rows = list(queryset('courses', user).order_by('-is_featured', 'title'))
    picked = named(rows, text)
    if not picked and q.how_to:
        return None
    if not rows:
        return _nothing(q, say(q, 'Wala pang course na available sa account mo.', 'No course is available to your account yet.'), source(q, 'Learn', page=('Learn', '/learn')))
    if picked:
        blocks = []
        for c in picked[:3]:
            modules = list(c.modules.all())
            lessons = [plain(lesson.title) for m in modules for lesson in m.lessons.all()]
            lines = [f'**{plain(c.title)}**', f'- {plain(c.description, 300)}', f'- {len(modules)} module, {len(lessons)} lesson · {c.duration_hours} {say(q, "oras", "hours")}']
            if lessons:
                lines.append('- Lessons: ' + '; '.join(lessons[:10]))
            lines.append('- ' + link(say(q, 'Buksan ang course', 'Open the course'), f'/lms/{c.pk}'))
            blocks.append('\n'.join(lines))
        return join(*blocks, source(q, 'Learn', picked[:3], ('Learn', '/learn')))
    listed = '\n'.join(f'- {plain(c.title)} · ' + link(say(q, 'buksan', 'open'), f'/lms/{c.pk}') for c in rows[:12])
    return join(f'**{len(rows)} {say(q, "course na available sa account mo", "courses available to your account")}**', listed, _more(q, len(rows), 12), source(q, 'Learn', rows[:12], ('Learn', '/learn')))


# ── SK compliance ────────────────────────────────────────────────────────────

def compliance(q, text, user):
    from apps.compliance import sk_compliance as sk
    from apps.compliance.models import SKComplianceRecord
    from apps.sk_requirements.models import SKBarangay

    if q.how_to or re.search(r'ano\s+(ang\s+)?(ibig|kahulugan)|what\s+is|meaning', q.text):
        return None
    today = timezone.localdate()
    year = q.period.year if q.period and q.period.year else today.year
    category = next((c for c in sk.CATEGORIES if re.search(rf'\b{c["short"].lower()}\b', q.text)), None)
    signed_in = bool(user and user.is_authenticated)
    admin = signed_in and sk.is_admin(user)
    own = sk.own_barangay(user) if signed_in and not admin else None
    named_ones = list(SKBarangay.objects.filter(barangay_name__in=q.barangays[:1], is_active=True))
    target = named_ones[0] if named_ones else (own if own and (q.own or not q.barangays) else None)

    # the full state of a council is for LYDO and for that council (verified or not, they see their own checklist on the page)
    if target and (admin or own and own.pk == target.pk):
        sk.ensure_indexed()
        lines = []
        for c in sk.CATEGORIES:
            if category and c['key'] != category['key']:
                continue
            slots = sk.slot_details(target, c['key'], year, today)
            if len(slots) == 1:
                lines.append(f'- {c["short"]}: {slots[0]["status_label"]}')
            else:
                counts = {}
                for s in slots:
                    counts.setdefault(s['status_label'], []).append(s['label'])
                lines.append(f'- {c["short"]}: ' + '; '.join(f'{k} ({len(v)})' + (f': {", ".join(v[:4])}' if k in ('Overdue', 'Returned for Correction') else '') for k, v in counts.items()))
        return join(f'**SK Compliance {year}: {barangay_label(target.barangay_name)}**', '\n'.join(lines), source(q, 'SK Compliance Monitoring', page=('SK Compliance', '/admin/sk-compliance' if admin else '/sk-compliance')))

    if admin and not q.barangays:
        sk.ensure_indexed()
        counts = SKComplianceRecord.objects.filter(year=year).values('status').annotate(n=Count('id'))
        lines = '\n'.join(f'- {sk.STATUS_LABELS.get(r["status"], r["status"])}: {r["n"]}' for r in counts) or say(q, 'Walang submission na nakatala.', 'No submissions on record.')
        return join(f'**SK compliance submissions {year}**', lines, source(q, 'SK Compliance Monitoring', page=('SK Compliance', '/admin/sk-compliance')))

    qs = queryset('compliance', None).order_by('-published_at')   # a visitor's view: published documents only
    if q.barangays:
        qs = qs.filter(barangay__barangay_name__in=q.barangays)
    if q.period and q.period.year:
        qs = qs.filter(year=year)
    if category:
        qs = qs.filter(category=category['key'])
    rows = list(qs[:8])
    note = say(q, 'Mga published na dokumento lang ang pampubliko. Ang status ng ibang submission ay makikita ng SK ng barangay na iyon at ng LYDO.',
               'Only published documents are public. The state of other submissions is seen by that barangay SK and LYDO.')
    if not rows:
        return _nothing(q, say(q, 'Wala pang published na SK compliance document na tumutugma sa tanong mo.', 'No published SK compliance document matches your question yet.'),
                    note, source(q, 'Full Disclosure Policy Board', page=('Full Disclosure Policy Board', '/fpdpb')))
    short = {c['key']: c['short'] for c in sk.CATEGORIES}
    body = '\n'.join(f'- {barangay_label(r.barangay.barangay_name)}: {short.get(r.category, r.category)} {r.year}'
                     + (f' Q{r.quarter}' if r.quarter else '') + (f' {sk.MONTH_NAMES[r.month - 1]}' if r.month else '')
                     + f' (published {day(r.published_at)})' for r in rows)
    return join(f'**{say(q, "Mga published na SK compliance document", "Published SK compliance documents")}**', body, note,
                source(q, 'Full Disclosure Policy Board', rows, ('Full Disclosure Policy Board', '/fpdpb')))
