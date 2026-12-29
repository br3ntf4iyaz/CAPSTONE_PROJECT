"""What a person's verified ID says about them, to fill in forms such as event registration.

The text comes from the OCR of the ID front, so it can miss or misread things. Only a value that is clearly
there is used; anything else is left to the profile, and the person checks it all before sending.
"""
import re
from datetime import date

from apps.compliance.models import LUCENA_BARANGAYS

_MONTHS = {m: i for i, m in enumerate(
    ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'], start=1)}
# how a date of birth is labelled on Philippine IDs
_BIRTH_LABEL = re.compile(r'BIRTH|KAPANGANAKAN|\bD\.?O\.?B\b')
_DATE = re.compile(
    r'(?P<iso>(19|20)\d\d[-/.]\d{1,2}[-/.]\d{1,2})'
    r'|(?P<us>\d{1,2}[-/.]\d{1,2}[-/.](19|20)\d\d)'
    r'|(?P<mdy>(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\.? ?\d{1,2},? ?(19|20)\d\d)'
    r'|(?P<dmy>\d{1,2} ?(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\.? ?(19|20)\d\d)')


def _to_date(found):
    text = found.group(0)
    numbers = [int(n) for n in re.findall(r'\d+', text)]
    try:
        if found.group('iso'):
            return date(numbers[0], numbers[1], numbers[2])
        if found.group('us'):
            month, day, year = numbers
            if month > 12:          # written day first
                month, day = day, month
            return date(year, month, day)
        month = _MONTHS[re.search('[A-Z]{3}', text).group(0)]
        return date(numbers[1], month, numbers[0])
    except (ValueError, KeyError, IndexError, AttributeError):
        return None


def age_on(born, today=None):
    today = today or date.today()
    return today.year - born.year - ((today.month, today.day) < (born.month, born.day))


def birthdate_from(text):
    """The date written just after a "date of birth" label. Issue and expiry dates are never taken."""
    text = text.upper()
    for label in _BIRTH_LABEL.finditer(text):
        found = _DATE.search(text, label.end(), label.end() + 90)
        born = _to_date(found) if found else None
        if born and 10 <= age_on(born) <= 100:
            return born
    return None


def gender_from(text):
    text = text.upper()
    if re.search(r'\bFEMALE\b', text):
        return 'Female'
    if re.search(r'\bMALE\b', text):
        return 'Male'
    letter = re.search(r'\b(?:SEX|KASARIAN)\b[^A-Z0-9]{0,12}([MF])\b', text)
    return {'M': 'Male', 'F': 'Female'}[letter.group(1)] if letter else ''


def barangay_from(text):
    """A Lucena barangay named in the text (the address printed on the ID, or the one typed with it)."""
    flat = ' ' + re.sub(r'[^A-Z0-9]+', ' ', text.upper()) + ' '
    names = [name for _, name in LUCENA_BARANGAYS]
    for name in sorted(names, key=len, reverse=True):
        short = name.replace(' (Poblacion)', '')
        words = re.sub(r'[^A-Z0-9]+', ' ', short.upper()).strip()
        if f' {words} ' in flat:
            return name
    return ''


def registration_details(user):
    """Name, age, gender and barangay for a form, and which of them were read from the ID."""
    profile = getattr(user, 'profile', None)
    verification = getattr(user, 'id_verification', None)
    approved = bool(verification and verification.status == 'approved')
    text = str(((verification.ocr_result or {}) if approved else {}).get('text') or '')

    from_id = []
    born = birthdate_from(text)
    gender = gender_from(text)
    barangay = barangay_from(text) or barangay_from(verification.address if approved else '')
    if approved:
        from_id.append('full_name')     # the name on the ID was checked against the account before approval
    if born:
        from_id.append('age')
    if gender:
        from_id.append('gender')
    if barangay:
        from_id.append('barangay')

    born = born or getattr(profile, 'birthdate', None)
    saved_barangay = getattr(profile, 'barangay', '') or ''
    saved_gender = getattr(profile, 'gender', '') or ''
    return {
        'full_name': user.full_name,
        'age': age_on(born) if born else None,
        'gender': gender or saved_gender,
        'barangay': barangay or barangay_from(saved_barangay),
        'from_id': from_id,
    }
