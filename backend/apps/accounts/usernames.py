"""Rules for the optional username a person may sign in with instead of their email address."""
import re

from rest_framework import serializers

from .models import User

# 3 to 30 characters, starting with a letter or number. No "@", so a username can never be mistaken for an email address.
USERNAME_RE = re.compile(r'^[a-z0-9][a-z0-9._-]{2,29}$')
USERNAME_HELP = 'Use 3 to 30 letters, numbers, dots, underscores or hyphens, starting with a letter or number.'


def clean_username(value, instance=None):
    """The username as it is stored, or None when left blank. Raises when it is badly formed or taken."""
    value = (value or '').strip().lower()
    if not value:
        return None
    if not USERNAME_RE.match(value):
        raise serializers.ValidationError(USERNAME_HELP)
    taken = User.objects.filter(username__iexact=value)
    if instance is not None:
        taken = taken.exclude(pk=instance.pk)
    if taken.exists():
        raise serializers.ValidationError('That username is already taken.')
    return value


def find_by_identifier(identifier):
    """The account for what was typed in the sign-in box: an email address (it has an "@") or a username."""
    identifier = (identifier or '').strip()
    if not identifier:
        return None
    field = 'email__iexact' if '@' in identifier else 'username__iexact'
    return User.objects.filter(**{field: identifier}).first()
