"""What happens when someone other than the owner gives an account a new password."""
import secrets

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError

# No look-alike characters (0/O, 1/l/I): the person has to type it.
_UPPER, _LOWER, _DIGITS, _SYMBOLS = 'ABCDEFGHJKMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789', '!@#$%?*'


def temporary_password(user, length=14):
    """A random password that satisfies the platform's own password rules."""
    pools = (_UPPER, _LOWER, _DIGITS, _SYMBOLS)
    rng = secrets.SystemRandom()
    while True:
        chars = [secrets.choice(pool) for pool in pools]
        chars += [secrets.choice(''.join(pools)) for _ in range(length - len(pools))]
        rng.shuffle(chars)
        password = ''.join(chars)
        try:
            validate_password(password, user)
        except ValidationError:
            continue
        return password


def sign_out_everywhere(user):
    """Refresh tokens stop working, so whoever was signed in with the old password has to sign in again."""
    from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
    for outstanding in OutstandingToken.objects.filter(user=user):
        BlacklistedToken.objects.get_or_create(token=outstanding)
