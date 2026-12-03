"""SK officials, from the SK Directory (now) and from its history (earlier). Only what the public directory shows is read."""
import difflib
import re

from django.utils import timezone

from apps.accounts.words import count_of, plural
from apps.knowledge.service import queryset
from apps.knowledge.sources import SOURCES, barangay_label
from apps.sk_requirements.models import SKOfficialSocial, SKOfficialTerm

from .render import day, join, link, plain, say, source
from .understand import POSITIONS, words_of

LABEL = {'chairperson': 'SK Chairperson', 'kagawad': 'SK Kagawad', 'secretary': 'SK Secretary', 'treasurer': 'SK Treasurer'}
CONTACT = re.compile(r'contact|kontak|facebook|\bfb\b|email|number|numero|cellphone|address|tirahan|nakatira|message|messenger')
PREVIOUS = re.compile(r'natapos.{0,20}termino|termino.{0,25}natapos|term\s+.{0,20}end|\bdati(ng)?\b|\bprevious\b|\bformer\b|\bbago\s+ang\s+kasalukuyan|\bbefore\s+the\s+current|pinalitan|nauna|history|kasaysayan')


def current_officials(barangay):
    """[(position, name)] in the order of the council."""
    return [(p, plain(n)) for p, n, _seat in SOURCES['sk_officials'].current(barangay)]


def _since(term):
    return term.start_date or term.recorded_on


def _span(q, term):
    if term.start_date:
        text = say(q, f'mula {day(term.start_date)}', f'from {day(term.start_date)}')
    else:
        text = say(q, f'nasa tala mula {day(term.recorded_on)}, hindi nakatala ang simula', f'on record since {day(term.recorded_on)}, start date not recorded')
    if term.end_date and term.origin == 'manual':
        text += say(q, f' hanggang {day(term.end_date)}', f' until {day(term.end_date)}')
    elif term.end_date:
        text += say(q, f' hanggang {day(term.end_date)}, ang araw na pinalitan sa directory', f' until {day(term.end_date)}, the day the directory was changed')
    elif not term.closed:
        text += say(q, ', hanggang ngayon', ', still serving')
    return text


def _overlaps(term, period):
    if _since(term) > period.end:
        return False
    return term.end_date is None and not term.closed or (term.end_date or _since(term)) >= period.start


def _history_began():
    first = SKOfficialTerm.objects.order_by('recorded_on').values_list('recorded_on', flat=True).first()
    return first


def _contact_lines(q, barangay):
    """Only what the council itself chose to show."""
    out = []
    if barangay.facebook_url:
        out.append('- ' + link(say(q, 'Facebook ng SK ng barangay', "The barangay SK's Facebook"), barangay.facebook_url))
    for s in SKOfficialSocial.objects.filter(barangay=barangay, social_links_visibility=True):
        who = plain(barangay.sk_chairperson if s.is_chairperson else (s.member.name if s.member_id else s.official_name))
        shown = [link('Facebook', s.facebook_profile_url or s.facebook_page_url), link('Messenger', s.messenger_url), plain(s.public_email), plain(s.public_contact_number)]
        shown = [x for x in shown if x]
        if who and shown:
            out.append(f'- {who}: {", ".join(shown)}')
    return out


def _council(q, barangay):
    wanted = q.positions or list(POSITIONS)
    officials = current_officials(barangay)
    shown = [(p, n) for p, n in officials if p in wanted]
    name = barangay_label(barangay.barangay_name)
    heading = f'**{", ".join(LABEL[p] for p in q.positions) if q.positions else "SK Officials"} {say(q, "ng", "of")} {name}**'
    body = '\n'.join(f'- {LABEL[p]}: {n}' for p, n in shown)
    missing = [LABEL[p] for p in wanted if not any(x == p for x, _n in officials)]
    gap = ''
    if missing:
        gap = say(q, f'Wala pang nakarehistrong {", ".join(missing)} para sa {name} sa LYDOP SK Directory.',
                  f'There is no registered {", ".join(missing)} for {name} in the LYDOP SK Directory yet.')
    terms = list(SKOfficialTerm.objects.filter(barangay=barangay, closed=False))
    terms = [t for t in terms if t.position in wanted]
    starts = sorted({t.start_date for t in terms if t.start_date})
    info = [f'- Barangay: {plain(barangay.barangay_name)}']
    if re.search(r'barangay\s+hall|address', q.text) and barangay.address:
        info.append(f'- Barangay hall: {plain(barangay.address)}')
    if starts:
        info.append(say(q, '- Nakatalang simula: ', '- Recorded start: ') + ', '.join(day(s) for s in starts))
    else:
        info.append(say(q, '- Termino: hindi nakatala sa directory ang petsa ng termino', '- Term: the term dates are not recorded in the directory'))
    contact = []
    if CONTACT.search(q.text):
        lines = _contact_lines(q, barangay)
        contact = ['**' + say(q, 'Pampublikong contact', 'Public contact') + '**\n' + '\n'.join(lines)] if lines else [
            say(q, 'Wala pang pampublikong contact na inilagay ang SK na ito.', 'This council has not published a contact yet.')]
        contact.append(say(q, 'Hindi ipinapakita ang home address o pribadong contact ng mga opisyal.', "Officials' home addresses and private contacts are not shown."))
    follow = ''
    if q.positions and body:
        follow = say(q, 'Puwede mong sundan ng: "Sino-sino ang lahat ng SK officials nila?"', 'You can follow with: "Who are all their SK officials?"')
    return join(heading if body else '', body, gap, *contact, '\n'.join(info), source(q, 'SK Directory', terms, ('SK Directory', '/sk-directory')), follow)


def _history(q, barangay, previous_only=False):
    name = barangay_label(barangay.barangay_name)
    period = q.period
    today = timezone.localdate()
    if period and period.kind(today) == 'future':
        return join(say(q, f'Wala pang tala ng SK ng {name} para sa {period.label}, dahil hindi pa ito dumarating. Ito ang kasalukuyang nakatala:',
                        f'There are no SK records of {name} for {period.label} yet, because it has not come. This is what is recorded now:'),
                    _council(q, barangay))
    terms = list(SKOfficialTerm.objects.filter(barangay=barangay))
    if q.positions:
        terms = [t for t in terms if t.position in q.positions]
    if period:
        terms = [t for t in terms if _overlaps(t, period)]
    if previous_only:
        terms = [t for t in terms if t.closed]
    what = ', '.join(LABEL[p] for p in q.positions) if q.positions else 'SK Officials'
    when = period.label if period else say(q, 'dati', 'previously')
    if not terms:
        began = _history_began()
        note = say(q, f'Nagsimulang magtala ng history ng SK ang LYDOP noong {day(began)}; wala itong tala bago niyon maliban kung inilagay ng LYDO.',
                   f'LYDOP began keeping SK history on {day(began)}; it has nothing earlier unless LYDO entered it.') if began else ''
        q.found = False
        return join(say(q, f'Walang tala sa LYDOP ng {what} ng {name} para sa {when}.', f'LYDOP has no record of the {what} of {name} for {when}.'),
                    note, source(q, 'SK Directory history', page=('SK Directory', '/sk-directory')))
    terms.sort(key=lambda t: (POSITIONS.index(t.position), _since(t), t.id))
    body = '\n'.join(f'- {LABEL[t.position]}: {plain(t.name)} ({_span(q, t)})' for t in terms)
    title = f'**{what} {say(q, "ng", "of")} {name}: {when}**'
    return join(title, body, source(q, 'SK Directory history', terms, ('SK Directory', '/sk-directory')))


def _matches(wanted, name):
    parts = words_of(name)
    return all(any(w == p or (len(w) >= 4 and difflib.SequenceMatcher(None, w, p).ratio() >= 0.85) for p in parts) for w in wanted)


def _person(q):
    found = {}   # (name, barangay, position) -> description of when
    if not q.period:
        for b in queryset('sk_officials', None):
            for position, name in current_officials(b):
                if _matches(q.person, name):
                    found[(name, b.barangay_name, position)] = say(q, 'kasalukuyan', 'current')
    if q.period or not found:
        for t in SKOfficialTerm.objects.filter(barangay__is_active=True).select_related('barangay'):
            if _matches(q.person, t.name) and (not q.period or _overlaps(t, q.period)):
                found.setdefault((plain(t.name), t.barangay.barangay_name, t.position), _span(q, t))
    if q.barangays:
        found = {k: v for k, v in found.items() if k[1] in q.barangays}
    asked = ' '.join(w.capitalize() for w in q.person)
    if not found:
        q.found = False
        return join(say(q, f'Walang SK official na may pangalang "{asked}" sa LYDOP SK Directory{f" para sa {q.period.label}" if q.period else ""}.',
                        f'No SK official named "{asked}" is in the LYDOP SK Directory{f" for {q.period.label}" if q.period else ""}.'),
                    source(q, 'SK Directory', page=('SK Directory', '/sk-directory')))
    lines = [f'- {name}: {LABEL[position]}, {barangay_label(barangay)} ({when})' for (name, barangay, position), when in sorted(found.items())]
    if len({(k[0], k[1]) for k in found}) > 1:
        head = say(q, f'May {len(lines)} tala na tumutugma sa "{asked}". Alin sa kanila ang tinutukoy mo? Sabihin ang barangay o buong pangalan.',
                   f'{len(lines)} records match "{asked}". Which one do you mean? Give the barangay or the full name.')
        return join(head, '\n'.join(lines[:12]), source(q, 'SK Directory', page=('SK Directory', '/sk-directory')))
    note = ''
    if re.search(r'taga\s*saan|nakatira|address|where\s+.*from', q.text):
        note = say(q, 'Ang barangay na ito ay ang SK council na kinabibilangan niya. Hindi ipinapakita ang home address.',
                   'That is the barangay of the SK council they serve. Home addresses are not shown.')
    return join('\n'.join(lines), note, source(q, 'SK Directory', page=('SK Directory', '/sk-directory')))


def officials(q):
    if q.person:
        return _person(q)
    if q.unclear_barangays:
        return say(q, 'Alin sa mga barangay na ito ang tinutukoy mo?', 'Which of these barangays do you mean?') + '\n\n' + '\n'.join(f'- {barangay_label(n)}' for n in q.unclear_barangays)
    if not q.barangays:
        if q.how_to:
            return None
        if re.search(r'\b(ilan|ilang|how many)\b', q.text):
            rows = list(queryset('sk_officials', None))
            people = sum(1 for b in rows for p, _n in current_officials(b) if not q.positions or p in q.positions)
            what = ', '.join(LABEL[p] for p in q.positions) if q.positions else 'SK officials'
            english = ', '.join(plural(people, LABEL[p]) for p in q.positions) if q.positions else plural(people, 'SK official')
            return join(say(q, f'**{people}** ang nakarehistrong {what} sa {len(rows)} barangay sa SK Directory.',
                            f'The SK Directory has **{people}** registered {english} across {count_of(len(rows), "barangay")}.'),
                        source(q, 'SK Directory', page=('SK Directory', '/sk-directory')))
        return say(q, 'Aling barangay ang tinutukoy mo? Halimbawa: "Sino ang SK Chairperson ng Barangay Ilayang Talim?"',
                   'Which barangay do you mean? For example: "Who is the SK Chairperson of Barangay Ilayang Talim?"')
    barangays = list(queryset('sk_officials', None).filter(barangay_name__in=q.barangays[:3]))
    if not barangays:
        return None
    previous = bool(PREVIOUS.search(q.text))
    if q.period or previous:
        return join(*[_history(q, b, previous_only=previous and not q.period) for b in barangays])
    return join(*[_council(q, b) for b in barangays])
