"""Keeps earlier versions of the published records the portal can change or delete.

Each time a tracked record is saved with different public details, or deleted, a copy of those details is added to RecordVersion.
Only the fields listed here are copied: no personal accounts, codes, internal notes or files. The copies are for LYDO (Django
admin); the assistant answers the public from the live records only.
"""
import datetime as dt
from decimal import Decimal

from django.apps import apps
from django.db.models.signals import post_delete, post_save, pre_save

TRACKED = {
    'events.Event': 'title description event_type location meeting_link start_datetime end_datetime capacity is_published is_active requires_approval',
    'events.FeaturedPost': 'title content post_type source date_of_event is_published',
    'recognition.Announcement': 'title content is_published published_at target_roles',
    'programs.YouthProgram': 'title category second_category status barangay description objectives target_beneficiaries start_date end_date location is_published',
    'resources.Scholarship': 'title provider description coverage amount deadline slots requirements eligibility instructions application_url opens_on closes_on accepting_applications is_published',
    'jobs.JobOpportunity': 'title company_or_org location job_type description requirements salary_range application_deadline application_link is_active',
    'youth_orgs.YouthOrganization': 'name classification barangay description status is_active registration_number registration_valid_until',
    'sk_requirements.SKBarangay': 'barangay_name sk_chairperson address facebook_url is_active',
    'compliance.SKComplianceRecord': 'barangay_id category year quarter month status title published_at',
    'resources.Resource': 'title description category law_number year_enacted tags external_url source_url is_published',
    'courses.Course': 'title description category audience is_published is_active',
    'schools.School': 'name school_type address municipality barangay offers_college offers_senior_high offers_tvet is_active',
    'support.FAQ': 'question answer category is_published',
}


def _value(v):
    if isinstance(v, (dt.date, dt.datetime)):
        return v.isoformat()
    if isinstance(v, Decimal):
        return str(v)
    return v


def snapshot(instance):
    fields = TRACKED[instance._meta.label].split()
    return {name: _value(getattr(instance, name)) for name in fields}


def _write(instance, action, data):
    from .models import RecordVersion

    title = data.get('title') or data.get('name') or data.get('barangay_name') or ''
    RecordVersion.objects.create(model_label=instance._meta.label, object_id=instance.pk, action=action, title=str(title)[:255], data=data)


def _has_versions(instance):
    from .models import RecordVersion

    return RecordVersion.objects.filter(model_label=instance._meta.label, object_id=instance.pk).exists()


def before_save(sender, instance, raw=False, **kwargs):
    """A record that existed before this feature has no copy yet: keep how it looks before its first recorded change."""
    if raw or not instance.pk or _has_versions(instance):
        return
    old = sender.objects.filter(pk=instance.pk).first()
    if old is not None:
        _write(old, 'earlier', snapshot(old))


def after_save(sender, instance, created, raw=False, **kwargs):
    from .models import RecordVersion

    if raw:
        return
    instance_now = sender.objects.filter(pk=instance.pk).first() or instance   # as stored, so that types compare equal
    data = snapshot(instance_now)
    last = RecordVersion.objects.filter(model_label=instance._meta.label, object_id=instance.pk).order_by('-id').first()
    if last is None or last.data != data:
        _write(instance_now, 'created' if created else 'updated', data)


def after_delete(sender, instance, **kwargs):
    _write(instance, 'deleted', snapshot(instance))


def connect():
    for label in TRACKED:
        model = apps.get_model(label)
        pre_save.connect(before_save, sender=model, dispatch_uid=f'versions_pre_{label}')
        post_save.connect(after_save, sender=model, dispatch_uid=f'versions_post_{label}')
        post_delete.connect(after_delete, sender=model, dispatch_uid=f'versions_del_{label}')
