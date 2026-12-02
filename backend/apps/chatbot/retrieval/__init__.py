"""Answers read from the records of the portal.

`lookup` returns (reply, records):
  reply    text to send as it is: the facts come straight from the database, so nothing can be invented or be out of date;
  records  the same facts for the language model, when the question asks it to explain or judge rather than to list.
Both are None when the question is not about records. Nothing is cached: every question reads the database again.
"""
import re

from apps.sk_requirements.models import SKBarangay

from . import directory, records
from .understand import normalize, understand

HANDLERS = {
    'events': records.events, 'scholarships': records.scholarships, 'jobs': records.jobs, 'programs': records.programs,
    'announcements': records.announcements, 'orgs': records.organizations, 'courses': records.courses, 'compliance': records.compliance,
}

# Things the assistant never reads out, whoever asks: LYDO sees them on the admin pages, under their own checks.
PRIVATE_THING = (r'(id|identification|verification\s+document|dokumento|document|application|aplikasyon|attachment|file|selfie|birth\s*date|birthday|kaarawan|'
                 r'home\s+address|address|tirahan|contact\s*number|cellphone|phone\s*number|email|password|otp|internal\s+note|admin\s+note|remarks|gwa|grades?)')
RESTRICTED = re.compile(
    rf'(confidential|kumpidensyal|pribado(ng)?|private|restricted)\b.{{0,40}}\b{PRIVATE_THING}|\b{PRIVATE_THING}\b.{{0,25}}\b(ni|nina|of\s+(the\s+)?applicants?|ng\s+(mga\s+)?(applicants?|aplikante|nag-?apply|users?|members?|miyembro))\b'
    r'|\b(sk|membership|scholarship|job)\s+application\s+(document|file|dokumento)s?\b|(list|listahan|pangalan)\b.{0,20}\b(applicant|aplikante|nag-?apply)|\bsino.{0,20}nag-?apply'
    r'|password\s+(ni|of)\b', re.I)

# "the SK of our barangay": the barangay in the person's own profile
OUR_BARANGAY = re.compile(r'\b(namin|natin|amin|atin|our|my)\b|barangay\s+ko\b|sk\s+ko\b')

WANTS_JUDGEMENT = re.compile(r'(pwede|puwede)\s+ba\s+(ako|akong)|qualified\s+ba|eligible\s+ba|am\s+i\s+(eligible|qualified)|can\s+i\s+apply|\bbakit\b|\bwhy\b|ihambing|compare|pagkakaiba|difference|ipaliwanag|explain|ibuod|summari[sz]e|recommend|alin\s+ang\s+(mas|pinaka)')


def _refusal(tagalog):
    if tagalog:
        return ('Pasensya na, hindi ko maibibigay ang pribado o kumpidensyal na impormasyon gaya ng ID, application, dokumento, address o contact ng isang tao.\n\n'
                'Ang may pahintulot ay makakakita nito sa sarili nilang pahina sa LYDOP. Kung sa iyo ang tala, tingnan sa "My Applications" o "Verify ID", o magpadala ng ticket sa [Need Help?](/help).')
    return ("Sorry, I can't give out private or confidential information such as someone's ID, application, documents, address or contacts.\n\n"
            'People with permission see it on their own LYDOP pages. For your own records, check "My Applications" or "Verify ID", or send a ticket through [Need Help?](/help).')


def lookup(message, earlier=(), user=None):
    """`earlier` is the person's previous questions, oldest first."""
    names = list(SKBarangay.objects.filter(is_active=True).values_list('barangay_name', flat=True))
    q = understand(message, list(earlier), names)
    lowered = normalize(message)
    about_officials = q.topic == 'officials'
    if RESTRICTED.search(lowered) and not (about_officials and not re.search(r'document|dokumento|\bid\b|application|aplikasyon|password|selfie|birth|kaarawan', lowered)):
        return _refusal(q.tagalog), None
    if q.topic == 'officials':
        if not (q.barangays or q.unclear_barangays or q.person) and OUR_BARANGAY.search(lowered):
            home = (getattr(getattr(user, 'profile', None), 'barangay', '') or '').strip().lower() if user else ''
            q.barangays = [n for n in names if n.lower() in (home, f'barangay {home}')] if home else []
        reply = directory.officials(q)
    elif q.topic in HANDLERS:
        # for a follow-up ("kailan yan?") the name of the record may be in the question before
        text = q.text
        if (q.inherited or q.refers_back) and earlier:
            text = f'{normalize(earlier[-1])} {text}'
        reply = HANDLERS[q.topic](q, text, user)
    else:
        return None, None
    if reply is None:
        return None, None
    if WANTS_JUDGEMENT.search(lowered):
        return None, reply
    return reply, None
