from rest_framework.exceptions import PermissionDenied
from rest_framework_simplejwt.authentication import JWTAuthentication

# What an account holding a temporary password may still do: read who it is, choose a new password, sign out.
ALLOWED_WHILE_TEMPORARY = {('me', 'GET'), ('change-password', 'POST'), ('logout', 'POST')}
# What a suspended account may still do: read who it is and why, ask for a review, sign out.
ALLOWED_WHILE_SUSPENDED = {('me', 'GET'), ('account-status', 'GET'), ('account-status', 'POST'), ('logout', 'POST'),
                           ('change-password', 'POST')}


class PortalJWTAuthentication(JWTAuthentication):
    """The normal token check, plus: a temporary password opens nothing until the owner has replaced it, and a
    suspended account opens nothing but the explanation of its suspension."""

    def authenticate(self, request):
        result = super().authenticate(request)
        if result is None:
            return result
        user = result[0]
        match = request.resolver_match
        asked = (match.url_name if match else None, request.method)
        if user.must_change_password and asked not in ALLOWED_WHILE_TEMPORARY:
            raise PermissionDenied({'detail': 'Please choose your own password first.', 'code': 'password_change_required'})
        if asked not in ALLOWED_WHILE_SUSPENDED:
            from .moderation import suspension_of, until
            suspension = suspension_of(user)
            if suspension:
                raise PermissionDenied({'detail': f'Your account is suspended {until(suspension)}. Reason: {suspension.reason}',
                                        'code': 'account_suspended'})
        return result
