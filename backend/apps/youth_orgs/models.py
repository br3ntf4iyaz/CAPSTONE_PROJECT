from django.db import models
from django.conf import settings

from apps.accounts.storage import private_storage


class YouthOrganization(models.Model):
    CLASS_CHOICES = [
        ('school_based', 'School-Based'),
        ('community_based', 'Community-Based'),
        ('faith_based', 'Faith-Based'),
    ]
    SUBCLASS_CHOICES = [
        ('sk_council', 'SK Council'),
        ('youth_org', 'Youth Organization (15-30)'),
        ('youth_serving', 'Youth Serving Organization (Mixed Ages)'),
    ]
    REG_CHOICES = [
        ('lydo', 'Lydo Registered'),
        ('nyc', 'NYC Registered'),
        ('not_registered', 'Not Yet Registered'),
    ]
    STATUS_CHOICES = [
        ('pending', 'Pending Review'),
        ('approved', 'Approved'),
        ('rejected', 'Rejected'),
    ]

    name = models.CharField(max_length=200, unique=True)
    classification = models.CharField(max_length=30, choices=CLASS_CHOICES)
    sub_classification = models.CharField(max_length=30, choices=SUBCLASS_CHOICES)
    registration_category = models.CharField(
        max_length=20, choices=REG_CHOICES, default='not_registered'
    )
    barangay = models.CharField(max_length=100, blank=True)
    description = models.TextField(blank=True)
    contact_person = models.CharField(max_length=200, blank=True)
    contact_email = models.EmailField(blank=True)
    contact_phone = models.CharField(max_length=20, blank=True)
    logo = models.ImageField(upload_to='org_logos/', null=True, blank=True)
    # What the organization shows the public (all optional). Nothing here is private.
    mission = models.TextField(blank=True)
    membership_requirements = models.TextField(blank=True)
    how_to_join = models.TextField(blank=True)
    facebook_url = models.URLField(max_length=300, blank=True)
    accepting_members = models.BooleanField(default=True)  # shown as the recruitment status
    # How this organization takes members: through LYDOP (its own officers review the applications), through its own link
    # (Google Form, Facebook), or only by contacting it directly. LYDO never approves members for an organization.
    MODE_CHOICES = [('in_app', 'Apply here in LYDOP'), ('external', 'Apply through the organization\'s own link'), ('contact', 'Contact the organization')]
    application_mode = models.CharField(max_length=10, choices=MODE_CHOICES, default='in_app')
    external_apply_url = models.URLField(max_length=300, blank=True)
    acronym = models.CharField(max_length=30, blank=True)
    registration_number = models.CharField(max_length=60, blank=True)  # the YORP registration number LYDO or NYC gave
    # where the information about an organization listed by LYDO or by us comes from (a public web page), shown on its profile
    source_url = models.URLField(max_length=400, blank=True)
    # the colour of its card and profile in the directory (empty: follows the kind of organization)
    ACCENT_CHOICES = [('blue', 'Blue'), ('emerald', 'Green'), ('rose', 'Red'), ('amber', 'Yellow'), ('violet', 'Purple'), ('orange', 'Orange'), ('teal', 'Teal'), ('sky', 'Sky blue')]
    accent = models.CharField(max_length=10, choices=ACCENT_CHOICES, blank=True)
    registration_valid_until = models.DateField(null=True, blank=True)
    is_active = models.BooleanField(default=True)
    is_compliant = models.BooleanField(default=False)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending')
    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True, blank=True,
        related_name='submitted_orgs',
    )
    admin_notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    # ---- Registration, verification and monitoring (see registry.py). Blank org_kind = an entry made before this workflow. ----
    KIND_CHOICES = [('yo', 'Youth Organization (YO)'), ('yso', 'Youth-Serving Organization (YSO)')]
    org_kind = models.CharField(max_length=3, choices=KIND_CHOICES, blank=True)
    date_established = models.DateField(null=True, blank=True)
    address = models.TextField(blank=True)                      # private: never shown in the public directory
    advocacy = models.TextField(blank=True)                     # no length limit: the applicant writes it in full
    member_count = models.PositiveIntegerField(null=True, blank=True)  # as declared; the names are in the uploaded masterlist
    purpose = models.TextField(blank=True)
    activities = models.TextField(blank=True)
    primary_center = models.CharField(max_length=30, blank=True)  # one of the 10 Centers of Participation (PYDP)
    centers = models.JSONField(default=list, blank=True)          # every center the organization works in
    is_demo = models.BooleanField(default=False)                 # fictional thesis-demonstration record, never real
    APP_STATUS_CHOICES = [
        ('draft', 'Draft'), ('submitted', 'Submitted'), ('pending_review', 'Pending Review'), ('under_evaluation', 'Under Evaluation'),
        ('returned', 'Returned for Compliance'), ('resubmitted', 'Resubmitted'), ('approved', 'Approved for Local Registration'), ('rejected', 'Rejected'),
    ]
    app_status = models.CharField(max_length=20, choices=APP_STATUS_CHOICES, default='approved')
    reference_number = models.CharField(max_length=40, blank=True, db_index=True)
    submitted_at = models.DateTimeField(null=True, blank=True)
    privacy_consent_at = models.DateTimeField(null=True, blank=True)
    accuracy_confirmed_at = models.DateTimeField(null=True, blank=True)
    LIFECYCLE_CHOICES = [('active', 'Active'), ('suspended', 'Suspended'), ('deactivated', 'Deactivated'), ('revoked', 'Registration revoked'), ('inactive', 'Inactive')]
    lifecycle = models.CharField(max_length=12, choices=LIFECYCLE_CHOICES, default='active')
    local_reg_number = models.CharField(max_length=40, blank=True)   # LYDO LOCAL registration, not NYC
    local_reg_date = models.DateField(null=True, blank=True)
    certificate_number = models.CharField(max_length=40, blank=True)
    NYC_CHOICES = [
        ('not_endorsed', 'Not Yet Endorsed'), ('for_preparation', 'For Endorsement Preparation'), ('endorsed', 'Endorsed to NYC'),
        ('submitted', 'Submitted to NYC'), ('evaluation', 'Under NYC Evaluation'), ('registered', 'NYC Registered / YORP Verified'),
        ('returned', 'Returned by NYC'), ('not_approved', 'Not Approved by NYC'),
    ]
    nyc_status = models.CharField(max_length=15, choices=NYC_CHOICES, default='not_endorsed')
    nyc_endorsement_ref = models.CharField(max_length=60, blank=True)
    nyc_endorsed_at = models.DateField(null=True, blank=True)
    nyc_reference = models.CharField(max_length=60, blank=True)      # given by NYC, only when NYC confirmed it
    nyc_registered_at = models.DateField(null=True, blank=True)
    nyc_remarks = models.TextField(blank=True)
    nyc_document = models.FileField(upload_to='org_nyc/', storage=private_storage, null=True, blank=True)

    class Meta:
        ordering = ['name']
        indexes = [
            models.Index(fields=['classification']),
            models.Index(fields=['sub_classification']),
            models.Index(fields=['registration_category']),
            models.Index(fields=['barangay']),
            models.Index(fields=['is_active', 'is_compliant']),
        ]

    def __str__(self):
        return self.name


class OrgOfficer(models.Model):
    """One officer on the executive board of an organization. Who may see it depends on the position (see officers.py)."""
    organization = models.ForeignKey(YouthOrganization, on_delete=models.CASCADE, related_name='officers')
    position = models.CharField(max_length=20)
    custom_title = models.CharField(max_length=60, blank=True)  # only for the position "Other"
    name = models.CharField(max_length=200)
    # the account of this officer, when it is the leader who registered the organization
    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')

    class Meta:
        ordering = ['id']

    def __str__(self):
        return f'{self.name} ({self.position}) of {self.organization_id}'


class OrgAccomplishment(models.Model):
    organization = models.ForeignKey(
        YouthOrganization,
        on_delete=models.CASCADE,
        related_name='accomplishments',
    )
    title = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    date_achieved = models.DateField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-date_achieved', '-created_at']
        indexes = [
            models.Index(fields=['organization', 'date_achieved']),
        ]

    def __str__(self):
        return f'{self.organization.name} — {self.title}'


class OrgRequirement(models.Model):
    organization = models.ForeignKey(
        YouthOrganization,
        on_delete=models.CASCADE,
        related_name='requirements',
    )
    name = models.CharField(max_length=200)
    is_submitted = models.BooleanField(default=False)
    file = models.FileField(upload_to='org_requirements/', null=True, blank=True)
    submitted_at = models.DateTimeField(null=True, blank=True)
    notes = models.TextField(blank=True)

    class Meta:
        ordering = ['name']
        indexes = [
            models.Index(fields=['organization', 'is_submitted']),
        ]

    def __str__(self):
        status = 'Submitted' if self.is_submitted else 'Pending'
        return f'{self.organization.name} — {self.name} ({status})'


# Documents every organization must submit for YORP registration.
DEFAULT_REQUIREMENTS = [
    'Constitution & By-Laws',
    'List of Officers',
    'Member Roster (at least 10 members)',
    'Recent Activity Report',
]


def ensure_default_requirements(org):
    """Give an organization its standard requirement checklist (idempotent)."""
    have = set(org.requirements.values_list('name', flat=True))
    missing = [n for n in DEFAULT_REQUIREMENTS if n not in have]
    if missing:
        OrgRequirement.objects.bulk_create(
            [OrgRequirement(organization=org, name=n) for n in missing]
        )


class OrgMembershipApplication(models.Model):
    """A signed-in young person asking to join a PUBLIC organization. The organization's submitter or LYDO decides."""
    STATUS_CHOICES = [
        ('pending', 'Pending verification'), ('reviewing', 'Under review'), ('revision', 'Revision required'),
        ('accepted', 'Approved'), ('declined', 'Rejected'), ('revoked', 'Revoked'),
    ]

    organization = models.ForeignKey(YouthOrganization, on_delete=models.CASCADE, related_name='membership_applications')
    applicant = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='org_applications')
    message = models.TextField(blank=True)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default='pending')
    decision_note = models.TextField(blank=True)  # the applicant reads this
    decided_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    decided_at = models.DateTimeField(null=True, blank=True)
    privacy_consent_at = models.DateTimeField(null=True, blank=True)
    # the applicant's details as they were when the application was sent (never documents or ID photos)
    snapshot = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        constraints = [models.UniqueConstraint(fields=['organization', 'applicant'], name='one_application_per_org_and_person')]

    def __str__(self):
        return f'{self.applicant} -> {self.organization.name} ({self.status})'

    @property
    def reference_number(self):
        return f'LYD-M-{self.pk:06d}'


class OrgMembershipEvent(models.Model):
    """Every step of a membership application, kept for good (applied, revision asked, resubmitted, approved, revoked ...)."""
    application = models.ForeignKey(OrgMembershipApplication, on_delete=models.CASCADE, related_name='events')
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    action = models.CharField(max_length=20)
    from_status = models.CharField(max_length=10, blank=True)
    to_status = models.CharField(max_length=10, blank=True)
    note = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at', 'id']


# ---------------------------------------------------------------------------
# Registration workflow: private records collected only to verify an organization
# ---------------------------------------------------------------------------

def _doc_path(instance, filename):
    import os
    import uuid
    return f'org_documents/{instance.organization_id}/{uuid.uuid4().hex}{os.path.splitext(filename)[1].lower()}'


# code, name, what it must contain, optional?
REGISTRY_DOCUMENTS = [
    ('registration_form', 'Accomplished Registration Form and Organization Profile', 'Organization name, date established, contact information, address, advocacy and purpose, classification.', False),
    ('cbl', 'Constitution and By-Laws (CBL)', 'Objectives, membership rules, duties of officers, election procedures, organizational structure, internal policies.', False),
    ('officers', 'Directory of Officers and Advisers', 'Full name, position, age, address or barangay, contact details.', False),
    ('masterlist', 'Masterlist of Members in Good Standing', 'Full name, age, gender, barangay, residency or school in Lucena City, membership verification.', False),
    ('endorsement', 'Endorsement or Certification Letter', '', False),
    ('action_plan', 'Annual Action Plan / Program of Activities', 'Proposed activities, objectives, target beneficiaries, proposed dates, expected outcomes.', False),
    ('sec', 'SEC Registration / Articles of Incorporation', 'Only if the organization is already registered with the Securities and Exchange Commission.', True),
]
ENDORSERS = {
    'community_based': 'a Barangay Captain or the SK Chairperson',
    'school_based': 'the School Head, Dean or Student Affairs Office',
    'faith_based': 'the Priest, Pastor or an authorized Religious Leader',
}


def endorsement_hint(org):
    return f'Issued by {ENDORSERS.get(org.classification, "the proper authority")}.'


def ensure_registry_documents(org):
    have = set(org.documents.values_list('code', flat=True))
    for code, name, hint, optional in REGISTRY_DOCUMENTS:
        if code not in have:
            OrgDocument.objects.create(organization=org, code=code, name=name, hint=endorsement_hint(org) if code == 'endorsement' else hint, is_optional=optional)
    org.documents.filter(code='endorsement').update(hint=endorsement_hint(org))   # follows the affiliation if it was changed


class OrgDocument(models.Model):
    REVIEW_CHOICES = [('pending', 'Pending Review'), ('verified', 'Verified'), ('revision', 'Needs Revision'), ('rejected', 'Rejected')]
    organization = models.ForeignKey(YouthOrganization, on_delete=models.CASCADE, related_name='documents')
    code = models.CharField(max_length=30)
    name = models.CharField(max_length=200)
    hint = models.TextField(blank=True)
    is_optional = models.BooleanField(default=False)
    file = models.FileField(upload_to=_doc_path, storage=private_storage, null=True, blank=True)
    original_name = models.CharField(max_length=200, blank=True)
    uploaded_at = models.DateTimeField(null=True, blank=True)
    review_status = models.CharField(max_length=10, choices=REVIEW_CHOICES, default='pending')
    review_note = models.TextField(blank=True)
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    reviewed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['id']
        unique_together = [('organization', 'code')]


class OrgMemberRecord(models.Model):
    """One person on the masterlist. Private to LYDO and the organization's leader; never public."""
    RESIDENCY = [('resident', 'Resident of Lucena City'), ('student', 'Studying in Lucena City')]
    organization = models.ForeignKey(YouthOrganization, on_delete=models.CASCADE, related_name='member_records')
    name = models.CharField(max_length=200)
    age = models.PositiveSmallIntegerField()
    gender = models.CharField(max_length=20, blank=True)
    barangay = models.CharField(max_length=100, blank=True)
    residency = models.CharField(max_length=10, choices=RESIDENCY, default='resident')
    school = models.CharField(max_length=200, blank=True)
    guardian_consent = models.BooleanField(default=False)   # required while the member is 15-17

    class Meta:
        ordering = ['id']


class OrgOfficerRecord(models.Model):
    """Directory of officers and advisers kept for verification (private)."""
    organization = models.ForeignKey(YouthOrganization, on_delete=models.CASCADE, related_name='officer_records')
    name = models.CharField(max_length=200)
    position = models.CharField(max_length=100)
    is_adviser = models.BooleanField(default=False)
    age = models.PositiveSmallIntegerField(null=True, blank=True)
    barangay = models.CharField(max_length=100, blank=True)
    contact = models.CharField(max_length=100, blank=True)
    guardian_consent = models.BooleanField(default=False)

    class Meta:
        ordering = ['id']


class OrgRegistryEvent(models.Model):
    """History of everything that changed the application, registration or status of an organization. Never deleted."""
    organization = models.ForeignKey(YouthOrganization, on_delete=models.CASCADE, related_name='registry_events')
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    kind = models.CharField(max_length=20)   # application, document, registration, lifecycle, nyc, renewal, report, lydc
    action = models.CharField(max_length=60)
    from_value = models.CharField(max_length=40, blank=True)
    to_value = models.CharField(max_length=40, blank=True)
    note = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at', '-id']


class RegistrySettings(models.Model):
    """One row. The renewal period and the certificate signatory are policy, so LYDO can change them."""
    validity_years = models.PositiveSmallIntegerField(default=3)
    reminder_days = models.PositiveSmallIntegerField(default=60)
    issuing_office = models.CharField(max_length=200, default='Lucena City Local Youth Development Office')
    signatory_name = models.CharField(max_length=120, blank=True)
    signatory_title = models.CharField(max_length=120, blank=True)
    min_members = models.PositiveSmallIntegerField(default=10)

    @classmethod
    def get(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj


class OrgReport(models.Model):
    KIND = [('annual', 'Annual accomplishment report'), ('activity', 'Activity report / project update'), ('financial', 'Financial report')]
    STATUS = [('submitted', 'Submitted'), ('accepted', 'Accepted'), ('revision', 'Needs revision')]
    organization = models.ForeignKey(YouthOrganization, on_delete=models.CASCADE, related_name='reports')
    kind = models.CharField(max_length=10, choices=KIND)
    year = models.PositiveSmallIntegerField()
    title = models.CharField(max_length=200)
    activities = models.TextField(blank=True)
    description = models.TextField(blank=True)
    beneficiaries = models.PositiveIntegerField(default=0)
    accomplishments = models.TextField(blank=True)
    challenges = models.TextField(blank=True)
    amount_note = models.CharField(max_length=200, blank=True)   # financial: a summary only, no bank or account details
    file = models.FileField(upload_to=_doc_path, storage=private_storage, null=True, blank=True)
    original_name = models.CharField(max_length=200, blank=True)
    status = models.CharField(max_length=10, choices=STATUS, default='submitted')
    review_note = models.TextField(blank=True)
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    reviewed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']


class OrgRenewal(models.Model):
    STATUS = [('submitted', 'Renewal submitted'), ('returned', 'Returned'), ('approved', 'Renewed'), ('rejected', 'Not renewed')]
    organization = models.ForeignKey(YouthOrganization, on_delete=models.CASCADE, related_name='renewals')
    status = models.CharField(max_length=10, choices=STATUS, default='submitted')
    note = models.TextField(blank=True)               # what the leader says changed
    file = models.FileField(upload_to=_doc_path, storage=private_storage, null=True, blank=True)
    original_name = models.CharField(max_length=200, blank=True)
    review_note = models.TextField(blank=True)
    new_valid_until = models.DateField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    decided_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']


class OrgLydcNomination(models.Model):
    """A registered organization's representative for the Local Youth Development Council. Registration alone gives no seat or vote."""
    organization = models.ForeignKey(YouthOrganization, on_delete=models.CASCADE, related_name='lydc_nominations')
    representative = models.CharField(max_length=200)
    position = models.CharField(max_length=100, blank=True)
    contact = models.CharField(max_length=100, blank=True)
    nominated_at = models.DateField()
    verified = models.BooleanField(default=False)
    eligible = models.BooleanField(default=False)      # decided by LYDO under the LYDC rules, never automatic
    participation = models.TextField(blank=True)       # meetings and activities attended
    remarks = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-nominated_at', '-id']


class OrgOpportunity(models.Model):
    KIND = [('training', 'Training'), ('seminar', 'Seminar'), ('technical', 'Technical assistance'), ('program', 'Youth development program'),
            ('partnership', 'Partnership opportunity'), ('grant', 'City-level grant opportunity')]
    title = models.CharField(max_length=200)
    kind = models.CharField(max_length=12, choices=KIND)
    description = models.TextField(blank=True)
    eligibility = models.TextField(blank=True)
    eligible_kind = models.CharField(max_length=3, blank=True)       # '' = YO and YSO
    eligible_center = models.CharField(max_length=30, blank=True)    # '' = any center
    deadline = models.DateField(null=True, blank=True)
    is_published = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']


class OrgOpportunityRecord(models.Model):
    opportunity = models.ForeignKey(OrgOpportunity, on_delete=models.CASCADE, related_name='records')
    organization = models.ForeignKey(YouthOrganization, on_delete=models.CASCADE, related_name='opportunity_records')
    status = models.CharField(max_length=12, default='interested')   # interested, participated
    note = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [('opportunity', 'organization')]
