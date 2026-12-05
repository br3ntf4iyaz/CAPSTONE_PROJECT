"""Rules for the optional username a person may sign in with instead of their email address."""
import re
import string

from rest_framework import serializers

from .models import User

# 4 to 8 letters, then one or more special characters, then one or more numbers: juannn@4. Capital letters make no difference.
USERNAME_RE = re.compile(rf'^[a-z]{{4,8}}[{re.escape(string.punctuation)}]+[0-9]+$')
USERNAME_HELP = 'Use 4 to 8 letters, then one or more special characters (like _ or @), then numbers. Example: juannn@4'
MAX_LENGTH = 30


def clean_username(value, instance=None):
    """The username as it is stored, or None when left blank. Raises when it is badly formed or taken."""
    value = (value or '').strip().lower()
    if not value:
        return None
    # a username chosen under an older rule stays valid while it is not being changed
    if instance is not None and value == (instance.username or '').lower():
        return value
    if len(value) > MAX_LENGTH or not USERNAME_RE.fullmatch(value):
        raise serializers.ValidationError(USERNAME_HELP)
    taken = User.objects.filter(username__iexact=value)
    if instance is not None:
        taken = taken.exclude(pk=instance.pk)
    if taken.exists():
        raise serializers.ValidationError('That username is already taken.')
    return value


def find_by_identifier(identifier):
    """The account for what was typed in the sign-in box: an email address or a username."""
    identifier = (identifier or '').strip()
    if not identifier:
        return None
    # with an "@" it is first read as an email; a username may have one too (mjay@13), and can never be a whole address
    if '@' in identifier:
        by_email = User.objects.filter(email__iexact=identifier).first()
        if by_email:
            return by_email
    return User.objects.filter(username__iexact=identifier).first()
