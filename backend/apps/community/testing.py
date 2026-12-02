"""Helpers for the tests of the Community Feed: reacting and commenting need an approved identity verification."""
from django.contrib.auth import get_user_model

from apps.verification.models import IDVerification


def approve_id(user):
    IDVerification.objects.update_or_create(user=user, defaults={'id_type': 'national_id', 'status': 'approved'})
    return user


def verified_user(**kwargs):
    user = get_user_model().objects.create_user(**kwargs)
    if kwargs.get('role', 'youth') == 'youth':
        approve_id(user)
    return user
