"""Every module the assistant and the knowledge API can read, in one place.

A source says who may see its records (the same rule as the page of that module), how to find them and how to describe one.
To add a module: write one Source subclass and list it in SOURCES. Nothing else has to change: the API, the monitoring page and
the assistant's general search pick it up.
"""
import datetime as dt
import re

from django.db.models import Q
from django.utils import timezone

from .record import Record, as_date

ADMINS = ('lgu_admin', 'super_admin')


def is_admin(user):
    return bool(user and user.is_authenticated and getattr(user, 'role', '') in ADMINS)


def signed_in(user):
    return bool(user and user.is_authenticated)


def text_of(value, limit=600):
    t = ' '.join(re.sub(r'<[^>]+>', ' ', str(value or '')).split())
    return t if len(t) <= limit else t[: limit - 1] + '…'


def barangay_label(name):
    return name if name.lower().startswith('barangay') else f'Barangay {name}'


def read_date(text):
    text = (text or '').strip()
    for pattern in ('%Y-%m-%d', '%B %d, %Y', '%b %d, %Y', '%d %B %Y', '%m/%d/%Y'):
        try:
            return dt.datetime.strptime(text, pattern).date()
        except ValueError:
            pass
    return None


class Source:
    key = label = page = ''
    access = 'public'            # public | members | restricted
    model = ''                   # app.Model, for references and version history
    search_fields = ()
    order = ('-pk',)

    def allowed(self, user):
        if self.access == 'public':
            return True
        if self.access == 'members':
            return signed_in(user)
        return is_admin(user)

    def queryset(self, user):
        """The rows this person may see."""
        raise NotImplementedError

    def make(self, obj, user):
        raise NotImplementedError

    def record(self, obj, user, **data):
        return Record(source=self.key, source_label=self.label, access=self.access, id=str(obj.pk), reference=f'{self.model}:{obj.pk}',
                      created_at=getattr(obj, 'created_at', None), updated_at=getattr(obj, 'updated_at', None), **data)

    def records(self, user, tokens=(), filters=None):
        qs = self.queryset(user)
        for token in tokens:   # every word must appear somewhere in the record
            match = Q()
            for name in self.search_fields:
                match |= Q(**{f'{name}__icontains': token})
            qs = qs.filter(match)
        return (self.make(obj, user) for obj in qs.order_by(*self.order)[:1000])

    def get(self, user, record_id):
        if not str(record_id).isdigit():
            return None
        obj = self.queryset(user).filter(pk=int(record_id)).first()
        return self.make(obj, user) if obj else None


# ── SK ───────────────────────────────────────────────────────────────────────

class SKOfficials(Source):
    """Who is in each SK seat now (from the directory) and who was before (from the history). Not one table, so it lists itself."""
    key, label, page, model = 'sk_officials', 'SK Directory', '/sk-directory', 'sk_requirements.SKOfficialTerm'
    POSITIONS = {'chairperson': 'SK Chairperson', 'kagawad': 'SK Kagawad', 'secretary': 'SK Secretary', 'treasurer': 'SK Treasurer'}

    @staticmethod
    def current(barangay):
        """[(position, name, seat id)] now; stand-in names of unfilled seats are not people."""
        from apps.sk_requirements.history import is_real_name

        order = list(SKOfficials.POSITIONS)
        rows = [('chairperson', barangay.sk_chairperson, None)]
        rows += [(m.position, m.name, m.pk) for m in sorted(barangay.members.all(), key=lambda m: (order.index(m.position), m.order, m.id))]
        return [(p, n, i) for p, n, i in rows if is_real_name(n)]

    def queryset(self, user):
        from apps.sk_requirements.models import SKBarangay

        return SKBarangay.objects.filter(is_active=True).prefetch_related('members')

    def _term_record(self, t):
        live = not t.closed
        return Record(
            id=f'term-{t.pk}', source=self.key, source_label=self.label, title=t.name, reference=f'{self.model}:{t.pk}',
            description=f'{t.get_position_display()}, {barangay_label(t.barangay_name)}', category=t.position, barangay=t.barangay_name,
            content={'position': t.get_position_display(), 'name': t.name, 'barangay': t.barangay_name, 'recorded_on': t.recorded_on.isoformat(),
                     'start_date_known': bool(t.start_date)},
            verification_status='lydo_entry' if t.origin == 'manual' else 'directory', status='current' if live else 'previous',
            created_at=t.recorded_on, updated_at=t.updated_at, effective_from=t.start_date or t.recorded_on, effective_to=t.end_date,
            date_basis='effective' if t.start_date else 'recorded', url=self.page)

    def _terms(self):
        from apps.sk_requirements.models import SKOfficialTerm

        return SKOfficialTerm.objects.filter(barangay__is_active=True)

    def records(self, user, tokens=(), filters=None):
        filters = filters or {}
        history = filters.get('history') or filters.get('first') or filters.get('status') == 'previous'
        if history:
            found = [self._term_record(t) for t in self._terms().order_by('barangay_name', 'position', 'id')]
        else:
            terms = list(self._terms().filter(closed=False))
            by_member = {t.seat_member_id: t for t in terms if t.seat_member_id}
            chairs = {t.barangay_id: t for t in terms if not t.seat_member_id and t.position == 'chairperson'}
            found = []
            for b in self.queryset(user):
                for position, name, member_id in self.current(b):
                    t = by_member.get(member_id) if member_id else chairs.get(b.pk)
                    found.append(Record(
                        id=f'seat-{member_id}' if member_id else f'chair-{b.pk}', source=self.key, source_label=self.label, title=name,
                        reference=f'sk_requirements.{"SKMember" if member_id else "SKBarangay"}:{member_id or b.pk}',
                        description=f'{self.POSITIONS[position]}, {barangay_label(b.barangay_name)}', category=position, barangay=b.barangay_name,
                        content={'position': self.POSITIONS[position], 'name': name, 'barangay': b.barangay_name},
                        verification_status='directory', status='current', created_at=t.recorded_on if t else None,
                        updated_at=t.updated_at if t else None, effective_from=t.start_date if t else None,
                        date_basis='effective' if t and t.start_date else 'recorded', url=self.page))
        for token in tokens:
            t = token.lower()
            found = [r for r in found if t in f'{r.title} {r.description}'.lower()]
        return found

    def get(self, user, record_id):
        kind, _, number = str(record_id).partition('-')
        if not number.isdigit():
            return None
        if kind == 'term':
            t = self._terms().filter(pk=int(number)).first()
            return self._term_record(t) if t else None
        return next((r for r in self.records(user) if r.id == str(record_id)), None)


class Barangays(Source):
    key, label, page, model = 'barangays', 'Barangay Directory', '/sk-directory', 'sk_requirements.SKBarangay'
    search_fields, order = ('barangay_name', 'address', 'description'), ('barangay_name',)

    def queryset(self, user):
        from apps.sk_requirements.models import SKBarangay

        return SKBarangay.objects.filter(is_active=True)

    def make(self, b, user):
        return self.record(b, user, title=barangay_label(b.barangay_name), barangay=b.barangay_name, description=text_of(b.description),
                           content={'barangay_hall_address': b.address, 'sk_facebook': b.facebook_url}, verification_status='directory',
                           date_basis='posted', url=self.page)


class Compliance(Source):
    """Published documents are public. A council sees all of its own submissions; LYDO sees all. Internal remarks never."""
    key, label, page, model = 'compliance', 'SK Compliance Monitoring', '/fpdpb', 'compliance.SKComplianceRecord'
    search_fields, order = ('barangay__barangay_name', 'title', 'category'), ('-year', '-pk')

    def queryset(self, user):
        from apps.compliance import sk_compliance as sk
        from apps.compliance.models import SKComplianceRecord

        qs = SKComplianceRecord.objects.select_related('barangay')
        if is_admin(user):
            return qs
        visible = Q(status='published')
        own = sk.own_barangay(user) if signed_in(user) else None
        if own is not None:
            visible |= Q(barangay=own)
        return qs.filter(visible)

    def make(self, r, user):
        from apps.compliance import sk_compliance as sk

        short = sk.CATEGORY_BY_KEY.get(r.category, {}).get('short', r.category)
        period = f' Q{r.quarter}' if r.quarter else f' {sk.MONTH_NAMES[r.month - 1]}' if r.month else ''
        public = r.status == 'published'
        record = self.record(r, user, title=f'{short} {r.year}{period}, {barangay_label(r.barangay.barangay_name)}', category=short,
                             barangay=r.barangay.barangay_name, description=text_of(r.title),
                             content={'year': r.year, 'quarter': r.quarter, 'month': r.month, 'state': sk.STATUS_LABELS.get(r.status, r.status)},
                             publication_status='published' if public else 'unpublished',
                             verification_status='verified' if r.status in sk.COMPLETED else 'unverified', status=r.status,
                             effective_from=dt.date(r.year, 1, 1), effective_to=dt.date(r.period_end_year or r.year, 12, 31),
                             term=str(r.year), url=self.page)
        record.access = 'public' if public else 'restricted'
        return record


# ── organizations ────────────────────────────────────────────────────────────

class Organizations(Source):
    key, label, page, model = 'organizations', 'Youth Organization Directory', '/organizations', 'youth_orgs.YouthOrganization'
    search_fields, order = ('name', 'acronym', 'barangay', 'description', 'advocacy'), ('name',)

    def queryset(self, user):
        from apps.youth_orgs.models import YouthOrganization

        return YouthOrganization.objects.filter(is_active=True, status='approved', is_demo=False).prefetch_related('officers')

    def make(self, o, user):
        from apps.youth_orgs.officers import PUBLIC_POSITIONS, position_label

        officers = [{'position': position_label(x), 'name': x.name} for x in o.officers.all() if x.position in PUBLIC_POSITIONS]
        return self.record(o, user, title=o.name, description=text_of(o.description), barangay=o.barangay, category=o.get_classification_display() if o.classification else '',
                           content={'public_officers': officers, 'accepting_members': o.accepting_members, 'facebook': o.facebook_url},
                           verification_status='verified', status='approved', effective_to=o.registration_valid_until, date_basis='posted',
                           url=f'/organizations?org={o.pk}')


class OrganizationLeaders(Source):
    """Accounts of youth organization leaders whose identity LYDO approved. For LYDO only: no public list of them exists."""
    key, label, page, model = 'org_leaders', 'Verified Youth Organization Leaders', '/admin/users', 'accounts.User'
    access = 'restricted'
    search_fields, order = ('first_name', 'last_name'), ('first_name', 'last_name')

    def queryset(self, user):
        from apps.accounts.models import User

        if not is_admin(user):
            return User.objects.none()
        return User.objects.filter(role='youth', youth_type='youth_org_leader', is_active=True, id_verification__status='approved')

    def make(self, u, user):
        from apps.youth_orgs.models import OrgOfficer
        from apps.youth_orgs.officers import position_label

        held = [f'{position_label(x)}, {x.organization.name}' for x in OrgOfficer.objects.filter(user=u).select_related('organization')]
        return Record(id=str(u.pk), source=self.key, source_label=self.label, reference=f'{self.model}:{u.pk}', access=self.access,
                      title=f'{u.first_name} {u.last_name}'.strip() or f'Account {u.pk}', description='; '.join(held), content={'positions': held},
                      verification_status='verified', status='verified', created_at=getattr(u, 'date_joined', None), date_basis='posted', url=self.page)


# ── activities and opportunities ─────────────────────────────────────────────

class Events(Source):
    key, label, page, model = 'events', 'Events Module', '/events', 'events.Event'
    search_fields, order = ('title', 'description', 'location'), ('start_datetime',)

    def queryset(self, user):
        from apps.events.models import Event

        return Event.objects.filter(is_published=True, is_active=True)

    def make(self, e, user):
        now = timezone.now()
        state = 'completed' if e.end_datetime < now else 'ongoing' if e.start_datetime <= now else 'upcoming'
        return self.record(e, user, title=e.title, description=text_of(e.description), category=e.get_event_type_display(), status=state,
                           content={'venue': e.location, 'online': bool(e.meeting_link), 'starts': timezone.localtime(e.start_datetime).isoformat(),
                                    'ends': timezone.localtime(e.end_datetime).isoformat(), 'needs_approval': e.requires_approval, 'capacity': e.capacity},
                           verification_status='published_by_lydo', effective_from=e.start_datetime, effective_to=e.end_datetime, url=f'/events?event={e.pk}')


class Programs(Source):
    key, label, page, model = 'programs', 'Programs Module', '/programs', 'programs.YouthProgram'
    search_fields, order = ('title', 'description', 'barangay', 'location', 'category', 'second_category'), ('-created_at',)

    def queryset(self, user):
        from apps.programs.models import YouthProgram

        return YouthProgram.objects.filter(is_published=True)

    def make(self, p, user):
        return self.record(p, user, title=p.title, description=text_of(p.description), category=', '.join(p.category_labels), barangay=p.barangay, status=p.status,
                           content={'place': p.location, 'beneficiaries': text_of(p.target_beneficiaries, 200)}, verification_status='published_by_lydo',
                           effective_from=p.start_date, effective_to=p.end_date or p.start_date, date_basis='effective' if p.start_date else 'posted', url=self.page)


class Scholarships(Source):
    key, label, page, model = 'scholarships', 'Scholarships Module', '/scholarships', 'resources.Scholarship'
    search_fields, order = ('title', 'provider', 'description', 'coverage'), ('-is_featured', '-created_at')

    def queryset(self, user):
        from apps.resources.models import Scholarship

        return Scholarship.objects.filter(is_published=True)

    @staticmethod
    def state(s, today):
        """(open | upcoming | closed | expired, last day or None)"""
        closes = s.closes_on or read_date(s.deadline)
        if closes and closes < today:
            return 'expired', closes
        if s.opens_on and s.opens_on > today:
            return 'upcoming', closes
        return ('open' if s.accepting_applications else 'closed'), closes

    def make(self, s, user):
        state, closes = self.state(s, timezone.localdate())
        return self.record(s, user, title=s.title, description=text_of(s.description), category=s.get_category_display(), status=state,
                           content={'provider': s.provider, 'amount': s.amount, 'deadline': s.deadline, 'eligibility': s.eligibility,
                                    'requirements': s.requirements, 'application_url': s.application_url},
                           verification_status='unverified_sample' if s.is_sample else 'published_by_lydo', effective_from=s.opens_on, effective_to=closes,
                           date_basis='effective' if s.opens_on else 'posted', url=self.page)


class Jobs(Source):
    key, label, page, model = 'jobs', 'Job Opportunities Module', '/jobs', 'jobs.JobOpportunity'
    search_fields, order = ('title', 'company_or_org', 'location', 'description', 'industry'), ('-is_featured', '-created_at')

    def queryset(self, user):
        from apps.jobs.models import JobOpportunity

        return JobOpportunity.objects.filter(is_active=True)

    def make(self, j, user):
        open_ = not j.application_deadline or j.application_deadline >= timezone.localdate()
        return self.record(j, user, title=j.title, description=text_of(j.description), category=j.get_job_type_display(), status='open' if open_ else 'expired',
                           content={'employer': j.company_or_org, 'location': j.location, 'requirements': text_of(j.requirements, 400), 'salary': j.salary_range,
                                    'application_url': j.application_link},
                           verification_status='published_by_lydo', effective_to=j.application_deadline, date_basis='posted', url=self.page)


class News(Source):
    key, label, page, model = 'news', 'News', '/news', 'events.FeaturedPost'
    search_fields, order = ('title', 'content', 'source'), ('-created_at',)

    def queryset(self, user):
        from apps.events.models import FeaturedPost

        return FeaturedPost.objects.filter(is_published=True)

    def make(self, p, user):
        return self.record(p, user, title=p.title, description=text_of(p.content), category=p.get_post_type_display(), status='published',
                           content={'publisher': p.source}, verification_status='published_by_lydo', effective_from=p.date_of_event, effective_to=p.date_of_event or as_date(p.created_at),
                           date_basis='effective' if p.date_of_event else 'posted', url=f'/news/{p.pk}')


class Announcements(Source):
    key, label, page, model = 'announcements', 'Announcements', '/dashboard', 'recognition.Announcement'
    access = 'members'
    search_fields, order = ('title', 'content'), ('-created_at',)

    def queryset(self, user):
        from apps.recognition.models import Announcement

        if not signed_in(user):
            return Announcement.objects.none()
        qs = Announcement.objects.filter(is_published=True)
        if is_admin(user):
            return qs
        # filtered in Python: a JSON "contains" lookup is not available on SQLite
        return qs.filter(pk__in=[a.pk for a in qs.only('pk', 'target_roles') if not a.target_roles or user.role in a.target_roles])

    def make(self, a, user):
        posted = a.published_at or a.created_at
        return self.record(a, user, title=a.title, description=text_of(a.content), status='published', verification_status='published_by_lydo',
                           effective_from=posted, effective_to=posted, date_basis='posted')


# ── learning and reference ───────────────────────────────────────────────────

class Courses(Source):
    key, label, page, model = 'courses', 'LYDO Learn', '/learn', 'courses.Course'
    access = 'members'
    search_fields, order = ('title', 'description', 'category'), ('-is_featured', 'title')

    def queryset(self, user):
        from apps.courses.access import restrict_courses
        from apps.courses.models import Course

        if not signed_in(user):
            return Course.objects.none()
        return restrict_courses(Course.objects.filter(is_published=True, is_active=True), user).prefetch_related('modules__lessons')

    def make(self, c, user):
        lessons = [lesson.title for m in c.modules.all() for lesson in m.lessons.all()]
        return self.record(c, user, title=c.title, description=text_of(c.description), category=str(c.category), status='published',
                           content={'lessons': lessons[:20], 'hours': c.duration_hours}, verification_status='published_by_lydo', date_basis='posted', url=f'/lms/{c.pk}')


class Resources(Source):
    key, label, page, model = 'resources', 'Resources Library', '/resources', 'resources.Resource'
    search_fields, order = ('title', 'description', 'tags', 'law_number', 'author'), ('-is_featured', '-created_at')

    def queryset(self, user):
        from apps.resources.models import Resource

        return Resource.objects.filter(is_published=True)

    def make(self, r, user):
        start = dt.date(r.year_enacted, 1, 1) if r.year_enacted and 1900 <= r.year_enacted <= 2100 else None
        return self.record(r, user, title=f'{r.law_number}: {r.title}' if r.law_number else r.title, description=text_of(r.description), category=r.get_category_display(),
                           content={'law_number': r.law_number, 'year_enacted': r.year_enacted, 'author': r.author, 'note': r.status_note,
                                    'source_url': r.source_url or r.external_url},
                           verification_status=r.source_kind or 'not_recorded', effective_from=start, date_basis='effective' if start else 'posted', url=self.page)


class Schools(Source):
    key, label, page, model = 'schools', 'School Finder', '/schools', 'schools.School'
    search_fields, order = ('name', 'acronym', 'municipality', 'barangay', 'description'), ('name',)

    def queryset(self, user):
        from apps.schools.models import School

        return School.objects.filter(is_active=True)

    def make(self, s, user):
        return self.record(s, user, title=s.name, description=text_of(s.description), category=s.get_school_type_display(), barangay=s.barangay,
                           content={'address': s.address, 'municipality': s.municipality, 'college': s.offers_college, 'senior_high': s.offers_senior_high,
                                    'tesda': bool(s.tesda_provider or s.offers_tvet), 'website': s.website}, date_basis='posted', url=self.page)


class FAQs(Source):
    key, label, page, model = 'faqs', 'Need Help (FAQs)', '/help', 'support.FAQ'
    search_fields, order = ('question', 'answer', 'category'), ('order', 'pk')

    def queryset(self, user):
        from apps.support.models import FAQ

        return FAQ.objects.filter(is_published=True)

    def make(self, f, user):
        return self.record(f, user, title=f.question, description=text_of(f.answer), category=f.category, date_basis='posted', url=self.page)


SOURCES = {s.key: s for s in (SKOfficials(), Barangays(), Organizations(), OrganizationLeaders(), Events(), Programs(), Scholarships(), Jobs(),
                              News(), Announcements(), Compliance(), Courses(), Resources(), Schools(), FAQs())}
