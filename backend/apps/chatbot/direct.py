"""Answers that must be exact are written by the system itself, not by the model.

A small model miscounts a long list and contradicts itself on a follow-up. So a plain question about how many schools there are, or
which ones, is answered straight from the School Finder. It is deliberately strict: if the question holds any word that is not
about counting or listing schools (a course, a place, a requirement and so on), nothing is returned and the model answers it.
"""
import re

from apps.accounts.words import plural
from apps.knowledge.service import queryset

SCHOOL = set('school schools skul paaralan eskwelahan eskuwelahan eskwela iskul college colleges kolehiyo kolehio university universities unibersidad shs senior high tesda tvet vocational voc tech technical'.split())
COUNT = set('ilan ilang many bilang count number total'.split())
LIST = set('list ilist ilista listahan lista isa isahin enumerate names pangalan ano anu anong alin aling show ipakita which what'.split())
DOUBT = set('sabi sinabi kanina mali sure sigurado totoo totoong tama correct wrong bakit bat why really talaga said earlier'.split())
PRIVATE = {'private', 'pribado', 'pribadong'}
PUBLIC = {'public', 'publiko', 'pampubliko', 'pampublikong', 'government'}
BACK = set('yun yung iyon iyun iyan yan nun noon those them these that'.split())
FILLER = set(
    'ang mga meron mayroon may na ng po opo ba dito rito sa lucena city lungsod yung yun iyon iyun iyan yan nun noon lang naman nga din rin pwede puwede pede bang mo mong ko '
    'ako akin sakin i me my can could you your please pls paki are there is the of in here all lahat buong available offer offers offering listed finder naka how give so at pero '
    'ngayon ay or o and kasi ulit again nasa kung eh diba di ni those them these that it was were did do does tell sabihin mismo exact exactly eksakto have has be only now but '
    'then instead dati naging nakalista type uri s mag nag'.split())
KNOWN = SCHOOL | COUNT | LIST | DOUBT | PRIVATE | PUBLIC | FILLER | {'state'}
FILIPINO = set('ang mga sa ilan ilang yung yun mo ba po meron mayroon bakit pwede puwede dito na lang naman ano anong'.split())

TYPE_NAMES = (('private', 'private'), ('technical_vocational', 'technical-vocational'), ('public', 'public'), ('state_university', 'state university'))


def _words(text):
    return re.findall(r'[a-zñ]+|\d+', (text or '').lower())


def _level(words):
    if words & {'shs', 'senior'}:
        return 'shs'
    if words & {'tesda', 'tvet', 'vocational', 'voc'}:
        return 'tesda'
    if words & {'college', 'colleges', 'kolehiyo', 'kolehio', 'university', 'universities', 'unibersidad'}:
        return 'college'
    return None


def _owner(words):
    private, public = bool(words & PRIVATE), bool(words & PUBLIC)
    if private == public:
        return None
    return 'private' if private else 'public'


def school_answer(question, earlier=()):
    """The exact reply to a plain "how many / which schools" question (or a doubt about one), else None.
    `earlier` is the person's previous questions, oldest first."""
    tokens = _words(question)
    words = set(tokens)
    if not words or any(not w.isdigit() and w not in KNOWN for w in words):
        return None
    before = [set(_words(q)) for q in earlier][-4:]
    names_school = bool(words & SCHOOL)
    if not names_school and not any(w & SCHOOL for w in before):
        return None
    numbers = [w for w in words if w.isdigit()]
    doubt = bool(words & {'sabi', 'sinabi', 'kanina', 'mali', 'wrong', 'earlier', 'said'}) or len(numbers) > 1 or (bool(words & DOUBT) and bool(words & (COUNT | SCHOOL)))
    counting = bool(words & COUNT)
    listing = bool(words & (LIST - {'ano', 'anu', 'anong', 'what', 'which'})) or (bool(words & {'ano', 'anu', 'anong', 'what', 'which', 'alin', 'aling'}) and names_school)
    follow = not names_school and bool(words & (PRIVATE | PUBLIC))   # "yung public naman?"
    if not (doubt or counting or listing or follow):
        return None

    refers_back = not names_school or bool(words & BACK - {'yung'}) or doubt
    level = _level(words)
    owner = _owner(words)
    for previous in reversed(before):
        level = level or _level(previous)
        if owner is None and refers_back and not words & (PRIVATE | PUBLIC):
            owner = _owner(previous)
    level = level or 'college'

    rows = list(queryset('schools', None).filter(municipality__icontains='lucena').order_by('name').values('name', 'school_type', 'offers_college', 'offers_senior_high', 'offers_tvet', 'tesda_provider'))
    keep = {'college': lambda r: r['offers_college'], 'shs': lambda r: r['offers_senior_high'], 'tesda': lambda r: r['offers_tvet'] or r['tesda_provider']}[level]
    rows = [r for r in rows if keep(r)]
    if not rows:
        return None
    groups = {key: [r['name'] for r in rows if r['school_type'] == key] for key, _label in TYPE_NAMES}
    tagalog = bool(set(w for q in [question, *earlier] for w in _words(q)) & FILIPINO)
    what = {'college': ('may college', 'offering college'), 'shs': ('may Senior High School', 'offering Senior High School'), 'tesda': ('may TESDA / tech-voc training', 'giving TESDA / tech-voc training')}[level][0 if tagalog else 1]
    total = len(rows)
    breakdown = '\n'.join(f'- {len(groups[key])} {label}' for key, label in TYPE_NAMES if groups[key])
    keys = {'private': ('private',), 'public': ('public', 'state_university'), None: tuple(k for k, _l in TYPE_NAMES)}[owner]
    chosen = sum(len(groups[k]) for k in keys)
    voc = len(groups['technical_vocational'])

    parts = []
    if doubt:
        parts.append('Pasensya na sa kalituhan. Ito ang eksaktong bilang mula sa School Finder.' if tagalog else 'Sorry for the confusion. These are the exact figures from the School Finder.')
    if owner and not doubt:
        parts.append(f'**{chosen}** ang {owner} na paaralang {what} sa Lucena City, ayon sa School Finder.' if tagalog
                     else f'There {plural(chosen, "is", "are")} **{chosen}** {owner} {plural(chosen, "school")} {what} in Lucena City, according to the School Finder.')
    parts.append((f'**{total}** lahat ang paaralang {what} sa Lucena City:' if tagalog else f'**{total}** {plural(total, "school in all is", "schools in all are")} {what} in Lucena City:') + '\n' + breakdown)
    if voc and (owner == 'private' or doubt):
        private = len(groups['private'])
        parts.append(f'Hiwalay ang uri na "technical-vocational" sa "private". Kapag pinagsama ang dalawa, **{private + voc}** ({private} + {voc}).' if tagalog
                     else f'"Technical-vocational" is listed as its own type, apart from "private". The two together make **{private + voc}** ({private} + {voc}).')
    if listing and not counting and not doubt:
        shown = keys + (('technical_vocational',) if owner == 'private' else ())
        for key, label in TYPE_NAMES:
            if key in shown and groups[key]:
                parts.append(f'**{label.capitalize()} ({len(groups[key])})**\n' + '\n'.join(f'- {n}' for n in groups[key]))
    elif not doubt:
        parts.append('Sabihin mo lang kung gusto mong ilista ko ang mga pangalan.' if tagalog else 'Ask me to list them if you want the names.')
    parts.append('Para sa detalye at paghahambing, buksan ang **School Finder** sa ilalim ng Opportunities (hindi kailangang mag-sign in).' if tagalog
                 else 'For details and comparison, open **School Finder** under Opportunities (no sign-in needed).')
    return '\n\n'.join(parts)
