"""
Deleting an account for good. Removing the database row alone would leave the ID photos on the disk,
so the files go too: the photos of the ID, the selfie, the proof of address and the profile photo.
"""
from django.db import transaction

PRIVATE_FIELDS = ('id_image', 'id_back_image', 'selfie_image', 'residency_doc')


def _file_names(user):
    """(storage, name) of every file that belongs to the user, collected before the rows are deleted."""
    found = []
    if user.avatar:
        found.append((user.avatar.storage, user.avatar.name))
    verification = getattr(user, 'id_verification', None)
    if verification is not None:
        for field in PRIVATE_FIELDS:
            f = getattr(verification, field)
            if f:
                found.append((f.storage, f.name))
    return found


def delete_user_completely(user) -> int:
    """Deletes the account, everything that belongs to it, and its files. Returns how many files were removed."""
    files = _file_names(user)
    with transaction.atomic():
        user.delete()
    removed = 0
    for storage, name in files:   # only after the database delete worked, so a failure never leaves a user without photos
        try:
            storage.delete(name)
            removed += 1
        except OSError:
            pass
    return removed
