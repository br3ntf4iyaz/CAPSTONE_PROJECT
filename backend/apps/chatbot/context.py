"""Builds a short, live snapshot of LYDOP data for the chatbot's system prompt.

Only public, published information is included (no personal data), so the
assistant can answer "what events/scholarships/jobs are available?" with real
records instead of guessing.
"""
import logging
import re

from django.utils import timezone

from .knowledge import asks_about_laws, law_notes, library_lines, topic_sections

logger = logging.getLogger(__name__)

MAX_ITEMS = 5


def _clip(text, n=160):
    text = (text or '').strip().replace('\n', ' ')
    return text if len(text) <= n else text[: n - 1] + '…'


def _events():
    from apps.events.models import Event

    qs = Event.objects.filter(
        is_published=True, is_active=True, end_datetime__gte=timezone.now()
    ).order_by('start_datetime')[:MAX_ITEMS]
    lines = []
    for e in qs:
        when = timezone.localtime(e.start_datetime).strftime('%b %d, %Y %I:%M %p')
        where = e.location or ('Online' if e.meeting_link else 'TBA')
        lines.append(f'- {e.title} ({e.get_event_type_display()}), {when}, {where}')
    return lines


def _scholarships():
    from apps.resources.models import Scholarship

    today = timezone.localdate().isoformat()
    lines = []
    for s in Scholarship.objects.filter(is_published=True).order_by('-is_featured', '-id'):
        d = (s.deadline or '').strip()
        # Deadlines are free text; skip ISO dates (YYYY-MM-DD) that already passed.
        if len(d) == 10 and d[4] == '-' and d[7] == '-' and d < today:
            continue
        lines.append(f'- {s.title} by {s.provider}: {s.amount}; deadline: {d or "TBD"}')
        if len(lines) >= MAX_ITEMS:
            break
    return lines


def _jobs():
    from apps.jobs.models import JobOpportunity

    today = timezone.localdate()
    qs = JobOpportunity.objects.filter(is_active=True).order_by(
        '-is_featured', '-created_at'
    )
    lines = []
    for j in qs:
        if j.application_deadline and j.application_deadline < today:
            continue
        lines.append(
            f'- {j.title} at {j.company_or_org} ({j.get_job_type_display()}, {j.location})'
        )
        if len(lines) >= MAX_ITEMS:
            break
    return lines


def _faqs():
    from apps.support.models import FAQ

    return [
        f'- Q: {_clip(f.question, 120)} A: {_clip(f.answer, 220)}'
        for f in FAQ.objects.filter(is_published=True)[:MAX_ITEMS]
    ]


# Words that mean the person is asking about schools (English and Filipino)
SCHOOL_WORDS = re.compile(
    r'school|skul|paaralan|eskwela|eskuwela|iskul|college|kolehiyo|kolehio|university|unibersidad|campus|senior\s*high|\bshs\b|tesda|'
    r'tech[\s-]*voc|\btvl\b|\btvet\b|strand|\bstem\b|\babm\b|humss|course|kurso|mag-?aral|enrol', re.I)


def _asks_about_schools(question):
    if not question:
        return False
    if SCHOOL_WORDS.search(question):
        return True
    # a school asked for by its short name (the acronyms the School Finder knows)
    from apps.schools.models import School
    words = set(re.findall(r'[a-z0-9]+', question.lower()))
    for value in School.objects.filter(is_active=True).exclude(acronym='').values_list('acronym', flat=True):
        if any(a.strip().lower() in words for a in value.split(',') if len(a.strip()) >= 3):
            return True
    return False


def _school_facts(question=''):
    """What the public School Finder shows: how many schools there are and their names. Courses are not listed (they need an account)."""
    from apps.schools.models import School

    active = list(School.objects.filter(is_active=True).order_by('name')
                  .values('name', 'acronym', 'school_type', 'municipality', 'barangay', 'offers_college', 'offers_senior_high', 'offers_tvet', 'tesda_provider'))
    if not active:
        return []
    here = [s for s in active if 'lucena' in (s['municipality'] or '').lower()]
    kinds = {'public': 'public', 'private': 'private', 'state_university': 'state university', 'technical_vocational': 'technical-vocational'}

    def label(s):
        short = (s['acronym'] or '').split(',')[0].strip()
        if short and short.lower() in s['name'].lower():
            short = ''   # the name already says it
        return f"{s['name']}{f' ({short})' if short else ''} - {kinds.get(s['school_type'], s['school_type'])}"

    college = [s for s in here if s['offers_college']]
    shs = [s for s in here if s['offers_senior_high']]
    tesda = [s for s in here if s['tesda_provider'] or s['offers_tvet']]
    lines = [
        f'These are the schools listed in the School Finder of the portal. In Lucena City: {len(here)} schools in all; '
        f'{len(college)} offer college; {len(shs)} offer Senior High School; {len(tesda)} give TESDA / technical-vocational training. '
        f'The School Finder also lists {len(active) - len(here)} schools outside Lucena City. Some schools offer more than one level.',
    ]
    for title, rows in (('College', college), ('Senior High School', shs), ('TESDA / tech-voc', tesda)):
        counts = ', '.join(f'{sum(1 for s in rows if s["school_type"] == key)} {name}' for key, name in kinds.items())
        lines.append(f'{title} by type of school: {counts}.')
    # only the list that was asked about goes in (the model has a small budget); with no level named, the colleges
    asked = {
        'college': bool(re.search(r'college|kolehiyo|kolehio|university|unibersidad', question, re.I)),
        'shs': bool(re.search(r'senior\s*high|\bshs\b|strand|\bstem\b|\babm\b|humss|\btvl\b|high\s*school', question, re.I)),
        'tesda': bool(re.search(r'tesda|tech[\s-]*voc|\btvet\b|vocational', question, re.I)),
    }
    if not any(asked.values()):
        asked['college'] = True
    for key, title, rows in (('college', 'College in Lucena City', college), ('shs', 'Senior High School in Lucena City', shs), ('tesda', 'TESDA / tech-voc in Lucena City', tesda)):
        if rows and asked[key]:
            lines.append(f'{title} ({len(rows)}): ' + '; '.join(label(s) for s in rows[:45]))
    lines.append('To see details, search or compare, open "School Finder" under Opportunities (no sign-in needed); seeing the courses of a school needs an account.')
    return lines


# The lists of what is open right now, and the words that ask for each
LIVE_SECTIONS = (
    ('Upcoming events', _events, re.compile(r'event|activit|aktibidad|seminar|calendar|kalendaryo|upcoming|ganap', re.I)),
    ('Scholarships', _scholarships, re.compile(r'scholar|iskolar|financial\s+assist|ayuda', re.I)),
    ('Open jobs', _jobs, re.compile(r'\bjobs?\b|trabaho|hiring|intern|opportunit|oportunidad|vacanc', re.I)),
    ('Frequently asked questions', _faqs, re.compile(r'\bfaqs?\b|help|tulong|problem', re.I)),
)


def _matches_something(text):
    return bool(topic_sections(text)) or asks_about_laws(text) or _asks_about_schools(text) or any(p.search(text) for _t, _f, p in LIVE_SECTIONS)


def _safely(name, fn):
    try:
        return fn()
    except Exception:  # noqa: BLE001 - never break the chat over context
        logger.exception('chatbot context section failed: %s', name)
        return []


def build_context(question='', earlier=''):
    """Return the text added to the prompt for this question: the detailed flows, law notes, library matches, school list and
    live lists it is about. The model has a small budget, so only what is asked goes in. `earlier` (the last few questions) is
    used when the new one names no subject, as in a follow-up such as "and the requirements?". """
    text = question or ''
    if earlier and not _safely('subject', lambda: _matches_something(text)):
        text = f'{earlier} {text}'
    sections = []

    flows = _safely('flows', lambda: topic_sections(text)) if text.strip() else []
    if flows:
        sections.append('How it works in the system:\n' + '\n\n'.join(flows))

    laws = bool(asks_about_laws(text))
    if laws:
        notes = _safely('law notes', lambda: law_notes(text))
        if notes:
            sections.append('LAW NOTES:\n' + '\n'.join(f'- {n}' for n in notes))
        lines = _safely('library', lambda: library_lines(text))
        if lines:
            sections.append('Resources library:\n' + '\n'.join(lines))

    schools = _safely('schools', lambda: _asks_about_schools(text))
    if schools:
        lines = _safely('schools', lambda: _school_facts(text))
        if lines:
            sections.append('Schools (School Finder):\n' + '\n'.join(lines))

    wanted = [row for row in LIVE_SECTIONS if row[2].search(text)]
    if not wanted and not (flows or laws or schools):
        wanted = list(LIVE_SECTIONS)   # nothing in particular: a snapshot of what is open
    for title, fn, _pattern in wanted:
        lines = _safely(title, fn)
        if lines:
            sections.append(f'{title}:\n' + '\n'.join(lines))
    return '\n\n'.join(sections)
