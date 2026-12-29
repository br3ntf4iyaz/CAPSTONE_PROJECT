"""Detailed flows and law notes for the assistant, added to its prompt only when a question is about them.

The model has a small budget per request, so it does not get everything every time: scope.SYSTEM_GUIDE is the short map of the
system, and the topics here are the detail. When a flow of the system changes, change its topic here too. Lists that the system
already keeps (organization documents, SK compliance categories, the Resources library) are read from it, never copied.
"""
import re

from apps.accounts.words import count_of
from apps.knowledge.service import queryset

MAX_TOPICS = 3
MAX_LAW_NOTES = 4
MAX_LIBRARY = 6


def _static(text):
    return lambda: text


def _org_registration():
    from apps.youth_orgs.models import ENDORSERS, REGISTRY_DOCUMENTS, RegistrySettings

    row = RegistrySettings.objects.filter(pk=1).first()
    members = row.min_members if row else 10
    required = '; '.join(name for _code, name, _hint, optional in REGISTRY_DOCUMENTS if not optional)
    optional = '; '.join(name for _code, name, _hint, is_optional in REGISTRY_DOCUMENTS if is_optional)
    return (
        'Registering (creating) an organization with LYDO: sign in with a verified account, open "Organization Registration".\n'
        '1. Classification: Youth Organization (members and officers aged 15-30) or Youth-Serving Organization; affiliation community-based, school-based or faith-based.\n'
        '2. Organization profile.\n'
        f'3. Prepare documents: you need at least {members} active members living or studying in Lucena City; give their number. Members and officers are NOT typed one by one: download the templates, list them there (with a parent or guardian signature for ages 15-17), and save as PDF.\n'
        '4. Advocacy and Centers of Participation (health, education, economic empowerment, social inclusion and equity, peace-building and security, governance, active citizenship, environment, global mobility, agriculture).\n'
        f'5. Documents (PDF, JPG or PNG, up to 10 MB each). Required: {required}. Optional: {optional}. '
        f'The endorsement comes from: community-based, {ENDORSERS["community_based"]}; school-based, {ENDORSERS["school_based"]}; faith-based, {ENDORSERS["faith_based"]}.\n'
        '6. Review and submit. You can save a draft any time. (To join an organization that already exists, use "Youth Organizations" instead.)\n'
        'After submitting, LYDO checks it by hand. If it is returned, replace the flagged documents in step 5 and resubmit in step 6. '
        'Approval is LYDO local registration; NYC / YORP registration is separate and not automatic. A local registration has no expiry and no renewal: it lasts until LYDO revokes it.'
    )


def _sk_compliance():
    from apps.compliance.sk_compliance import CATEGORIES
    from apps.sk_requirements.models import REQUIREMENT_CHOICES

    five = '\n'.join(f'- {c["label"]}: {c["description"]}' for c in CATEGORIES)
    covered = {c['key'] for c in CATEGORIES}
    others = '; '.join(label for key, label in REQUIREMENT_CHOICES if key not in covered)
    return (
        'SK compliance (SK officials only; your profile needs your barangay, and it must have an SK council in the system). '
        'Open "SK Compliance". The monitored documents are:\n'
        f'{five}\n'
        'Everything is uploaded on the SK Compliance page. CBYDP, ABYIP and the Annual Budget have their own upload button there. The RCB is submitted each quarter and the MIL each month '
        '(PDF, Word or Excel, up to 15 MB). The MIL is due on the 7th of the following month (December: January 7); if there were no purchase requests, declare "NONE FOR THE PERIOD". '
        'RCB deadlines are the ones LYDO sets; check SK Compliance for them.\n'
        f'Other documents, uploaded on the same page (up to 10 MB): {others}.\n'
        'Statuses: Not Yet Submitted, Draft, Submitted, Under Verification, Returned for Correction (read the remarks, fix, send again), Verified, Published, Overdue. '
        'Only the CBYDP, ABYIP and Annual Budget are checked by LYDO; every other document counts as soon as you upload it, and you can replace it with a new file. A returned document needs a new upload. You can withdraw one that is still waiting for LYDO. '
        'Published documents appear on the public Full Disclosure Policy Board.'
    )


# (key, words that point to it (English and Filipino), the text)
TOPICS = [
    ('register_account', r'regist\w*|sign\s*-?up|account|akawnt|gumawa|magrehistro|rehistro|google|verify\s+email|verification\s+link|onboard',
     _static('Creating an account: press "Get started". Choose the type: General Youth, SK Official, or Youth Organization Leader. Fill in first and last name, email, '
             'password (at least 8 characters), barangay (and position or organization if asked), accept the terms, and submit; or register with Google. '
             'Then open the link sent to your email to verify it (check Spam; you can ask to resend). After signing in, complete your profile (barangay, birthday, bio), '
             'then verify your identity.')),
    ('password', r'password|pasword|forgot|nakalimutan|reset|log\s*-?in|sign\s*-?in|makapasok|maka-?sign',
     _static('Signing in: press "Sign in" and use your email and password, or Google. Forgot password: use the link on the sign-in page; a reset link is emailed to you. '
             'If you still cannot get in, ask LYDO through "Need Help?". LYDO and this assistant never ask for your password.')),
    ('verify_id', r'verif\w*|\bid\b|identity|valid\s+id|selfie|badge\s+na\s+verified|digital\s+id|philsys|national\s+id',
     _static('Identity verification: open "Verify ID" (signed in). Choose an ID type (for example PhilSys National ID, Driver\'s License, Passport, UMID, PhilHealth, Postal, PRC, Voter\'s, SSS, School or Barangay ID), '
             'upload its front and back, do the live selfie check (blink or turn your head), give your home address (proof of residency is optional; PDF, JPG or PNG up to 10 MB), give consent and submit. '
             'Clear ones are approved at once; the others wait for LYDO. The status is Waiting, Verified or Returned. If LYDO returns it, open "Verify ID" to read the reason, fix it and send it again. '
             'A verified account is needed to register for events, join or register an organization, and post, react, comment or share in the Community. "My Digital ID" then appears in My Space.')),
    ('events', r'event|activit|aktibidad|seminar|kalendaryo|calendar|check\s*-?in|attendance|dadalo|sumali sa',
     _static('Events: open "Events", choose one and press "Register" (needs a verified account). Your details are filled in from your ID, and you check them before you register. There is no approval: you are registered at once. '
             'You can unregister, and save the event to your calendar app. On the day, show your digital ID (your QR code) at the event, and LYDO staff scan it to record your attendance.')),
    ('apply', r'apply|application|applic|mag-?a+pply|pag-?a+pply|job|trabaho|intern|scholarship|iskolar',
     _static('Jobs and scholarships: LYDO only posts the openings and does not receive applications. Open "Opportunities", then "Jobs" or "Scholarships", read the requirements and "How to apply", '
             'then apply directly with the employer or scholarship provider through their link or contact details.')),
    ('join_org', r'join|sumali|sasali|magpa-?member|member|miyembro|organi[sz]ation|organisasyon|samahan',
     _static('Joining a youth organization: open "Youth Organizations", choose one and ask to join (needs a verified account and a correct birthdate in your profile), agree to the privacy notice and send. '
             'Some organizations take applications through their own link instead. The organization itself decides on membership (LYDO does not approve members); if it has no officer account yet, LYDO passes your request on. '
             'Statuses: Pending, Reviewing, Needs revision (fix and send again), Accepted, Declined (you may apply again), Revoked. '
             'Organization officers answer requests in "Member Applications".')),
    ('register_org', r'(regist\w*|creat\w*|gumawa|gagawa|bumuo|magtayo|rehistro|magrehistro|accredit\w*|renew\w*)\W+(\w+\W+){0,4}?(org\b|organi[sz]ation|organisasyon|samahan)|yorp|organization\s+registration|(org\b|organi[sz]ation|organisasyon)\W+(\w+\W+){0,2}?(regist\w*|accredit\w*|requirement\w*)',
     _org_registration),
    ('sk_compliance', r'compl(?:y|ie|ian)\w*|cbydp|abyip|\brcb\b|\bmil\b|purchase\s+request|annual\s+budget|sk\s+(requirement|document|report)\w*|disclosure|fpdpb|transparency|katitikan|kk\s+assembly|linggo\s+ng\s+kabataan',
     _sk_compliance),
    ('submissions', r'submi\w*|magpasa|ipasa|pagpasa|accomplishment|(activity|project|completion)\s+report|mag-?report\s+ng\s+(project|activity|program|policy|proyekto)|\bppa\b|proyekto|project',
     _static('PPAs & Reports (SK officials and youth organization leaders): open "PPAs & Reports" and pick one of three. "New PPA Proposal" is for an activity not yet done (SK officials only); LYDO approves it, sometimes with conditions you must follow, then you update its progress and send its accomplishment report. '
             '"New Accomplishment Report" is for an activity already done: choose PPA, then say whether it has an approved proposal. With one, pick it and write the report on it. Without one, fill in the details and attach at least one file; it is not counted as an approved PPA. '
             '"New Policy Report" sends a policy your SK or organization passed, with the policy document as PDF up to 10 MB. '
             'LYDO reviews each one; follow its status and remarks on the "PPAs & Reports" page. SK compliance documents are separate and go through "SK Compliance".')),
    ('credits', r'\bcredits?\b|\bkredito\b|activity\s+credit\w*',
     _static('Activity Credits: they are earned in four ways. (1) Attending an event: register for it, and on the day LYDO staff scan your digital ID, or mark you present: 5 credits. '
             '(2) Completing a course in "Learn" (all its lessons): 10 credits. (3) Voting in a poll (2 credits) or answering a survey (3 credits) in "Participate". (4) LYDO adds credits for other activities, such as barangay council meetings, volunteer work, projects and internships. '
             'The same event or course is counted only once. See them in "Activity Credits" in the menu under your photo; you are notified when credits are added. Your total counts one calendar year and starts again every January; your history stays. With 30 credits in a year you can download a Certificate of Participation for that year.')),
    ('learn', r'learn|course|kurso|lesson|aralin|quiz|assessment|exam|certificate|sertipiko|badge|\blms\b|training|enrol',
     _static('Learn: sign in, open "Learn", choose a course and enrol. Lessons unlock in order. Video progress counts only while the video plays; skipping ahead does not count. '
             'Pass a lesson\'s assessment to unlock the next one; questions are shuffled, you can retake it, and correct answers show once you pass. '
             'Finishing the course issues your certificate (the name on it can be changed only before it is issued). Certificates and badges are in Learn and My Space.')),
    ('community', r'community|komunidad|feed|post|react|like|comment|share|\btag\b|sticker|my\s+space|profile|profil',
     _static('Community: the feed is under "Community". With a verified account you can post, react, comment, send stickers, GIFs, photos or videos in comments, and share. The menu of a comment lets you delete or hide comments on your own post, report one, or block its writer (unblock from "Blocked accounts" above the feed). Choose who sees a post. Sharing puts it on your "My Space" timeline, where you can add words and tag verified members. '
             'Use the three-dot menu to save, report or manage a post. Tap a person\'s name to see their public profile. Edit your own profile in "My Space" from the menu under your photo; you are notified of reactions, comments, shares and tags.')),
    ('sk', r'\bsk\b|sangguniang|kagawad|chair\w*|barangay|feedback|puna|reklamo|suhestiyon|suggestion',
     _static('SK pages: "SK Directory" shows the SK officials and contacts of each barangay (no sign-in needed to view). "SK Feedback" sends a message to the SK of your barangay (sign in, and set your barangay in your profile); your name is not shown to SK officers. '
             'SK officials read it in "Feedback Inbox". General feedback about the portal or LYDO is in "Participate".')),
    ('participate', r'survey|poll|boto|vote|particip\w*|opinion|feedback|programa|program|news|balita|announcement',
     _static('"Participate" holds surveys and forms, polls (one vote each) and feedback to LYDO; answering needs sign-in. Some polls and surveys are only for the youth of one barangay or for SK officials, and you only see the ones meant for you. LYDO and the SK representative of a barangay make them. "News" has announcements and "Programs" lists SK and youth organization programs.')),
    ('help', r'help|tulong|ticket|support|problem|problema|error|bug|ayaw|hindi\s+(gumagana|makapag)|contact|kontak',
     _static('Help: open "Need Help?" to read the frequently asked questions or "Report a problem or ask for help" (a support ticket); a LYDO staff member looks into it and you can follow your concerns there. Never include passwords or codes.')),
]
_TOPICS = [(key, re.compile(pattern, re.I), text) for key, pattern, text in TOPICS]


def topic_sections(text):
    """The detailed flows the text is about, the closest ones first."""
    found = []
    for order, (key, pattern, make) in enumerate(_TOPICS):
        hits = {m.group(0).lower() for m in pattern.finditer(text)}
        if hits:
            # registering an organization and SK compliance are specific: they win over the general words they contain
            weight = len(hits) + (5 if key in ('register_org', 'sk_compliance', 'credits') else 0)
            found.append((-weight, order, key, make))
    found.sort(key=lambda row: row[:2])
    keys = [row[2] for row in found]
    if 'register_org' in keys:   # "register an organization" is not creating an account or joining one
        found = [row for row in found if row[2] not in ('register_account', 'join_org')]
    return [make() for _w, _o, _key, make in found[:MAX_TOPICS]]


# ── laws, policies and government materials ───────────────────────────────────
# Short, well-established facts only. No section numbers and no penalties: for those, the official text is the answer.
LAW_NOTES = [
    ('10742', r'sk\s+reform|10742|sangguniang\s+kabataan|katipunan\s+ng\s+kabataan|\bkk\b|youth|kabataan|leader|pamumuno',
     'RA 10742, Sangguniang Kabataan Reform Act of 2015 (signed 2016): reforms the SK; the Katipunan ng Kabataan covers ages 15-30 and SK officials are 18-24; requires training before taking office; bars close relatives of incumbent elected officials (anti-political dynasty); provides for the CBYDP, ABYIP and Local Youth Development Councils; the SK gets a share (10%) of the barangay general fund.'),
    ('11768', r'11768|sk\s+reform|honorari|sangguniang\s+kabataan',
     'RA 11768 (2022): amends RA 10742 to further strengthen the SK, including honoraria and benefits for SK officials and rules on SK funds.'),
    ('8044', r'8044|nation.?building|national\s+youth\s+commission|\bnyc\b|youth|kabataan',
     'RA 8044, Youth in Nation-Building Act (1995): created the National Youth Commission and sets national policy for youth development; youth means ages 15-30.'),
    ('7160', r'7160|local\s+government|barangay|governance|pamamahala|community|komunidad|ordinance|ordinansa',
     'RA 7160, Local Government Code of 1991: the framework of local governments (province, city, municipality, barangay), their powers, officials, ordinances and people\'s participation.'),
    ('3019', r'3019|graft|corrupt\w*|korup\w*|kurakot|katiwalian|anti.?corruption',
     'RA 3019, Anti-Graft and Corrupt Practices Act (1960): lists corrupt practices of public officers, such as asking for or receiving gifts or benefits in connection with official acts and giving unwarranted advantage, and punishes them.'),
    ('6713', r'6713|code\s+of\s+conduct|ethic\w*|\bsaln\b|public\s+(official|servant)|corrupt\w*|korup\w*|leader|pamumuno',
     'RA 6713, Code of Conduct and Ethical Standards for Public Officials and Employees (1989): public office is a public trust; norms are commitment to public interest, professionalism, justness and sincerity, political neutrality, responsiveness, nationalism and patriotism, commitment to democracy, and simple living; requires the SALN.'),
    ('7080', r'7080|plunder|pandarambong|corrupt\w*|korup\w*',
     'RA 7080, Plunder Law (1991, later amended): punishes a public officer who amasses ill-gotten wealth of at least 50 million pesos through a series of criminal acts.'),
    ('6770', r'6770|ombudsman|corrupt\w*|korup\w*|reklamo\s+sa\s+opisyal',
     'RA 6770, Ombudsman Act of 1989: the Office of the Ombudsman investigates and prosecutes wrongdoing of public officials; complaints about corruption may be filed there.'),
    ('11032', r'11032|9485|red\s*tape|ease\s+of\s+doing|serbisyo|service\s+delivery|fixer',
     'RA 11032, Ease of Doing Business and Efficient Government Service Delivery Act (2018, amending RA 9485): government offices must have a Citizen\'s Charter and act on requests within set periods; fixing is prohibited.'),
    ('12009', r'12009|9184|procurement|bidding|pagbili',
     'Government procurement: RA 9184 (2003) was replaced by RA 12009, the New Government Procurement Act (2024).'),
    ('9418', r'9418|volunt\w*|bolunt\w*|boluntaryo',
     'RA 9418, Volunteer Act of 2007: recognizes and promotes volunteering for national and community development.'),
    ('const', r'constitution|konstitusyon|saligang|public\s+trust|accountab\w*|pananagutan',
     '1987 Constitution: public office is a public trust (Article XI, on accountability of public officers); the State recognizes the vital role of the youth in nation-building (Article II).'),
]
_LAW_NOTES = [(number, re.compile(pattern, re.I), text) for number, pattern, text in LAW_NOTES]

LAW_WORDS = re.compile(
    r'\blaws?\b|\bbatas\b|republic\s+act|\br\.?\s?a\.?\s*(no\.?\s*)?\d{3,5}|executive\s+order|memorandum|\bpolicy\b|policies|patakaran|resource|material|handbook|template|library|aklatan|'
    r'corrupt\w*|korup\w*|kurakot|katiwalian|graft|plunder|ombudsman|\bsaln\b|governance|pamamahala|leadership|pamumuno|constitution|konstitusyon|saligang|'
    r'code\s+of\s+conduct|ethic\w*|procurement|sk\s+reform|local\s+government|nation.?building|(10742|11768|8044|7160|3019|6713|7080|6770|11032|12009|9184|9418)', re.I)

_LAW_NUMBER = re.compile(r'(?<![\d,.])(\d{3,5})(?![\d,.]\d)')
_SYNONYMS = {
    'korupsyon': 'corruption', 'korapsyon': 'corruption', 'kurakot': 'corruption', 'katiwalian': 'corruption', 'corrupt': 'corruption',
    'pamumuno': 'leadership', 'lider': 'leader', 'pamamahala': 'governance', 'komunidad': 'community', 'kabataan': 'youth',
    'batas': 'act', 'kalusugan': 'health', 'edukasyon': 'education', 'pananalapi': 'financial', 'badyet': 'budget',
}
_STOPWORDS = set('about ano anong mga ang yung kung paano meron mayroon dito doon tungkol with that this what which there have from your for the and are '
                 'republic laws resources resource materials material policies government list please about gusto alam'.split())


def asks_about_laws(text):
    return bool(LAW_WORDS.search(text))


def law_notes(text):
    asked = set(_LAW_NUMBER.findall(text))
    exact = [note for number, _p, note in _LAW_NOTES if number in asked]
    if exact:
        return exact[:MAX_LAW_NOTES]
    scored = []
    for order, (_number, pattern, note) in enumerate(_LAW_NOTES):
        hits = {m.group(0).lower() for m in pattern.finditer(text)}
        if hits:
            scored.append((-len(hits), order, note))
    notes = [note for _s, _o, note in sorted(scored)[:MAX_LAW_NOTES]]
    if notes:
        return notes
    # "what laws are there?": the names only
    return ['Laws you have notes on: ' + '; '.join(note.split(':')[0] for _n, _p, note in _LAW_NOTES)]


def library_lines(text):
    """Published materials of the Resources page that match the question."""
    rows = list(queryset('resources', None)
                .values('title', 'description', 'tags', 'category', 'law_number', 'year_enacted'))
    if not rows:
        return []
    numbers = set(_LAW_NUMBER.findall(text))
    words = {_SYNONYMS.get(w, w) for w in re.findall(r'[a-z]{4,}', text.lower()) if w not in _STOPWORDS}
    scored = []
    for r in rows:
        title = r['title'].lower()
        labels = f"{r['tags']} {r['category']}".lower()
        body = (r['description'] or '').lower()
        score = sum(20 for n in numbers if re.search(rf'(?<!\d){n}(?!\d)', f"{r['law_number']} {r['title']}"))
        score += sum(3 if w in title else 2 if w in labels else 1 if w in body else 0 for w in words)
        if score:
            scored.append((score, r))
    scored.sort(key=lambda pair: -pair[0])
    chosen = [r for _s, r in scored[:MAX_LIBRARY]] or [r for r in rows if r['law_number']][:MAX_LIBRARY]
    laws = sum(1 for r in rows if r['law_number'])
    lines = [f'The Resources page (no sign-in needed) has {count_of(len(rows), "published material")}, {laws} of them with a law or issuance number. Closest to the question:']
    for r in chosen:
        number = f"{r['law_number']}: " if r['law_number'] else ''
        year = f" ({r['year_enacted']})" if r['year_enacted'] else ''
        about = ' '.join((r['description'] or '').split())[:140]
        lines.append(f"- {number}{r['title']}{year}{f' - {about}' if about else ''}")
    return lines
