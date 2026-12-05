"""Youth organization registration, verification, local registration, NYC endorsement tracking and monitoring.

One workflow on top of the existing YouthOrganization record:

    leader: draft -> submitted/pending review -> (returned for compliance -> resubmitted) -> approved for LOCAL registration
    LYDO:   verifies each document by hand, approves / returns / rejects, issues the local certificate,
            tracks the endorsement to NYC (a separate status), the LYDC nominations, annual reports, renewal and lifecycle.

Nothing here marks an organization as NYC / YORP registered unless an administrator records NYC's own confirmation.
"""
import csv
import io
import os
import textwrap
from datetime import date, timedelta

from django.db import transaction
from django.db.models import Q
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import status as st
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from apps.accounts.permissions import IsAdminRole
from apps.accounts.uploads import check_upload, private_file_response
from apps.notifications.views import create_notification

from .models import (
    ENDORSERS, REGISTRY_DOCUMENTS, OrgDocument, OrgLydcNomination, OrgMemberRecord, OrgOfficerRecord, OrgOpportunity,
    OrgOpportunityRecord, OrgRegistryEvent, OrgRenewal, OrgReport, RegistrySettings, YouthOrganization, ensure_registry_documents,
)
from .serializers import sanitize
from rest_framework.exceptions import ValidationError as DRFValidationError

CENTERS = [
    ('health', 'Health', 'Physical and mental health, nutrition, reproductive health, and healthy lifestyles.'),
    ('education', 'Education', 'Access to quality education, learning programs, and skills development.'),
    ('economic', 'Economic Empowerment', 'Employment, livelihood, entrepreneurship, and financial literacy.'),
    ('social', 'Social Inclusion and Equity', 'Inclusion of youth in vulnerable situations, gender equality, and non-discrimination.'),
    ('peace', 'Peace-building and Security', 'Peace, safety, anti-violence, and conflict prevention among the youth.'),
    ('governance', 'Governance', 'Youth in local governance, policy, and public service.'),
    ('citizenship', 'Active Citizenship', 'Volunteerism, civic engagement, and community participation.'),
    ('environment', 'Environment', 'Environmental protection, climate action, and disaster risk reduction.'),
    ('mobility', 'Global Mobility', 'International exchange, global awareness, and overseas opportunities.'),
    ('agriculture', 'Agriculture', 'Youth in farming, fisheries, and agri-enterprise.'),
]
CENTER_KEYS = [c[0] for c in CENTERS]
CENTER_LABEL = {c[0]: c[1] for c in CENTERS}
AFFILIATIONS = [('community_based', 'Community-based'), ('school_based', 'School-based'), ('faith_based', 'Faith-based')]
DOC_EXTS = {'.pdf', '.jpg', '.jpeg', '.png'}
MAX_DOC = 10 * 1024 * 1024
PENDING_STATES = ('submitted', 'pending_review', 'resubmitted')
EDITABLE = ('draft', 'returned')
ENDED = ('revoked', 'deactivated')     # registrations whose details stay as they were
REGISTRY = ~Q(org_kind='')          # organizations that went through this workflow (older entries are not mixed into its numbers)


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------

def _admin(request):
    return IsAdminRole().has_permission(request, None)


def _fail(field, msg, code=400):
    return Response({field: [msg], 'detail': msg}, status=code)


def _log(org, actor, kind, action_name, frm='', to='', note=''):
    OrgRegistryEvent.objects.create(organization=org, actor=actor if getattr(actor, 'pk', None) else None, kind=kind, action=action_name,
                                    from_value=str(frm or ''), to_value=str(to or ''), note=note or '')


def _audit(request, action_name, org, **details):
    from apps.accounts.models import AuditLog
    from apps.accounts.views import get_client_ip
    AuditLog.objects.create(user=request.user, action=action_name, model_name='YouthOrganization', object_id=org.pk,
                            ip_address=get_client_ip(request), details={'organization': org.name, **details})


def _tell(user, title, message, link='/organizations'):
    if user is None:
        return
    try:
        create_notification(user, title, message, 'system', link=link)
    except Exception:
        pass


def _tell_admins(title, message, link='/admin/yorp'):
    try:
        from django.contrib.auth import get_user_model
        for a in get_user_model().objects.filter(role__in=['lgu_admin', 'super_admin'], is_active=True):
            create_notification(a, title, message, 'system', link=link)
    except Exception:
        pass


def _add_years(d, years):
    try:
        return d.replace(year=d.year + years)
    except ValueError:      # 29 February
        return d.replace(year=d.year + years, day=28)


def _text(data, key, limit=2000):
    return sanitize(str(data.get(key, '') or '').strip())[:limit]


def _date(value):
    if not value:
        return None
    return value if isinstance(value, date) else parse_date(str(value))


def _doc_file(request, field='file'):
    f = request.FILES.get(field)
    if not f:
        raise DRFValidationError({field: ['Please choose a file (PDF, JPG, JPEG or PNG).']})
    check_upload(f, DOC_EXTS, MAX_DOC, field=field)
    return f


# ---------------------------------------------------------------------------
# what is missing
# ---------------------------------------------------------------------------

def profile_blockers(org):
    out = []
    need = [('org_kind', 'Choose whether the organization is a YO or a YSO'), ('name', 'Official organization name'),
            ('date_established', 'Date established'), ('address', 'Organization address'), ('barangay', 'Barangay'),
            ('contact_phone', 'Contact number'), ('contact_email', 'Official email address'), ('contact_person', 'Organization president or head'),
            ('advocacy', 'Primary advocacy'), ('purpose', 'Organization purpose'), ('activities', 'Description of activities'),
            ('classification', 'Organization affiliation (community, school or faith-based)')]
    for field, label in need:
        if not getattr(org, field):
            out.append(label)
    if not org.centers or org.primary_center not in org.centers:
        out.append('Select at least one Center of Participation and mark the primary one')
    return out


def member_blockers(org, minimum=None):
    minimum = minimum or RegistrySettings.get().min_members
    out = []
    people = list(org.member_records.all())
    if len(people) < minimum:
        out.append(f'At least {minimum} active members are required (you have {len(people)})')
    youth_only = org.org_kind == 'yo'
    for m in people:
        if m.age < 15:
            out.append(f'Member {m.name}: members must be at least 15 years old')
        elif youth_only and m.age > 30:
            out.append(f'Member {m.name}: a Youth Organization (YO) has members aged 15 to 30 only; choose YSO if the organization has older members')
        if 15 <= m.age <= 17 and not m.guardian_consent:
            out.append(f'Member {m.name} is a minor: parental or guardian consent is required')
        if m.residency == 'student' and not m.school:
            out.append(f'Member {m.name}: write the school in Lucena City')
    for o in org.officer_records.all():
        if o.age is not None and not o.is_adviser:
            if o.age < 15 or (youth_only and o.age > 30):
                out.append(f'Officer {o.name}: officers of a Youth Organization are aged 15 to 30 (advisers may be older)')
            elif o.age < 18 and not o.guardian_consent:
                out.append(f'Officer {o.name} is a minor: parental or guardian consent is required')
    if not org.officer_records.filter(is_adviser=False).exists():
        out.append('Add the directory of officers (at least one officer)')
    return list(dict.fromkeys(out))


def document_blockers(org, verified=False):
    out = []
    for d in org.documents.all():
        if d.is_optional and not d.file:
            continue
        if not d.file:
            out.append(f'Upload: {d.name}')
        elif d.review_status in ('revision', 'rejected'):
            out.append(f'Replace: {d.name} ({d.get_review_status_display()})')
        elif verified and d.review_status != 'verified':
            out.append(f'Not verified yet: {d.name}')
    return out


def submit_blockers(org):
    return profile_blockers(org) + member_blockers(org) + document_blockers(org)


# ---------------------------------------------------------------------------
# data out
# ---------------------------------------------------------------------------

def doc_dict(d, org):
    return {
        'code': d.code, 'name': d.name, 'hint': d.hint, 'is_optional': d.is_optional, 'has_file': bool(d.file),
        'original_name': d.original_name, 'uploaded_at': d.uploaded_at, 'review_status': d.review_status,
        'review_status_display': d.get_review_status_display(), 'review_note': d.review_note, 'reviewed_at': d.reviewed_at,
        'file_url': f'/api/youth-orgs/registry/{org.pk}/document/{d.code}/file/' if d.file else None,
        'is_image': bool(d.file) and os.path.splitext(d.file.name)[1].lower() in ('.jpg', '.jpeg', '.png'),
    }


def days_left(org):
    if not org.registration_valid_until:
        return None
    return (org.registration_valid_until - timezone.localdate()).days


def renewal_state(org):
    days = days_left(org)
    if days is None or org.app_status != 'approved':
        return 'none'
    if days < 0:
        return 'expired'
    if days <= RegistrySettings.get().reminder_days:
        return 'due'
    return 'valid'


APPLICANT_TYPES = {'general_youth': 'General Youth', 'sk': 'SK Official', 'youth_org_leader': 'Youth Organization Leader'}


def row(org):
    u = org.submitted_by
    return {
        'applicant': (u.full_name or u.email) if u else '', 'applicant_type': (u.youth_type or '') if u else '',
        'applicant_type_display': APPLICANT_TYPES.get(u.youth_type, 'Entered by LYDO') if u and u.youth_type else ('Entered by LYDO' if not u else ''),
        'id': org.pk, 'name': org.name, 'reference_number': org.reference_number, 'org_kind': org.org_kind, 'org_kind_display': org.get_org_kind_display(),
        'classification': org.classification, 'classification_display': org.get_classification_display(),
        'advocacy': org.advocacy, 'primary_center': org.primary_center, 'primary_center_label': CENTER_LABEL.get(org.primary_center, ''),
        'members': org.member_records.count(), 'barangay': org.barangay, 'is_demo': org.is_demo,
        'app_status': org.app_status, 'app_status_display': org.get_app_status_display(), 'submitted_at': org.submitted_at, 'updated_at': org.updated_at,
        'lifecycle': org.lifecycle, 'lifecycle_display': org.get_lifecycle_display(),
        'local_reg_number': org.local_reg_number, 'local_reg_date': org.local_reg_date, 'valid_until': org.registration_valid_until,
        'days_left': days_left(org), 'renewal_state': renewal_state(org),
        'nyc_status': org.nyc_status, 'nyc_status_display': org.get_nyc_status_display(),
        'certificate_number': org.certificate_number, 'nyc_endorsement_ref': org.nyc_endorsement_ref,
    }


def detail(org, request):
    admin = _admin(request)
    ensure_registry_documents(org) if org.org_kind else None
    data = row(org)
    data.update({
        'date_established': org.date_established, 'address': org.address, 'contact_phone': org.contact_phone, 'contact_email': org.contact_email,
        'contact_person': org.contact_person, 'purpose': org.purpose, 'activities': org.activities, 'centers': org.centers,
        'center_labels': [CENTER_LABEL.get(c, c) for c in org.centers], 'admin_notes': org.admin_notes,
        'privacy_consent_at': org.privacy_consent_at, 'accuracy_confirmed_at': org.accuracy_confirmed_at,
        'certificate_number': org.certificate_number, 'description': org.description,
        'documents': [doc_dict(d, org) for d in org.documents.all()],
        'members_list': [{'id': m.id, 'name': m.name, 'age': m.age, 'gender': m.gender, 'barangay': m.barangay, 'residency': m.residency,
                          'school': m.school, 'guardian_consent': m.guardian_consent} for m in org.member_records.all()],
        'officers_list': [{'id': o.id, 'name': o.name, 'position': o.position, 'is_adviser': o.is_adviser, 'age': o.age, 'barangay': o.barangay,
                           'contact': o.contact, 'guardian_consent': o.guardian_consent} for o in org.officer_records.all()],
        'history': [{'id': e.id, 'kind': e.kind, 'action': e.action, 'from_value': e.from_value, 'to_value': e.to_value, 'note': e.note,
                     'at': e.created_at, 'by': (e.actor.full_name or e.actor.email) if e.actor else ''} for e in org.registry_events.select_related('actor')[:80]],
        'blockers': submit_blockers(org),
        'approve_blockers': profile_blockers(org) + member_blockers(org) + document_blockers(org, verified=True),
        'nyc': {'status': org.nyc_status, 'status_display': org.get_nyc_status_display(), 'endorsement_ref': org.nyc_endorsement_ref,
                'endorsed_at': org.nyc_endorsed_at, 'reference': org.nyc_reference, 'registered_at': org.nyc_registered_at, 'remarks': org.nyc_remarks,
                'has_document': bool(org.nyc_document)},
        'is_owner': org.submitted_by_id == request.user.id, 'can_edit': org.app_status in EDITABLE and org.submitted_by_id == request.user.id,
        'can_edit_details': org.submitted_by_id == request.user.id and (org.app_status in EDITABLE or (org.app_status == 'approved' and org.lifecycle not in ENDED)),
        'min_members': RegistrySettings.get().min_members, 'endorser': ENDORSERS.get(org.classification, ''),
    })
    if not admin:
        data.pop('admin_notes', None)
        data.pop('approve_blockers', None)
    return data


# ---------------------------------------------------------------------------
# decisions (also called by the older approve / reject buttons, so there is one rule)
# ---------------------------------------------------------------------------

def next_registry_number(prefix, field):
    year = timezone.localdate().year
    n = YouthOrganization.objects.exclude(**{field: ''}).filter(**{f'{field}__startswith': f'{prefix}-{year}-'}).count() + 1
    while YouthOrganization.objects.filter(**{field: f'{prefix}-{year}-{n:04d}'}).exists():
        n += 1
    return f'{prefix}-{year}-{n:04d}'


def do_approve(org, actor, valid_until=None, note=''):
    """Approve for LOCAL registration. Raises DRFValidationError when something is missing."""
    if org.org_kind:
        ensure_registry_documents(org)
        problems = profile_blockers(org) + member_blockers(org) + document_blockers(org, verified=True)
        if problems:
            raise DRFValidationError({'detail': 'This application is not ready to approve.', 'blockers': problems})
    cfg = RegistrySettings.get()
    today = timezone.localdate()
    was = org.app_status
    with transaction.atomic():
        org.status = 'approved'
        org.app_status = 'approved'
        org.is_active = True
        org.lifecycle = 'active'
        org.registration_category = 'lydo' if org.registration_category != 'nyc' else 'nyc'
        org.admin_notes = note or ''
        if org.org_kind:
            if not org.local_reg_number:
                org.local_reg_number = next_registry_number('DEMO-LR' if org.is_demo else 'LYDO-LR', 'local_reg_number')
            if not org.certificate_number:
                org.certificate_number = next_registry_number('DEMO-CERT' if org.is_demo else 'LYDO-CERT', 'certificate_number')
            org.local_reg_date = org.local_reg_date or today
            org.registration_valid_until = valid_until or org.registration_valid_until or _add_years(today, cfg.validity_years)
            if not org.registration_number:
                org.registration_number = ''      # the YORP number is NYC's; never filled from the local number
        org.save()
        _log(org, actor, 'application', 'approved', was, 'approved', note)
    _tell(org.submitted_by, 'Application approved for local registration',
          f'"{org.name}" was approved for LOCAL registration with the Lucena City LYDO (No. {org.local_reg_number or "to follow"}). This is not NYC / YORP accreditation yet.',
          '/organizations')
    return org


def do_reject(org, actor, note):
    was = org.app_status
    org.status = 'rejected'
    org.app_status = 'rejected'
    org.is_active = False
    org.admin_notes = note
    org.save()
    _log(org, actor, 'application', 'rejected', was, 'rejected', note)
    _tell(org.submitted_by, 'Application not approved', f'"{org.name}" was not approved. Reason: {note}', '/organizations')
    return org


# ---------------------------------------------------------------------------
# certificate
# ---------------------------------------------------------------------------

def certificate_pdf(org, verify_url):
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.utils import ImageReader
    from reportlab.pdfgen import canvas

    cfg = RegistrySettings.get()
    buf = io.BytesIO()
    w, h = landscape(A4)
    c = canvas.Canvas(buf, pagesize=(w, h))
    c.setTitle(f'Local Certificate of Registration - {org.name}')
    navy, gold = colors.HexColor('#0b2a5b'), colors.HexColor('#b8860b')
    c.setStrokeColor(navy)
    c.setLineWidth(4)
    c.rect(24, 24, w - 48, h - 48)
    c.setStrokeColor(gold)
    c.setLineWidth(1.2)
    c.rect(34, 34, w - 68, h - 68)
    c.setFillColor(navy)
    c.setFont('Helvetica', 11)
    c.drawCentredString(w / 2, h - 70, 'Republic of the Philippines')
    c.drawCentredString(w / 2, h - 86, 'City of Lucena')
    c.setFont('Helvetica-Bold', 14)
    c.drawCentredString(w / 2, h - 106, cfg.issuing_office.upper())
    c.setFont('Helvetica-Bold', 30)
    c.drawCentredString(w / 2, h - 160, 'LOCAL CERTIFICATE OF REGISTRATION')
    c.setFillColor(colors.black)
    c.setFont('Helvetica', 12)
    c.drawCentredString(w / 2, h - 195, 'This is to certify that')
    from reportlab.lib.utils import simpleSplit
    maxw = w - 140
    size = 26
    while size > 16 and c.stringWidth(org.name, 'Helvetica-Bold', size) > maxw:
        size -= 1
    lines = [org.name] if c.stringWidth(org.name, 'Helvetica-Bold', size) <= maxw else simpleSplit(org.name, 'Helvetica-Bold', 20, maxw)   # a long name wraps, it is never cut
    size = size if len(lines) == 1 else 20
    c.setFont('Helvetica-Bold', size)
    y = h - 232
    for ln in lines:
        c.drawCentredString(w / 2, y, ln)
        y -= size + 4
    y += size + 4          # y is now the baseline of the last name line
    shift = h - 232 - y
    c.setFont('Helvetica', 12)
    kind = org.get_org_kind_display() or 'Youth Organization'
    c.drawCentredString(w / 2, h - 258 - shift, f'a {kind} based in {org.barangay or "Lucena City"}, Lucena City,')
    c.drawCentredString(w / 2, h - 276 - shift, 'has been duly evaluated and is registered with this Office as a LOCAL youth organization.')
    c.setFont('Helvetica', 11)
    reg_date = org.local_reg_date.strftime('%B %d, %Y') if org.local_reg_date else '-'
    valid = org.registration_valid_until.strftime('%B %d, %Y') if org.registration_valid_until else '-'
    lines_kv = [('Registration No.', org.local_reg_number), ('Certificate ID', org.certificate_number), ('Date of Registration', reg_date), ('Valid Until', valid),
                ('Primary Advocacy', textwrap.shorten(org.advocacy, 70, placeholder='…')), ('Center of Participation', CENTER_LABEL.get(org.primary_center, ''))]
    y = h - 318 - shift
    for k, v in lines_kv:
        c.setFont('Helvetica-Bold', 11)
        c.drawRightString(w / 2 - 10, y, k + ':')
        c.setFont('Helvetica', 11)
        c.drawString(w / 2 + 6, y, v or '-')
        y -= 17
    # signatory block (bottom right), QR (bottom left), and the notice centered underneath: nothing overlaps
    c.setFillColor(colors.black)
    c.setStrokeColor(colors.black)
    c.setLineWidth(0.8)
    c.line(w - 300, 128, w - 80, 128)
    c.setFont('Helvetica-Bold', 11)
    c.drawCentredString(w - 190, 114, cfg.signatory_name or '(Authorized signatory)')
    c.setFont('Helvetica', 9)
    c.drawCentredString(w - 190, 101, cfg.signatory_title or '(Position)')
    c.setFont('Helvetica-Oblique', 8)
    c.setFillColor(colors.HexColor('#444444'))
    c.drawCentredString(w / 2, 70, 'This certificate shows LOCAL registration with the Lucena City LYDO only.')
    c.drawCentredString(w / 2, 59, 'It is not National Youth Commission (NYC) / YORP accreditation.')
    c.setFillColor(colors.black)
    try:
        import qrcode
        img = qrcode.make(verify_url)
        qb = io.BytesIO()
        img.save(qb, format='PNG')
        qb.seek(0)
        c.drawImage(ImageReader(qb), 70, 92, 72, 72)
        c.setFont('Helvetica', 7)
        c.drawString(70, 84, 'Scan to verify this certificate')
    except Exception:
        pass
    if org.is_demo:
        c.saveState()
        c.setFillColor(colors.Color(0.85, 0.1, 0.1, alpha=0.22))
        c.setFont('Helvetica-Bold', 70)
        c.translate(w / 2, h / 2 - 30)
        c.rotate(28)
        c.drawCentredString(0, 0, 'SAMPLE / DEMO ONLY')
        c.restoreState()
    c.showPage()
    c.save()
    return buf.getvalue()


# ---------------------------------------------------------------------------
# the viewset
# ---------------------------------------------------------------------------

class RegistryViewSet(viewsets.ViewSet):
    permission_classes = [IsAuthenticated]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    # ---- shared ----
    def _org(self, request, pk, admin_only=False):
        if admin_only and not _admin(request):
            raise DRFValidationError({'detail': 'Only LYDO administrators can do this.'})
        qs = YouthOrganization.objects.all()
        if not _admin(request):
            qs = qs.filter(submitted_by=request.user)
        return get_object_or_404(qs, pk=pk)

    def _need_admin(self, request):
        if not _admin(request):
            return Response({'detail': 'Only LYDO administrators can do this.'}, status=403)
        return None

    def _scope(self, request, qs):
        scope = request.query_params.get('scope', 'all')
        if scope == 'actual':
            return qs.filter(is_demo=False)
        if scope == 'demo':
            return qs.filter(is_demo=True)
        return qs

    # ---- configuration (leaders and admins) ----
    @action(detail=False, methods=['get'], url_path='config')
    def config(self, request):
        cfg = RegistrySettings.get()
        return Response({
            'centers': [{'key': k, 'label': l, 'description': d} for k, l, d in CENTERS],
            'kinds': [{'key': 'yo', 'label': 'Youth Organization (YO)', 'description': 'Its members and officers are all within the 15 to 30 years old youth age range.'},
                      {'key': 'yso', 'label': 'Youth-Serving Organization (YSO)', 'description': 'It may have members, officers or advisers older than 30, but its main programs, services and objectives are for youth development.'}],
            'affiliations': [{'key': k, 'label': l, 'endorser': ENDORSERS[k]} for k, l in AFFILIATIONS],
            'documents': [{'code': c, 'name': n, 'hint': hnt, 'is_optional': o} for c, n, hnt, o in REGISTRY_DOCUMENTS],
            'min_members': cfg.min_members, 'max_upload_mb': MAX_DOC // (1024 * 1024), 'allowed_types': ['PDF', 'JPG', 'JPEG', 'PNG'],
            'validity_years': cfg.validity_years,
        })

    @action(detail=False, methods=['get'], url_path='mine')
    def mine(self, request):
        qs = YouthOrganization.objects.filter(submitted_by=request.user).exclude(org_kind='')
        return Response([row(o) | {'blockers': submit_blockers(o) if o.app_status in EDITABLE else []} for o in qs.order_by('-created_at')])

    # ---- leader: the draft ----
    @action(detail=False, methods=['post'], url_path='save')
    def save(self, request):
        d = request.data
        org = None
        approved = False
        if d.get('id'):
            org = get_object_or_404(YouthOrganization, pk=d.get('id'), submitted_by=request.user)
            approved = org.app_status == 'approved'     # the leader keeps the details up to date; LYDO is told what changed
            if approved and org.lifecycle in ENDED:
                return _fail('detail', 'This registration was ended by LYDO, so its details can no longer be changed.', 409)
            if not approved and org.app_status not in EDITABLE:
                return _fail('detail', 'This application is with LYDO. You can edit it again once LYDO approves it or returns it to you.', 409)
        else:
            try:
                verified = request.user.id_verification.status == 'approved'
            except Exception:
                verified = False
            if not verified:
                return _fail('detail', 'Identity verification is required to register an organization.', 403)
        name = _text(d, 'name', 200)
        if not name:
            return _fail('name', 'Write the official name of the organization.')
        if YouthOrganization.objects.filter(name__iexact=name).exclude(pk=org.pk if org else None).exists():
            return _fail('name', 'An organization with this name already exists. If it is yours, ask LYDO.')
        # the type and the affiliation are what LYDO approved (documents and certificate rest on them), so they stay
        kind = org.org_kind if approved else d.get('org_kind', '')
        if kind not in ('yo', 'yso'):
            return _fail('org_kind', 'Choose Youth Organization (YO) or Youth-Serving Organization (YSO).')
        affiliation = org.classification if approved else d.get('classification', '')
        if affiliation not in dict(AFFILIATIONS):
            return _fail('classification', 'Choose the affiliation: community-based, school-based or faith-based.')
        centers = [c for c in (d.get('centers') or []) if c in CENTER_KEYS]
        primary = d.get('primary_center', '')
        if primary and primary not in CENTER_KEYS:
            return _fail('primary_center', 'Choose one of the 10 Centers of Participation.')
        if primary and primary not in centers:
            centers.append(primary)
        established = _date(d.get('date_established'))
        if d.get('date_established') and not established:
            return _fail('date_established', 'Use a valid date.')
        if established and established > timezone.localdate():
            return _fail('date_established', 'The date established cannot be in the future.')
        email = _text(d, 'contact_email', 254)
        if email and '@' not in email:
            return _fail('contact_email', 'Write a valid email address.')
        values = dict(
            name=name, org_kind=kind, classification=affiliation, sub_classification='youth_org' if kind == 'yo' else 'youth_serving',
            date_established=established, address=_text(d, 'address', 500), barangay=_text(d, 'barangay', 100), contact_phone=_text(d, 'contact_phone', 20),
            contact_email=email, contact_person=_text(d, 'contact_person', 200), advocacy=_text(d, 'advocacy', None), purpose=_text(d, 'purpose', None),
            activities=_text(d, 'activities', 3000), primary_center=primary, centers=centers,
        )
        if approved:
            return self._save_approved(request, org, values)
        with transaction.atomic():
            if org is None:
                org = YouthOrganization.objects.create(**values, status='pending', app_status='draft', is_active=False, submitted_by=request.user,
                                                       description=values['purpose'])
                _log(org, request.user, 'application', 'draft started', '', 'draft')
                try:    # the leader is the president on the public officer list and the account that manages the organization
                    from . import officers as off
                    off.save_officers(org, off.clean_officers([{'position': 'president', 'custom_title': '', 'name': request.user.full_name or request.user.email, 'is_me': True}], sanitize), request.user)
                except Exception:
                    pass
            else:
                for k, v in values.items():
                    setattr(org, k, v)
                org.description = values['purpose']
                org.save()
            ensure_registry_documents(org)
        return Response(detail(org, request), status=201 if not d.get('id') else 200)

    def _save_approved(self, request, org, values):
        """An approved organization updates its details. It stays approved; nothing required may be emptied, and LYDO is told
        which details changed so it can check them."""
        labels = {'name': 'Name', 'date_established': 'Date established', 'address': 'Address', 'barangay': 'Barangay',
                  'contact_phone': 'Contact number', 'contact_email': 'Email', 'contact_person': 'President or head',
                  'advocacy': 'Primary advocacy', 'purpose': 'Purpose', 'activities': 'Activities',
                  'primary_center': 'Primary center', 'centers': 'Centers of participation'}
        before = {k: getattr(org, k) for k in labels}
        changed = [k for k in labels if before[k] != values[k] and (before[k] or values[k])]
        emptied = [labels[k] for k in changed if before[k] and not values[k]]
        if emptied:
            return _fail('detail', f'These cannot be left empty: {", ".join(emptied)}.')
        if values['centers'] and values['primary_center'] not in values['centers']:
            return _fail('primary_center', 'Mark the primary Center of Participation.')
        if changed:
            with transaction.atomic():
                for k in changed:
                    setattr(org, k, values[k])
                org.save()
                names = ', '.join(labels[k] for k in changed)
                history = '\n'.join(f'{labels[k]}: {str(before[k] or "(blank)")[:150]} -> {str(values[k])[:150]}' for k in changed)
                _log(org, request.user, 'application', 'details updated by the organization', '', '', history)
                _audit(request, 'org_details_updated', org, fields=changed)
            _tell_admins('Organization details updated', f'"{org.name}" ({org.local_reg_number or "approved"}) changed: {names}. Please check them.')
        return Response(detail(org, request))

    @action(detail=True, methods=['put'], url_path='members')
    def members(self, request, pk=None):
        org = self._org(request, pk)
        if org.app_status not in EDITABLE:
            return _fail('detail', 'The application is already with LYDO.', 409)
        rows = request.data.get('members')
        if not isinstance(rows, list) or len(rows) > 500:
            return _fail('members', 'Send the list of members (at most 500).')
        clean = []
        for i, r in enumerate(rows, 1):
            name = _text(r, 'name', 200)
            try:
                age = int(r.get('age'))
            except (TypeError, ValueError):
                return _fail('members', f'Row {i}: write the age as a number.')
            if not name or not (10 <= age <= 100):
                return _fail('members', f'Row {i}: write the full name and a valid age.')
            residency = r.get('residency') if r.get('residency') in ('resident', 'student') else 'resident'
            clean.append(OrgMemberRecord(organization=org, name=name, age=age, gender=_text(r, 'gender', 20), barangay=_text(r, 'barangay', 100),
                                         residency=residency, school=_text(r, 'school', 200), guardian_consent=bool(r.get('guardian_consent'))))
        with transaction.atomic():
            org.member_records.all().delete()
            OrgMemberRecord.objects.bulk_create(clean)
        return Response({'count': len(clean), 'blockers': member_blockers(org)})

    @action(detail=True, methods=['put'], url_path='officers')
    def officers(self, request, pk=None):
        org = self._org(request, pk)
        if org.app_status not in EDITABLE:
            return _fail('detail', 'The application is already with LYDO.', 409)
        rows = request.data.get('officers')
        if not isinstance(rows, list) or len(rows) > 100:
            return _fail('officers', 'Send the list of officers and advisers.')
        clean = []
        for i, r in enumerate(rows, 1):
            name, pos = _text(r, 'name', 200), _text(r, 'position', 100)
            if not name or not pos:
                return _fail('officers', f'Row {i}: write the full name and position.')
            age = r.get('age')
            try:
                age = int(age) if age not in (None, '') else None
            except (TypeError, ValueError):
                return _fail('officers', f'Row {i}: write the age as a number.')
            clean.append(OrgOfficerRecord(organization=org, name=name, position=pos, is_adviser=bool(r.get('is_adviser')), age=age,
                                          barangay=_text(r, 'barangay', 100), contact=_text(r, 'contact', 100), guardian_consent=bool(r.get('guardian_consent'))))
        with transaction.atomic():
            org.officer_records.all().delete()
            OrgOfficerRecord.objects.bulk_create(clean)
        return Response({'count': len(clean), 'blockers': member_blockers(org)})

    # ---- documents ----
    @action(detail=True, methods=['post', 'delete'], url_path=r'document/(?P<code>[a-z_]+)')
    def document(self, request, pk=None, code=None):
        org = self._org(request, pk)
        if org.app_status not in EDITABLE:
            return _fail('detail', 'The application is already with LYDO.', 409)
        ensure_registry_documents(org)
        doc = get_object_or_404(OrgDocument, organization=org, code=code)
        if doc.review_status == 'verified':
            return _fail('detail', 'LYDO already verified this document, so it cannot be replaced.', 409)
        if request.method == 'DELETE':
            if doc.file:
                doc.file.delete(save=False)
            doc.file = None
            doc.original_name = ''
            doc.uploaded_at = None
            doc.review_status = 'pending'
            doc.save()
            return Response(doc_dict(doc, org))
        f = _doc_file(request)
        original = os.path.basename(f.name)[:200]
        if doc.file:
            doc.file.delete(save=False)
        doc.file = f
        doc.original_name = original
        doc.uploaded_at = timezone.now()
        doc.review_status = 'pending'
        doc.save()
        _log(org, request.user, 'document', 'uploaded', '', doc.name)
        return Response(doc_dict(doc, org))

    @action(detail=True, methods=['get'], url_path=r'document/(?P<code>[a-z_]+)/file')
    def document_file(self, request, pk=None, code=None):
        org = self._org(request, pk)      # the leader of THIS organization or LYDO; nobody else
        doc = get_object_or_404(OrgDocument, organization=org, code=code)
        if _admin(request):
            _audit(request, 'org_document_opened', org, document=doc.name)
        return private_file_response(doc.file)

    # ---- submission ----
    @action(detail=True, methods=['post'], url_path='submit')
    def submit(self, request, pk=None):
        org = self._org(request, pk)
        if org.app_status not in EDITABLE:
            return _fail('detail', 'This application was already submitted.', 409)
        if not request.data.get('privacy_consent'):
            return _fail('privacy_consent', 'Please agree to the data privacy notice before submitting.')
        if not request.data.get('accuracy_confirmed'):
            return _fail('accuracy_confirmed', 'Please confirm that the information you submitted is accurate.')
        problems = submit_blockers(org)
        if problems:
            return Response({'detail': 'The application is not complete yet.', 'blockers': problems}, status=400)
        was = org.app_status
        now = timezone.now()
        org.privacy_consent_at = now
        org.accuracy_confirmed_at = now
        if was == 'draft':
            org.app_status = 'pending_review'
            org.submitted_at = now
            if not org.reference_number:
                org.reference_number = f'LYDO-ORG-{now.year}-{org.pk:05d}'
            _log(org, request.user, 'application', 'submitted', 'draft', 'pending_review')
            title, body = 'Application received', f'"{org.name}" was submitted (reference {org.reference_number}) and is awaiting LYDO evaluation.'
        else:
            org.app_status = 'resubmitted'
            _log(org, request.user, 'application', 'resubmitted', 'returned', 'resubmitted')
            title, body = 'Corrections received', f'The corrected documents of "{org.name}" ({org.reference_number}) were sent to LYDO for review.'
        org.save()
        _tell(request.user, title, body)
        _tell_admins('Organization application to review', f'{org.name} ({org.reference_number}) is {"resubmitted" if was != "draft" else "waiting for evaluation"}.')
        return Response(detail(org, request))

    @action(detail=True, methods=['get'], url_path='detail')
    def get_detail(self, request, pk=None):
        return Response(detail(self._org(request, pk), request))

    # ---- admin: dashboard, tables ----
    @action(detail=False, methods=['get'], url_path='stats')
    def stats(self, request):
        denied = self._need_admin(request)
        if denied:
            return denied
        base = self._scope(request, YouthOrganization.objects.filter(REGISTRY))
        sub = base.exclude(app_status='draft')
        today = timezone.localdate()
        reg = base.filter(app_status='approved')
        cfg = RegistrySettings.get()
        window = today + timedelta(days=cfg.reminder_days)
        year = today.year - 1
        owed = reg.filter(lifecycle='active', local_reg_date__year__lte=year)
        done = set(OrgReport.objects.filter(kind='annual', year=year).exclude(status='revision').values_list('organization_id', flat=True))

        def group(field):
            out = {}
            for v in reg.values_list(field, flat=True):
                out[v or '(not set)'] = out.get(v or '(not set)', 0) + 1
            return [{'label': k, 'count': v} for k, v in sorted(out.items(), key=lambda x: -x[1])]

        centers = {}
        for cs in reg.values_list('centers', flat=True):
            for c in cs or []:
                centers[CENTER_LABEL.get(c, c)] = centers.get(CENTER_LABEL.get(c, c), 0) + 1
        reg_ids = set(reg.values_list('pk', flat=True))
        todo = {
            'applications_waiting': sub.filter(app_status__in=PENDING_STATES).count(),
            'under_review': sub.filter(app_status='under_evaluation').count(),
            'renewals_to_decide': OrgRenewal.objects.filter(status='submitted', organization_id__in=reg_ids).count(),
            'reports_to_review': OrgReport.objects.filter(status='submitted', organization_id__in=reg_ids).count(),
            'lydc_to_verify': OrgLydcNomination.objects.filter(verified=False, organization_id__in=reg_ids).count(),
            'renewals_due': reg.filter(registration_valid_until__lte=window).count(),
            'incomplete_reports': owed.exclude(pk__in=done).count(),
            'waiting_for_applicants': sub.filter(app_status='returned').count(),
        }
        def of_kind(kind):
            mine, registered = sub.filter(org_kind=kind), reg.filter(org_kind=kind)
            return {
                'registered': registered.count(),
                'waiting': mine.filter(app_status__in=PENDING_STATES + ('under_evaluation',)).count(),
                'returned': mine.filter(app_status='returned').count(),
                'rejected': mine.filter(app_status='rejected').count(),
                'active': registered.filter(lifecycle='active', registration_valid_until__gte=today).count(),
                'nyc_registered': registered.filter(nyc_status='registered').count(),
                'organizations': [{
                    'id': o.pk, 'name': o.name, 'barangay': o.barangay, 'application': o.get_app_status_display(),
                    'approved': o.app_status == 'approved', 'standing': o.get_lifecycle_display() if o.app_status == 'approved' else '',
                    'registration_number': o.local_reg_number or '', 'valid_until': o.registration_valid_until,
                    'nyc': o.get_nyc_status_display() if o.app_status == 'approved' else '',
                } for o in mine.order_by('name')],
            }

        older = YouthOrganization.objects.exclude(REGISTRY)   # entries made before registration asked for the kind
        if request.query_params.get('scope') == 'actual':
            older = older.filter(is_demo=False)

        return Response({
            'scope': request.query_params.get('scope', 'all'),
            'kinds': {'yo': of_kind('yo'), 'yso': of_kind('yso'), 'unclassified': older.count()},
            'todo': todo,
            'cards': {
                'total': sub.count(), 'pending': sub.filter(app_status__in=PENDING_STATES).count(), 'under_review': sub.filter(app_status='under_evaluation').count(),
                'returned': sub.filter(app_status='returned').count(), 'approved': sub.filter(app_status='approved').count(),
                'rejected': sub.filter(app_status='rejected').count(), 'endorsed': reg.filter(nyc_status__in=['endorsed', 'submitted', 'evaluation', 'registered']).count(),
                'nyc_registered': reg.filter(nyc_status='registered').count(),
                'active': reg.filter(lifecycle='active', registration_valid_until__gte=today).count(), 'suspended': reg.filter(lifecycle='suspended').count(),
                'expired': reg.filter(registration_valid_until__lt=today).count(), 'drafts': base.filter(app_status='draft').count(),
            },
            'analytics': {
                'registered': reg.count(), 'yo': reg.filter(org_kind='yo').count(), 'yso': reg.filter(org_kind='yso').count(),
                'inactive': reg.exclude(lifecycle='active').count(), 'pending_renewal': reg.filter(registration_valid_until__lte=window).count(),
                'incomplete_reports': owed.exclude(pk__in=done).count(), 'report_year': year,
                'by_barangay': group('barangay'), 'by_advocacy': group('advocacy'),
                'by_center': [{'label': k, 'count': v} for k, v in sorted(centers.items(), key=lambda x: -x[1])],
            },
        })

    @action(detail=False, methods=['get'], url_path='applications')
    def applications(self, request):
        denied = self._need_admin(request)
        if denied:
            return denied
        q = request.query_params
        # an approved organization is a Registered Organization now, so it leaves this list; only what still needs a decision (or was rejected) stays
        hidden = ('draft', 'approved') if 'rejected' in (q.get('status') or '') else ('draft', 'approved', 'rejected')   # rejected ones have their own tab
        qs = self._scope(request, YouthOrganization.objects.filter(REGISTRY).exclude(app_status__in=hidden).select_related('submitted_by'))
        if q.get('search'):
            s = q['search'].strip()
            qs = qs.filter(Q(name__icontains=s) | Q(reference_number__icontains=s) | Q(advocacy__icontains=s))
        if q.get('kind') in ('yo', 'yso'):
            qs = qs.filter(org_kind=q['kind'])
        if q.get('applicant_type') in APPLICANT_TYPES:
            qs = qs.filter(submitted_by__youth_type=q['applicant_type'])
        if q.get('status'):
            qs = qs.filter(app_status__in=q['status'].split(','))
        if _date(q.get('date_from')):
            qs = qs.filter(submitted_at__date__gte=_date(q['date_from']))
        if _date(q.get('date_to')):
            qs = qs.filter(submitted_at__date__lte=_date(q['date_to']))
        order = q.get('ordering', '-submitted_at')
        if order.lstrip('-') in ('submitted_at', 'name', 'reference_number', 'app_status', 'org_kind', 'advocacy'):
            qs = qs.order_by(order)
        try:
            size = min(max(int(q.get('page_size', 10)), 1), 100)
            page = max(int(q.get('page', 1)), 1)
        except ValueError:
            size, page = 10, 1
        total = qs.count()
        items = qs[(page - 1) * size: page * size]
        return Response({'count': total, 'page': page, 'page_size': size, 'results': [row(o) for o in items]})

    @action(detail=False, methods=['get'], url_path='registered')
    def registered(self, request):
        denied = self._need_admin(request)
        if denied:
            return denied
        qs = self._scope(request, YouthOrganization.objects.filter(REGISTRY, app_status='approved').select_related('submitted_by'))
        q = request.query_params
        if q.get('search'):
            qs = qs.filter(Q(name__icontains=q['search']) | Q(local_reg_number__icontains=q['search']))
        if q.get('lifecycle'):
            qs = qs.filter(lifecycle=q['lifecycle'])
        if q.get('nyc'):
            qs = qs.filter(nyc_status=q['nyc'])
        year = timezone.localdate().year - 1
        done = set(OrgReport.objects.filter(kind='annual', year=year).exclude(status='revision').values_list('organization_id', flat=True))
        return Response([row(o) | {'annual_report_done': o.pk in done, 'report_year': year, 'barangay': o.barangay,
                                   'report_owed': bool(o.local_reg_date and o.local_reg_date.year <= year)} for o in qs])

    @action(detail=True, methods=['post'], url_path='remind-report')
    def remind_report(self, request, pk=None):
        """LYDO reminds the leader of a registered organization to send the annual accomplishment report."""
        org = self._org(request, pk, admin_only=True)
        if org.app_status != 'approved':
            return _fail('detail', 'Only a registered organization sends reports.', 409)
        year = timezone.localdate().year - 1
        text = (f'LYDO reminds you to submit the annual accomplishment report of "{org.name}" for {year}. '
                'Open Organization Registration, choose your organization, then Reports, and send it there.')
        _tell(org.submitted_by, 'Annual accomplishment report reminder', text, '/yorp-registration')
        _log(org, request.user, 'report', 'report reminder sent', '', year, text)
        return Response({'detail': 'The reminder was sent.', 'has_leader': org.submitted_by_id is not None})

    @action(detail=False, methods=['get'], url_path='export')
    def export(self, request):
        denied = self._need_admin(request)
        if denied:
            return denied
        qs = self._scope(request, YouthOrganization.objects.filter(REGISTRY).exclude(app_status='draft'))
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(['Reference', 'Organization', 'Type', 'Affiliation', 'Advocacy', 'Center', 'Barangay', 'Members', 'Application status', 'Lifecycle',
                    'Local registration no.', 'Valid until', 'NYC status', 'NYC / YORP reference', 'Demo record'])
        def safe(v):    # a spreadsheet must not run a formula that was typed into a name
            v = '' if v is None else str(v)
            return "'" + v if v[:1] in ('=', '+', '-', '@') else v
        for o in qs:
            w.writerow([safe(x) for x in [o.reference_number, o.name, o.get_org_kind_display(), o.get_classification_display(), o.advocacy,
                                           CENTER_LABEL.get(o.primary_center, ''), o.barangay, o.member_records.count(), o.get_app_status_display(),
                                           o.get_lifecycle_display(), o.local_reg_number, o.registration_valid_until or '', o.get_nyc_status_display(),
                                           o.nyc_reference, 'DEMO' if o.is_demo else '']])
        resp = HttpResponse(buf.getvalue(), content_type='text/csv; charset=utf-8')
        resp['Content-Disposition'] = 'attachment; filename="lydo-organizations.csv"'
        return resp

    @action(detail=False, methods=['get'], url_path='lifecycle-records')
    def lifecycle_records(self, request):
        denied = self._need_admin(request)
        if denied:
            return denied
        ev = OrgRegistryEvent.objects.filter(kind='lifecycle').select_related('organization', 'actor')
        if request.query_params.get('scope') == 'actual':
            ev = ev.filter(organization__is_demo=False)
        elif request.query_params.get('scope') == 'demo':
            ev = ev.filter(organization__is_demo=True)
        return Response([{'id': e.id, 'org_id': e.organization_id, 'organization': e.organization.name, 'is_demo': e.organization.is_demo, 'action': e.action,
                          'from': e.from_value, 'to': e.to_value, 'note': e.note, 'at': e.created_at, 'by': (e.actor.full_name or e.actor.email) if e.actor else ''}
                         for e in ev[:300]])

    # ---- admin: review actions ----
    @action(detail=True, methods=['post'], url_path='review-doc')
    def review_doc(self, request, pk=None):
        org = self._org(request, pk, admin_only=True)
        doc = get_object_or_404(OrgDocument, organization=org, code=request.data.get('code', ''))
        new = request.data.get('status')
        if new not in ('pending', 'verified', 'revision', 'rejected'):
            return _fail('status', 'Choose Pending Review, Verified, Needs Revision or Rejected.')
        note = _text(request.data, 'note', 1000)
        if new in ('revision', 'rejected') and not note:
            return _fail('note', 'Write what is wrong with this document so the applicant can fix it.')
        if new == 'verified' and not doc.file:
            return _fail('status', 'There is no file to verify (it is marked missing).')
        old = doc.review_status
        doc.review_status, doc.review_note, doc.reviewed_by, doc.reviewed_at = new, note if new != 'verified' else note, request.user, timezone.now()
        doc.save()
        _log(org, request.user, 'document', f'{doc.name}: {doc.get_review_status_display()}', old, new, note)
        _audit(request, 'org_document_reviewed', org, document=doc.name, result=new)
        if new != 'pending' and old != new or (new in ('revision', 'rejected') and note):
            # the person who registered the organization (a leader, an SK official or a general youth) is told right away, with LYDO's comment
            if new == 'verified':
                _tell(org.submitted_by, 'Document verified', f'LYDO verified "{doc.name}" of "{org.name}".', '/yorp-registration')
            else:
                what = 'needs revision' if new == 'revision' else 'was rejected'
                _tell(org.submitted_by, f'Document {"needs revision" if new == "revision" else "rejected"}',
                      f'LYDO says "{doc.name}" of "{org.name}" {what}: {note} When LYDO finishes reviewing, the application is returned to you so you can upload a corrected file.',
                      '/yorp-registration')
        return Response(doc_dict(doc, org))

    @action(detail=True, methods=['post'], url_path='start-review')
    def start_review(self, request, pk=None):
        org = self._org(request, pk, admin_only=True)
        if org.app_status not in PENDING_STATES:
            return _fail('detail', 'Only a submitted application can be taken for review.', 409)
        was = org.app_status
        org.app_status = 'under_evaluation'
        org.save(update_fields=['app_status', 'updated_at'])
        _log(org, request.user, 'application', 'review started', was, 'under_evaluation')
        _tell(org.submitted_by, 'Your application is under review', f'LYDO started evaluating "{org.name}" ({org.reference_number}).')
        return Response(detail(org, request))

    @action(detail=True, methods=['post'], url_path='reopen')
    def reopen(self, request, pk=None):
        """A rejected application can be reviewed again (new documents, new facts, a mistake): it goes back to Under Evaluation."""
        org = self._org(request, pk, admin_only=True)
        if org.app_status != 'rejected':
            return _fail('detail', 'Only a rejected application can be reopened.', 409)
        org.app_status = 'under_evaluation'
        org.status = 'pending'
        org.is_active = False
        org.save(update_fields=['app_status', 'status', 'is_active', 'updated_at'])
        _log(org, request.user, 'application', 'reopened for review', 'rejected', 'under_evaluation', _text(request.data, 'note', 1000))
        _audit(request, 'org_reopened', org)
        _tell(org.submitted_by, 'Your application is being reviewed again', f'LYDO reopened the application of "{org.name}" ({org.reference_number}) for a new review.', '/yorp-registration')
        return Response(detail(org, request))

    @action(detail=True, methods=['post'], url_path='return')
    def return_for_compliance(self, request, pk=None):
        org = self._org(request, pk, admin_only=True)
        if org.app_status not in PENDING_STATES + ('under_evaluation',):
            return _fail('detail', 'Only an application that is with LYDO can be returned.', 409)
        note = _text(request.data, 'note', 2000)
        if not note:
            return _fail('note', 'Write what the applicant must correct.')
        flagged = org.documents.filter(review_status__in=('revision', 'rejected'))
        for code in request.data.get('codes') or []:       # the administrator may also pick documents here
            d = org.documents.filter(code=code).first()
            if d and d.review_status != 'verified':
                d.review_status, d.review_note, d.reviewed_by, d.reviewed_at = 'revision', d.review_note or note, request.user, timezone.now()
                d.save()
        if not flagged.exists() and not org.documents.filter(review_status='revision').exists() and not request.data.get('codes'):
            return _fail('note', 'Select at least one document that needs correction (mark it Needs Revision).')
        was = org.app_status
        org.app_status = 'returned'
        org.admin_notes = note
        org.save()
        _log(org, request.user, 'application', 'returned for compliance', was, 'returned', note)
        _audit(request, 'org_returned', org, note=note)
        names = ', '.join(org.documents.filter(review_status__in=('revision', 'rejected')).values_list('name', flat=True))
        _tell(org.submitted_by, 'Your application was returned', f'"{org.name}" needs corrections: {note} ({names}). Open it, upload the corrected documents and resubmit.')
        return Response(detail(org, request))

    @action(detail=True, methods=['post'], url_path='approve')
    def approve(self, request, pk=None):
        org = self._org(request, pk, admin_only=True)
        if org.app_status in ('draft',):
            return _fail('detail', 'A draft has not been submitted.', 409)
        valid = _date(request.data.get('valid_until'))
        do_approve(org, request.user, valid, _text(request.data, 'note', 1000))
        _audit(request, 'org_approved', org, note=_text(request.data, 'note', 500))
        return Response(detail(org, request))

    @action(detail=True, methods=['post'], url_path='reject')
    def reject(self, request, pk=None):
        org = self._org(request, pk, admin_only=True)
        note = _text(request.data, 'note', 2000)
        if not note:
            return _fail('note', 'A reason is required to reject an application.')
        do_reject(org, request.user, note)
        _audit(request, 'org_rejected', org, note=note)
        return Response(detail(org, request))

    @action(detail=True, methods=['post'], url_path='validity')
    def validity(self, request, pk=None):
        org = self._org(request, pk, admin_only=True)
        if org.app_status != 'approved':
            return _fail('detail', 'Only an approved organization has a registration period.', 409)
        until = _date(request.data.get('valid_until'))
        if not until:
            return _fail('valid_until', 'Choose the date the registration is valid until.')
        old = org.registration_valid_until
        org.registration_valid_until = until
        org.save(update_fields=['registration_valid_until', 'updated_at'])
        _log(org, request.user, 'registration', 'validity set', old or '', until)
        return Response(detail(org, request))

    @action(detail=True, methods=['get'], url_path='certificate')
    def certificate(self, request, pk=None):
        org = self._org(request, pk)
        if org.app_status != 'approved' or not org.local_reg_number:
            return _fail('detail', 'Only an approved organization gets a certificate of local registration.', 409)
        url = request.build_absolute_uri(f'/api/youth-orgs/registry/verify/{org.certificate_number}/')
        pdf = certificate_pdf(org, url)
        _log(org, request.user, 'registration', 'certificate generated', '', org.certificate_number)
        resp = HttpResponse(pdf, content_type='application/pdf')
        resp['Content-Disposition'] = f'inline; filename="certificate-{org.certificate_number}.pdf"'
        resp['Cache-Control'] = 'private, no-store'
        return resp

    @action(detail=False, methods=['get'], url_path=r'verify/(?P<number>[A-Za-z0-9-]+)', permission_classes=[AllowAny])
    def verify(self, request, number=None):
        """Public check of a certificate number: only what is printed on the certificate, nothing private."""
        org = YouthOrganization.objects.filter(certificate_number=number, app_status='approved').first()
        if not org:
            return Response({'valid': False, 'detail': 'No certificate with this number.'}, status=404)
        return Response({'valid': org.lifecycle == 'active' and (days_left(org) or 0) >= 0, 'organization': org.name, 'registration_number': org.local_reg_number,
                         'valid_until': org.registration_valid_until, 'status': org.get_lifecycle_display(), 'demo': org.is_demo,
                         'note': 'Local registration with the Lucena City LYDO. This is not NYC / YORP accreditation.'})

    # ---- lifecycle ----
    @action(detail=True, methods=['post'], url_path='lifecycle')
    def lifecycle(self, request, pk=None):
        org = self._org(request, pk, admin_only=True)
        if org.app_status != 'approved':
            return _fail('detail', 'Only a registered organization can be suspended, deactivated or restored.', 409)
        act = request.data.get('action')
        target = {'suspend': 'suspended', 'deactivate': 'deactivated', 'revoke': 'revoked', 'inactive': 'inactive', 'restore': 'active'}.get(act)
        if not target:
            return _fail('action', 'Choose suspend, deactivate, revoke, inactive or restore.')
        why = _text(request.data, 'justification', 2000)
        if not why:
            return _fail('justification', 'Write the justification for this action.')
        remarks = _text(request.data, 'remarks', 1000)
        old = org.lifecycle
        if old == target:
            return _fail('detail', 'The organization already has this status.', 409)
        org.lifecycle = target
        org.is_active = target == 'active'
        org.save(update_fields=['lifecycle', 'is_active', 'updated_at'])
        _log(org, request.user, 'lifecycle', act, old, target, f'{why}' + (f' | Remarks: {remarks}' if remarks else ''))
        _audit(request, f'org_{act}', org, justification=why)
        _tell(org.submitted_by, f'Your organization is now {target}' if target != 'active' else 'Your organization was restored',
              f'"{org.name}": {why}', '/organizations')
        return Response(detail(org, request))

    # ---- NYC endorsement tracking (separate from local registration) ----
    @action(detail=True, methods=['post'], url_path='nyc')
    def nyc(self, request, pk=None):
        org = self._org(request, pk, admin_only=True)
        if org.app_status != 'approved' or org.lifecycle != 'active':
            return _fail('detail', 'Only an active, locally registered organization can be endorsed to NYC.', 409)
        d = request.data
        new = d.get('status')
        if new not in dict(YouthOrganization.NYC_CHOICES):
            return _fail('status', 'Choose one of the NYC tracking statuses.')
        endorsed, registered = _date(d.get('endorsed_at')), _date(d.get('registered_at'))
        ref, nyc_ref = _text(d, 'endorsement_ref', 60), _text(d, 'reference', 60)
        if new in ('endorsed', 'submitted', 'evaluation', 'registered') and not (endorsed or org.nyc_endorsed_at):
            return _fail('endorsed_at', 'Write the date of the endorsement.')
        if new == 'registered' and not (nyc_ref and registered):
            return _fail('reference', 'NYC / YORP registered needs the NYC reference number and the date NYC confirmed it. Record this only from NYC\'s own confirmation.')
        old = org.nyc_status
        org.nyc_status = new
        org.nyc_endorsement_ref = ref or org.nyc_endorsement_ref
        org.nyc_endorsed_at = endorsed or org.nyc_endorsed_at
        org.nyc_reference = nyc_ref if new == 'registered' else (nyc_ref or org.nyc_reference)
        org.nyc_registered_at = registered if new == 'registered' else org.nyc_registered_at
        org.nyc_remarks = _text(d, 'remarks', 1000)
        if new == 'registered':
            org.registration_category = 'nyc'
            org.registration_number = nyc_ref
        elif old == 'registered':
            org.registration_category = 'lydo'
            org.registration_number = ''
        org.save()
        _log(org, request.user, 'nyc', 'NYC status', old, new, org.nyc_remarks)
        _audit(request, 'org_nyc_status', org, status=new)
        _tell(org.submitted_by, 'NYC endorsement update', f'"{org.name}": {org.get_nyc_status_display()}.', '/organizations')
        return Response(detail(org, request))

    @action(detail=True, methods=['post', 'get'], url_path='nyc-document')
    def nyc_document(self, request, pk=None):
        org = self._org(request, pk, admin_only=True)
        if request.method == 'GET':
            return private_file_response(org.nyc_document)
        f = _doc_file(request)
        if org.nyc_document:
            org.nyc_document.delete(save=False)
        org.nyc_document = f
        org.save(update_fields=['nyc_document', 'updated_at'])
        _log(org, request.user, 'nyc', 'endorsement document uploaded')
        return Response(detail(org, request))

    # ---- annual reports and updates ----
    @action(detail=True, methods=['get', 'post'], url_path='reports')
    def reports(self, request, pk=None):
        org = self._org(request, pk)
        if request.method == 'GET':
            return Response([report_dict(r, org) for r in org.reports.all()])
        if org.app_status != 'approved' or org.lifecycle != 'active':
            return _fail('detail', 'Only an active registered organization submits reports.', 409)
        d = request.data
        kind = d.get('kind')
        if kind not in ('annual', 'activity', 'financial'):
            return _fail('kind', 'Choose the kind of report.')
        try:
            year = int(d.get('year'))
        except (TypeError, ValueError):
            return _fail('year', 'Write the reporting year.')
        title = _text(d, 'title', 200)
        if not title:
            return _fail('title', 'Write a title for the report.')
        try:
            ben = max(int(d.get('beneficiaries') or 0), 0)
        except ValueError:
            return _fail('beneficiaries', 'Write the number of youth beneficiaries as a number.')
        rep = OrgReport(organization=org, kind=kind, year=year, title=title, activities=_text(d, 'activities', 3000), description=_text(d, 'description', 3000),
                        beneficiaries=ben, accomplishments=_text(d, 'accomplishments', 3000), challenges=_text(d, 'challenges', 3000),
                        amount_note=_text(d, 'amount_note', 200))
        if request.FILES.get('file'):
            f = _doc_file(request)
            rep.file, rep.original_name = f, os.path.basename(f.name)[:200]
        rep.save()
        _log(org, request.user, 'report', f'{rep.get_kind_display()} submitted', '', rep.year, title)
        _tell_admins('Organization report submitted', f'{org.name}: {rep.get_kind_display()} ({rep.year}).')
        return Response(report_dict(rep, org), status=201)

    @action(detail=False, methods=['get'], url_path='all-reports')
    def all_reports(self, request):
        denied = self._need_admin(request)
        if denied:
            return denied
        qs = OrgReport.objects.select_related('organization')
        sc = request.query_params.get('scope')
        qs = qs.filter(organization__is_demo=sc == 'demo') if sc in ('demo', 'actual') else qs
        return Response([report_dict(r, r.organization) | {'organization': r.organization.name, 'org_id': r.organization_id, 'is_demo': r.organization.is_demo} for r in qs[:300]])

    @action(detail=False, methods=['post'], url_path=r'reports/(?P<rid>[0-9]+)/review')
    def review_report(self, request, rid=None):
        denied = self._need_admin(request)
        if denied:
            return denied
        rep = get_object_or_404(OrgReport, pk=rid)
        new = request.data.get('status')
        if new not in ('accepted', 'revision', 'submitted'):
            return _fail('status', 'Choose accepted or needs revision.')
        note = _text(request.data, 'note', 1000)
        if new == 'revision' and not note:
            return _fail('note', 'Write what the organization must correct.')
        rep.status, rep.review_note, rep.reviewed_by, rep.reviewed_at = new, note, request.user, timezone.now()
        rep.save()
        _log(rep.organization, request.user, 'report', f'report {new}', '', rep.year, note)
        _tell(rep.organization.submitted_by, 'Report reviewed', f'Your {rep.get_kind_display().lower()} ({rep.year}) is {rep.get_status_display().lower()}.' + (f' {note}' if note else ''))
        return Response(report_dict(rep, rep.organization))

    @action(detail=True, methods=['get'], url_path=r'report-file/(?P<rid>[0-9]+)')
    def report_file(self, request, pk=None, rid=None):
        org = self._org(request, pk)
        return private_file_response(get_object_or_404(OrgReport, pk=rid, organization=org).file)

    # ---- renewal ----
    @action(detail=True, methods=['post'], url_path='renew')
    def renew(self, request, pk=None):
        org = self._org(request, pk)
        if org.app_status != 'approved':
            return _fail('detail', 'Only a registered organization can renew.', 409)
        if renewal_state(org) not in ('due', 'expired'):
            return _fail('detail', 'Renewal opens when the registration is close to its end.', 409)
        if org.renewals.filter(status='submitted').exists():
            return _fail('detail', 'A renewal is already waiting for LYDO.', 409)
        rn = OrgRenewal(organization=org, note=_text(request.data, 'note', 2000))
        if request.FILES.get('file'):
            f = _doc_file(request)
            rn.file, rn.original_name = f, os.path.basename(f.name)[:200]
        rn.save()
        _log(org, request.user, 'renewal', 'renewal submitted', '', '', rn.note)
        _tell_admins('Renewal to review', f'{org.name} sent its registration renewal.')
        return Response({'id': rn.pk, 'status': rn.status})

    @action(detail=False, methods=['get'], url_path='renewals')
    def renewals(self, request):
        denied = self._need_admin(request)
        if denied:
            return denied
        qs = self._scope(request, YouthOrganization.objects.filter(REGISTRY, app_status='approved')).order_by('registration_valid_until')
        out = []
        for o in qs:
            last = o.renewals.first()
            out.append(row(o) | {'renewal': {'id': last.pk, 'status': last.status, 'status_display': last.get_status_display(), 'note': last.note,
                                             'created_at': last.created_at, 'has_file': bool(last.file)} if last else None})
        return Response(out)

    @action(detail=False, methods=['post'], url_path=r'renewals/(?P<rid>[0-9]+)/decide')
    def decide_renewal(self, request, rid=None):
        denied = self._need_admin(request)
        if denied:
            return denied
        rn = get_object_or_404(OrgRenewal, pk=rid)
        org = rn.organization
        new = request.data.get('status')
        if new not in ('approved', 'returned', 'rejected'):
            return _fail('status', 'Choose renewed, returned or not renewed.')
        note = _text(request.data, 'note', 1000)
        if new != 'approved' and not note:
            return _fail('note', 'Write the reason.')
        rn.status, rn.review_note, rn.decided_at = new, note, timezone.now()
        if new == 'approved':
            base = max(org.registration_valid_until or timezone.localdate(), timezone.localdate())
            rn.new_valid_until = _date(request.data.get('valid_until')) or _add_years(base, RegistrySettings.get().validity_years)
            org.registration_valid_until = rn.new_valid_until
            org.save(update_fields=['registration_valid_until', 'updated_at'])
        rn.save()
        _log(org, request.user, 'renewal', f'renewal {new}', '', rn.new_valid_until or '', note)
        _tell(org.submitted_by, 'Renewal decision', f'Renewal of "{org.name}": {rn.get_status_display()}.' + (f' {note}' if note else ''))
        return Response({'id': rn.pk, 'status': rn.status, 'valid_until': rn.new_valid_until})

    # ---- LYDC ----
    @action(detail=False, methods=['get', 'post'], url_path='lydc')
    def lydc(self, request):
        denied = self._need_admin(request)
        if denied:
            return denied
        if request.method == 'GET':
            qs = OrgLydcNomination.objects.select_related('organization')
            sc = request.query_params.get('scope')
            qs = qs.filter(organization__is_demo=sc == 'demo') if sc in ('demo', 'actual') else qs
            return Response({'nominations': [lydc_dict(n) for n in qs],
                             'registered': [{'id': o.pk, 'name': o.name, 'contact_person': o.contact_person, 'contact_email': o.contact_email,
                                             'contact_phone': o.contact_phone, 'is_demo': o.is_demo}
                                            for o in self._scope(request, YouthOrganization.objects.filter(REGISTRY, app_status='approved', lifecycle='active'))]})
        org = get_object_or_404(YouthOrganization, pk=request.data.get('organization'), app_status='approved')
        name = _text(request.data, 'representative', 200)
        when = _date(request.data.get('nominated_at')) or timezone.localdate()
        if not name:
            return _fail('representative', 'Write the name of the nominated representative.')
        n = OrgLydcNomination.objects.create(organization=org, representative=name, position=_text(request.data, 'position', 100),
                                             contact=_text(request.data, 'contact', 100), nominated_at=when, remarks=_text(request.data, 'remarks', 1000))
        _log(org, request.user, 'lydc', 'representative nominated', '', name)
        return Response(lydc_dict(n), status=201)

    @action(detail=False, methods=['patch', 'delete'], url_path=r'lydc/(?P<nid>[0-9]+)')
    def lydc_one(self, request, nid=None):
        denied = self._need_admin(request)
        if denied:
            return denied
        n = get_object_or_404(OrgLydcNomination, pk=nid)
        if request.method == 'DELETE':
            _log(n.organization, request.user, 'lydc', 'nomination removed', '', n.representative)
            n.delete()
            return Response(status=204)
        d = request.data
        for f in ('verified', 'eligible'):
            if f in d:
                setattr(n, f, bool(d[f]))
        for f, lim in (('participation', 3000), ('remarks', 1000), ('representative', 200), ('position', 100), ('contact', 100)):
            if f in d:
                setattr(n, f, _text(d, f, lim))
        n.save()
        _log(n.organization, request.user, 'lydc', 'nomination updated', '', f'verified={n.verified} eligible={n.eligible}')
        return Response(lydc_dict(n))

    # ---- capacity building ----
    @action(detail=False, methods=['get', 'post'], url_path='opportunities')
    def opportunities(self, request):
        admin = _admin(request)
        if request.method == 'POST':
            if not admin:
                return Response({'detail': 'Only LYDO administrators can do this.'}, status=403)
            return self._save_opportunity(request, OrgOpportunity())
        qs = OrgOpportunity.objects.all()
        if not admin:
            orgs = YouthOrganization.objects.filter(submitted_by=request.user, app_status='approved', lifecycle='active')
            kinds = set(orgs.values_list('org_kind', flat=True))
            centers = {c for cs in orgs.values_list('centers', flat=True) for c in (cs or [])}
            qs = [o for o in qs.filter(is_published=True) if orgs.exists() and (not o.eligible_kind or o.eligible_kind in kinds) and (not o.eligible_center or o.eligible_center in centers)]
        return Response([opp_dict(o) for o in qs])

    @action(detail=False, methods=['patch', 'delete', 'post'], url_path=r'opportunities/(?P<oid>[0-9]+)(?:/(?P<sub>interest|record))?')
    def opportunity_one(self, request, oid=None, sub=None):
        opp = get_object_or_404(OrgOpportunity, pk=oid)
        if sub == 'interest':      # a registered organization says it wants to join; no promise of funding
            org = get_object_or_404(YouthOrganization, pk=request.data.get('organization'), submitted_by=request.user, app_status='approved')
            rec, _ = OrgOpportunityRecord.objects.get_or_create(opportunity=opp, organization=org)
            return Response({'status': rec.status})
        denied = self._need_admin(request)
        if denied:
            return denied
        if sub == 'record':
            org = get_object_or_404(YouthOrganization, pk=request.data.get('organization'))
            rec, _ = OrgOpportunityRecord.objects.get_or_create(opportunity=opp, organization=org)
            rec.status = request.data.get('status') if request.data.get('status') in ('interested', 'participated') else rec.status
            rec.note = _text(request.data, 'note', 300)
            rec.save()
            _log(org, request.user, 'capacity', 'participation recorded', '', opp.title, rec.status)
            return Response(opp_dict(opp))
        if request.method == 'DELETE':
            opp.delete()
            return Response(status=204)
        return self._save_opportunity(request, opp)

    def _save_opportunity(self, request, opp):
        d = request.data
        title = _text(d, 'title', 200) if 'title' in d else opp.title
        if not title:
            return _fail('title', 'Write the title.')
        kind = d.get('kind', opp.kind)
        if kind not in dict(OrgOpportunity.KIND):
            return _fail('kind', 'Choose the kind of opportunity.')
        opp.title, opp.kind = title, kind
        for f, lim in (('description', 3000), ('eligibility', 2000)):
            if f in d:
                setattr(opp, f, _text(d, f, lim))
        if 'eligible_kind' in d:
            opp.eligible_kind = d['eligible_kind'] if d['eligible_kind'] in ('yo', 'yso') else ''
        if 'eligible_center' in d:
            opp.eligible_center = d['eligible_center'] if d['eligible_center'] in CENTER_KEYS else ''
        if 'deadline' in d:
            opp.deadline = _date(d['deadline'])
        if 'is_published' in d:
            opp.is_published = bool(d['is_published'])
        opp.save()
        return Response(opp_dict(opp), status=201 if request.method == 'POST' else 200)

    # ---- policy ----
    @action(detail=False, methods=['get', 'patch'], url_path='settings')
    def policy(self, request):
        denied = self._need_admin(request)
        if denied:
            return denied
        cfg = RegistrySettings.get()
        if request.method == 'PATCH':
            d = request.data
            for f, lo, hi in (('validity_years', 1, 10), ('reminder_days', 1, 365), ('min_members', 1, 100)):
                if f in d:
                    try:
                        v = int(d[f])
                    except (TypeError, ValueError):
                        return _fail(f, 'Write a number.')
                    if not lo <= v <= hi:
                        return _fail(f, f'Use a number from {lo} to {hi}.')
                    setattr(cfg, f, v)
            for f in ('issuing_office', 'signatory_name', 'signatory_title'):
                if f in d:
                    setattr(cfg, f, _text(d, f, 200))
            cfg.save()
        return Response({f: getattr(cfg, f) for f in ('validity_years', 'reminder_days', 'issuing_office', 'signatory_name', 'signatory_title', 'min_members')})


def report_dict(r, org):
    return {'id': r.id, 'kind': r.kind, 'kind_display': r.get_kind_display(), 'year': r.year, 'title': r.title, 'activities': r.activities,
            'description': r.description, 'beneficiaries': r.beneficiaries, 'accomplishments': r.accomplishments, 'challenges': r.challenges,
            'amount_note': r.amount_note, 'status': r.status, 'status_display': r.get_status_display(), 'review_note': r.review_note, 'created_at': r.created_at,
            'file_url': f'/api/youth-orgs/registry/{org.pk}/report-file/{r.id}/' if r.file else None, 'original_name': r.original_name}


def lydc_dict(n):
    o = n.organization
    return {'id': n.id, 'org_id': o.pk, 'organization': o.name, 'is_demo': o.is_demo, 'representative': n.representative, 'position': n.position, 'contact': n.contact,
            'nominated_at': n.nominated_at, 'verified': n.verified, 'eligible': n.eligible, 'participation': n.participation, 'remarks': n.remarks}


def opp_dict(o):
    return {'id': o.id, 'title': o.title, 'kind': o.kind, 'kind_display': o.get_kind_display(), 'description': o.description, 'eligibility': o.eligibility,
            'eligible_kind': o.eligible_kind, 'eligible_center': o.eligible_center, 'deadline': o.deadline, 'is_published': o.is_published,
            'records': [{'org_id': r.organization_id, 'organization': r.organization.name, 'status': r.status, 'note': r.note}
                        for r in o.records.select_related('organization')],
            'note': 'Opportunities are subject to actual program availability and approval. No funding is promised.'}
