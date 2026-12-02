"""Reading a question: what it is about, which barangay, position, person and time. English, Filipino and Taglish.

This is rule based on purpose: what it understands is predictable and tested, and a fact is then read from the database. When it
is not sure, it leaves the question to the language model or asks which one is meant.
"""
import calendar
import datetime as dt
import difflib
import re
from dataclasses import dataclass, field

from django.utils import timezone

FILIPINO = set('ang mga sa ng si sino sinu ano anu anong kailan saan paano magkano ilan ilang ba po yung yun may meron mayroon na naman niya nila sila siya '
               'kay ni noong nung ngayon bukas dito pwede puwede taon buwan nakaraan susunod bago wala at o kung'.split())

MONTHS = {name: i for i, names in enumerate([
    ('january', 'enero', 'jan'), ('february', 'pebrero', 'feb'), ('march', 'marso', 'mar'), ('april', 'abril', 'apr'), ('may', 'mayo'),
    ('june', 'hunyo', 'jun'), ('july', 'hulyo', 'jul'), ('august', 'agosto', 'aug'), ('september', 'setyembre', 'sept', 'sep'),
    ('october', 'oktubre', 'oct'), ('november', 'nobyembre', 'nov'), ('december', 'disyembre', 'dec')], start=1) for name in names}


def words_of(text):
    return re.findall(r'[a-z0-9ñ]+', (text or '').lower())


# one spelling for the many ways of writing a thing, including common misspellings
SPELLINGS = [
    (r'\bbrgy\.?(?=\s|\d|$)|\bbgy\.?(?=\s|\d|$)|\bbarangy\b|\bbaranggay\b|\bbarangai\b', 'barangay'),
    (r'\bchair\s*(man|woman|person|per?son)?\b|\bchairmen\b|\btsirman\b|\bchairprson\b|\bchariman\b|\bpunong\s+sk\b', 'chairperson'),
    (r'\bkagawads?\b|\bkagwad\b|\bkagawd\b|\bcouncilors?\b|\bkonsehal\b|\bcouncil\s*members?\b', 'kagawad'),
    (r'\btreasur?er\b|\btresurer\b|\bingat[\s-]*yaman\b', 'treasurer'),
    (r'\bsecretary\b|\bsekretary\b|\bsecretar\b|\bkalihim\b', 'secretary'),
    (r'\bsangguniang\s+kabataan\b', 'sk'),
    (r'\bscholar?ships?\b|\bschoolarships?\b|\bskolarship\b|\biskolar(ship)?\b|\beducational\s+(assistance|aid)\b|\bfinancial\s+assistance\b', 'scholarship'),
    (r'\bevnts?\b|\bevents\b|\baktibidad(es)?\b|\bactivit(y|ies)\b', 'event'),
]


def normalize(text):
    t = (text or '').lower().replace('’', "'")
    for pattern, new in SPELLINGS:
        t = re.sub(pattern, new, t)
    return ' '.join(t.split())


@dataclass
class Period:
    start: dt.date
    end: dt.date
    label: str
    year: int = None

    def kind(self, today):
        if self.end < today:
            return 'past'
        return 'future' if self.start > today else 'current'


def find_period(t, today=None):
    """The time the question speaks of ("noong 2026", "last year", "ngayong buwan"), or None."""
    today = today or timezone.localdate()

    def year(y, label=None):
        return Period(dt.date(y, 1, 1), dt.date(y, 12, 31), label or str(y), y)

    def month(y, m, label):
        return Period(dt.date(y, m, 1), dt.date(y, m, calendar.monthrange(y, m)[1]), label)

    if re.search(r'\blast\s+year\b|nakara[a]?ng\s+taon|noong\s+isang\s+taon', t):
        return year(today.year - 1)
    if re.search(r'\bnext\s+year\b|susunod\s+na\s+taon|sa\s+isang\s+taon', t):
        return year(today.year + 1)
    if re.search(r'\bthis\s+year\b|ngayong\s+taon|taong\s+ito', t):
        return year(today.year)
    first = today.replace(day=1)
    if re.search(r'\blast\s+month\b|nakara[a]?ng\s+buwan|noong\s+isang\s+buwan', t):
        d = first - dt.timedelta(days=1)
        return month(d.year, d.month, d.strftime('%B %Y'))
    if re.search(r'\bnext\s+month\b|susunod\s+na\s+buwan', t):
        d = first + dt.timedelta(days=32)
        return month(d.year, d.month, d.strftime('%B %Y'))
    if re.search(r'\bthis\s+month\b|ngayong\s+buwan|buwang\s+ito', t):
        return month(today.year, today.month, today.strftime('%B %Y'))
    before = re.search(r'\b(?:before|bago(?:\s+ang|\s+mag|\s+sumapit\s+ang)?)\s+(20[1-4]\d)(?!\d)', t)
    if before:
        y = int(before.group(1))
        return Period(dt.date(1900, 1, 1), dt.date(y - 1, 12, 31), f'bago ang {y}' if set(words_of(t)) & FILIPINO else f'before {y}')
    found_year = re.search(r'(?<![\d,.])(20[1-4]\d)(?!\d)', t)
    for word in words_of(t):
        if word in MONTHS and (word not in ('may', 'mar', 'dec', 'sep') or re.search(rf'\b(noong|nung|sa|in|ng|buwan ng)\s+{word}\b|\b{word}\s+\d', t)):
            y = int(found_year.group(1)) if found_year else today.year
            m = MONTHS[word]
            return month(y, m, f'{calendar.month_name[m]} {y}')
    if found_year:
        return year(int(found_year.group(1)))
    return None


def find_barangays(t, names):
    """(barangays named, barangays it could mean). `names` are the barangay names in the database."""
    plain = {name: ' '.join(words_of(name)) for name in names}
    text = f" {' '.join(words_of(t))} "
    exact = []
    for name, key in sorted(plain.items(), key=lambda kv: -len(kv[1])):
        short = re.sub(r'^barangay ', '', key)
        needle = key if short.isdigit() else short   # "Barangay 2" needs the word, "Cotta" does not
        if f' {needle} ' in text:
            exact.append(name)
            text = text.replace(f' {needle} ', ' | ')
    if exact:
        return exact, []
    tokens = text.split()
    close = []
    for name, key in plain.items():
        short = re.sub(r'^barangay ', '', key)
        if short.isdigit():
            continue
        size = len(short.split())
        for i in range(len(tokens) - size + 1):
            gram = ' '.join(tokens[i:i + size])
            ratio = difflib.SequenceMatcher(None, gram, short).ratio()
            if len(gram) >= 5 and ratio >= 0.86:
                close.append((ratio, name))
    if close:
        best = max(r for r, _n in close)
        chosen = sorted({n for r, n in close if r >= best - 0.01})
        return (chosen, []) if len(chosen) == 1 else ([], chosen)
    # only part of a name that several barangays share ("Talim", "Dupay")
    for token in tokens:
        if len(token) >= 4 and token not in ('barangay', 'view', 'market'):
            sharing = [n for n, key in plain.items() if token in key.split()]
            if len(sharing) > 1:
                return [], sorted(sharing)
    return [], []


POSITIONS = ('chairperson', 'kagawad', 'secretary', 'treasurer')


@dataclass
class Question:
    raw: str
    text: str
    topic: str = None
    positions: list = field(default_factory=list)
    barangays: list = field(default_factory=list)
    unclear_barangays: list = field(default_factory=list)
    period: Period = None
    person: list = field(default_factory=list)
    how_to: bool = False
    own: bool = False
    refers_back: bool = False
    inherited: bool = False
    tagalog: bool = False
    found: bool = True          # False when the records held nothing for it


TOPIC_PATTERNS = [
    ('compliance', r'compliance|\bcbydp\b|\babyip\b|\brcb\b|\bmil\b|annual\s+budget|purchase\s+request|full\s+disclosure|fpdpb|transparency'),
    ('schools', r'\bschools?\b|paaralan|eskwela|\bcollege\b|kolehiyo|universit|unibersidad|\btesda\b|senior\s+high'),
    ('scholarships', r'scholarship'),
    ('jobs', r'\bjobs?\b|trabaho|hiring|\bintern(ship)?s?\b|vacanc|employment'),
    ('courses', r'\bcourses?\b|\bkurso\b|lydo\s+learn|\blessons?\b|learning\s+material|training\s+module'),
    ('orgs', r'organi[sz]ation|organisasyon|\borgs?\b|samahan|youth\s+group'),
    ('announcements', r'announcement|anunsyo|anunsiyo|patalastas|\bnews\b|balita|\bupdates\b|(latest|bagong?|importanteng)\s+(mga\s+)?updates?\b'),
    ('programs', r'\bprograms?\b|\bprogramme\b|programa|proyekto|\bprojects?\b'),
    ('events', r'\bevent\b|seminar|\bkaganapan\b|gaganapin|ganap\b'),
    ('officials', r'barangay\s+hall|\bsk\b.{0,40}(official|opisyal|council|konseho|directory|member)|(official|opisyal|council|konseho)\b.{0,40}\bsk\b|\bchairperson\b|\bkagawad\b|\btreasurer\b|\bsecretary\b|sino.{0,30}\bsk\b|\bsk\b.{0,20}\bsino\b|who.{0,40}\bsk\b'),
]

HOW_TO = re.compile(r'\bpaano\b(?!\s+naman\s+(noong|nung|sa|yung|ang|si|kung))|\bpano\b(?!\s+naman)|\bhow\s+(do|can|to|should)\b|\bsteps?\b|\bproseso\b')
BACK = re.compile(r'\b(niya|nya|nila|siya|sya|sila|dun|doon|roon|rito|nito|noon\s+naman|their|his|her|there|them|that\s+barangay|same)\b|\bnaman\b|^(and|e|eh|so|how\s+about|what\s+about)\b')
# a question about a detail of something already being talked about ("ano ang requirements?", "kailan ang deadline?")
DETAIL_ONLY = re.compile(r'requirement|qualification|kwalipikasyon|deadline|venue|\bsaan\b|\bkailan\b|\bwhen\b|\bwhere\b|apply|register|magparehistro|\blink\b|\byan\b|\biyan\b|\bniyan\b')
OWN = re.compile(r'\b(namin|natin|amin|atin|ko|our|my|we)\b')
NOT_NAMES = set('sk ang ng mga si ni kay sino sinu anong ano barangay chairperson kagawad secretary treasurer official officials opisyal council ba po naman yung yun sa '
                'noong nung ngayon kasalukuyan kasalukuyang current dating dati bago na pa lang lydo lucena city who is the of in at and or o kung may meron niya nila siya sila '
                'position posisyon kabilang taga tagasaan saan ano anong pangalan name their his her member members konseho hon'.split())


def find_person(t):
    """The name asked about after "si / kay / ni", or after "who is" / a position word."""
    for pattern in (r'\b(?:si|kay|ni)\s+((?:[a-zñ.\-]+\s*){1,5})', r'\bwho\s+is\s+((?:[a-zñ.\-]+\s*){1,5})'):
        for m in re.finditer(pattern, t):
            name = []
            for word in re.findall(r'[a-zñ\-]+', m.group(1)):
                if word in ('sk', 'kagawad', 'chairperson', 'secretary', 'treasurer', 'hon') and not name:
                    continue
                if word in NOT_NAMES:
                    break
                name.append(word)
            if name:
                return name
    return []


def parse(raw, barangay_names):
    t = normalize(raw)
    q = Question(raw=raw, text=t)
    q.tagalog = bool(set(words_of(raw)) & FILIPINO)
    q.positions = [p for p in POSITIONS if re.search(rf'\b{p}\b', t)]
    q.barangays, q.unclear_barangays = find_barangays(t, barangay_names)
    q.period = find_period(t)
    q.person = find_person(t)
    if q.barangays:   # "kay Ilayang Talim" is a place, not a person
        places = {w for n in q.barangays for w in words_of(n)}
        if set(q.person) <= places:
            q.person = []
    q.how_to = bool(HOW_TO.search(t))
    q.own = bool(OWN.search(t))
    q.refers_back = bool(BACK.search(t))
    for topic, pattern in TOPIC_PATTERNS:
        if re.search(pattern, t):
            q.topic = topic
            break
    if q.topic is None and re.search(r'\bsk\b', t) and (q.barangays or q.unclear_barangays):
        q.topic = 'officials'
    if q.topic is None and q.person and re.search(r'posisyon|position|taga\s*saan|anong\s+barangay|which\s+barangay|\bsk\b', t):
        q.topic = 'officials'
    return q


def understand(raw, earlier, barangay_names):
    """Parse the question, carrying over from the earlier ones what a follow-up leaves unsaid."""
    state = None
    for text in [*earlier[-6:], raw]:
        q = parse(text, barangay_names)
        if state is not None:
            short = len(words_of(q.text)) <= 6
            slot = q.positions or q.barangays or q.unclear_barangays or q.period or q.person
            detail = len(words_of(q.text)) <= 9 and DETAIL_ONLY.search(q.text) and state.topic not in ('officials', 'schools', None)
            follows = q.topic is None and bool(q.refers_back or detail or (short and slot))
            if q.topic == state.topic == 'officials' or follows and state.topic:
                q.inherited = q.topic is None
                q.topic = q.topic or state.topic
                if not q.barangays and not q.unclear_barangays and not q.person:
                    q.barangays = state.barangays
                if not q.period and (q.refers_back or q.inherited) and not re.search(r'ngayon|current|kasalukuyan|\bnow\b', q.text):
                    q.period = state.period
                if q.inherited and not slot:
                    q.positions = state.positions
                if q.inherited and not q.person and not q.positions and not q.barangays:
                    q.person = state.person
        state = q
    return state
