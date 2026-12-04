from rest_framework.exceptions import PermissionDenied
from rest_framework_simplejwt.authentication import JWTAuthentication

# What an account holding a temporary password may still do: read who it is, choose a new password, sign out.
ALLOWED_WHILE_TEMPORARY = {('me', 'GET'), ('change-password', 'POST'), ('logout', 'POST')}


class PortalJWTAuthentication(JWTAuthentication):
    """The normal token check, plus: a temporary password opens nothing until the owner has replaced it."""

    def authenticate(self, request):
        result = super().authenticate(request)
        if result is None or not result[0].must_change_password:
            return result
        match = request.resolver_match
        if match and (match.url_name, request.method) in ALLOWED_WHILE_TEMPORARY:
            return result
        raise PermissionDenied({
            'detail': 'Please choose your own password first.',
            'code': 'password_change_required',
        })
