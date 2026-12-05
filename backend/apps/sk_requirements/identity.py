"""Who sent a feedback: read from the sender's own account and from the official records, never from the form.

The result is copied into the feedback when it is sent, so it stays right even if the person later changes their name,
email, barangay, position or organization. `model` looks up a model class, so the migration that fills older feedback
can use the same rules.
"""
import re

from django.apps import apps

ACCOUNT_TYPES = {'sk': 'SK Official', 'youth_org_leader': 'Youth Organization Leader', 'general_youth': 'General Youth'}
SK_POSITIONS = {'kagawad': 'SK Kagawad', 'secretary': 'SK Secretary', 'treasurer': 'SK Treasurer'}


def _words(name):
    return [w for w in re.sub(r'[^a-z0-9ñ ]', ' ', (name or '').lower()).split() if w not in ('hon', 'sk', 'jr', 'sr', 'ii', 'iii')]


def same_person(account_name_parts, record_name):
    """Whether a name written in the official records is this account's: its first and last names are all in it
    (a middle name or initial in the records does not matter)."""
    first, last = (_words(part) for part in account_name_parts)
    record = set(_words(record_name))
    return bool(first and last) and all(w in record for w in first) and all(w in record for w in last)


def officials_of(barangay, model=apps.get_model):
    """The council of a barangay as the records have it: [(key, name, position)]."""
    out = []
    if barangay.sk_chairperson.strip():
        out.append(('chairperson', barangay.sk_chairperson.strip(), 'SK Chairperson'))
    for m in model('sk_requirements', 'SKMember').objects.filter(barangay=barangay).order_by('order', 'id'):
        out.append((str(m.pk), m.name, SK_POSITIONS.get(m.position, m.position)))
    return out


def sk_position(user, barangay_name, model):
    """(position, where it was found): 'records' = the SK Officials records; 'profile' = only what the person wrote."""
    barangay = model('sk_requirements', 'SKBarangay').objects.filter(barangay_name__iexact=barangay_name).first() if barangay_name else None
    if barangay:
        for _key, name, position in officials_of(barangay, model):
            if same_person((user.first_name, user.last_name), name):
                return position, 'records'
    profile = getattr(user, 'profile', None)
    written = (getattr(profile, 'sk_position', '') or '').strip()
    return (written, 'profile') if written else ('', '')


def organization_of(user, model):
    """(organization or None, position, where it was found) for a youth organization leader."""
    from apps.youth_orgs.officers import position_label

    Officer = model('youth_orgs', 'OrgOfficer')
    Organization = model('youth_orgs', 'YouthOrganization')
    mine = Officer.objects.filter(user=user).select_related('organization')
    officer = mine.filter(organization__status='approved').first() or mine.first()
    if officer:
        return officer.organization, position_label(officer), 'records'
    registered = Organization.objects.filter(submitted_by=user)
    organization = registered.filter(status='approved').first() or registered.first()
    if organization:
        for officer in Officer.objects.filter(organization=organization):
            if same_person((user.first_name, user.last_name), officer.name):
                return organization, position_label(officer), 'records'
        return organization, 'Registered the organization', 'records'
    return None, '', ''


def snapshot(user, model=apps.get_model):
    """The sender fields of a feedback, as they are right now."""
    profile = getattr(user, 'profile', None)
    barangay = (getattr(profile, 'barangay', '') or '').strip()
    kind = (user.youth_type or 'general_youth') if user.role == 'youth' else 'staff'
    data = {
        'sender_ref': user.pk,
        'sender_name': f'{user.first_name} {user.last_name}'.strip(),
        'sender_email': user.email,
        'sender_username': getattr(user, 'username', '') or '',
        'sender_type': kind,
        'sender_barangay': barangay,
        'sender_position': '', 'sender_position_source': '', 'sender_organization': '', 'sender_details': {},
    }
    if kind == 'sk':
        data['sender_position'], data['sender_position_source'] = sk_position(user, barangay, model)
    elif kind == 'youth_org_leader':
        organization, position, source = organization_of(user, model)
        if organization:
            data.update(sender_organization=organization.name, sender_position=position, sender_position_source=source)
            data['sender_details'] = {
                'organization_id': organization.pk, 'organization_barangay': organization.barangay,
                'registration_number': organization.registration_number, 'organization_status': organization.status,
            }
        else:
            written = (getattr(profile, 'organization', '') or '').strip()
            data.update(sender_organization=written, sender_position=(getattr(profile, 'job_title', '') or '').strip(),
                        sender_position_source='profile' if written else '')
    return data
