import logging

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.mail import EmailMultiAlternatives
from django.utils import timezone
from django.contrib.auth.password_validation import validate_password
from rest_framework import generics, permissions, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.views import TokenObtainPairView
from rest_framework_simplejwt.tokens import RefreshToken
from .models import Profile, Skill, Interest, UserSkill, UserInterest, Document, AuditLog, EmailVerificationToken, PasswordResetToken
from .serializers import (
    RegisterSerializer, MeSerializer, ProfileSerializer,
    SkillSerializer, InterestSerializer, DocumentSerializer,
    ChangePasswordSerializer, UserAdminSerializer, AuditLogSerializer,
)
from .permissions import IsAdminRole, IsSuperAdmin
from .throttles import EmailSendThrottle, FriendlyThrottleMixin, LoginThrottle
from .passwords import sign_out_everywhere, temporary_password
from .usernames import find_by_identifier

logger = logging.getLogger(__name__)

from html import escape as html_escape

User = get_user_model()


def get_client_ip(request):
    x_forwarded = request.META.get("HTTP_X_FORWARDED_FOR")
    if x_forwarded:
        return x_forwarded.split(",")[0].strip()
    return request.META.get("REMOTE_ADDR")


# ---------------------------------------------------------------------------
# Email helpers
# ---------------------------------------------------------------------------

def _send_verification_email(user, token):
    """Send a branded verification email to the newly registered user."""
    frontend_url = getattr(settings, 'FRONTEND_URL', 'http://localhost:5173')
    verify_link = f"{frontend_url}/verify-email?token={token.token}"

    subject = "[LYDO] Verify your email address"
    text_body = (
        f"Hi {user.first_name},\n\n"
        f"Thanks for registering on the Local Youth Development Office Platform (LYDOP).\n\n"
        f"Please verify your email address by clicking the link below:\n\n"
        f"{verify_link}\n\n"
        f"This link expires in 24 hours.\n\n"
        f"If you did not register, you can safely ignore this email.\n\n"
        f"— LYDO Team"
    )
    html_body = f"""<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0">
    <tr><td align="center" style="padding:32px 16px;">
      <table width="600" cellpadding="0" cellspacing="0"
             style="max-width:600px;background:#ffffff;border-radius:12px;
                    overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,.08);">
        <tr>
          <td style="background:#0038a8;padding:24px 32px;">
            <p style="margin:0;color:#ffffff;font-size:13px;letter-spacing:.05em;
                      text-transform:uppercase;opacity:.8;">
              Local Youth Development Office
            </p>
            <h1 style="margin:8px 0 0;color:#ffffff;font-size:22px;line-height:1.3;">
              Verify your email address
            </h1>
          </td>
        </tr>
        <tr>
          <td style="padding:32px;color:#334155;font-size:15px;line-height:1.7;">
            <p style="margin:0 0 16px;">Hi <strong>{html_escape(user.first_name)}</strong>,</p>
            <p style="margin:0 0 24px;">
              Thanks for registering on the <strong>Local Youth Development Office Platform (LYDOP)</strong>.
              Click the button below to verify your email address and activate your account.
            </p>
            <p style="text-align:center;margin:0 0 24px;">
              <a href="{verify_link}"
                 style="display:inline-block;background:#0038a8;color:#ffffff;
                        font-weight:700;font-size:15px;padding:14px 32px;
                        border-radius:10px;text-decoration:none;">
                Verify my email
              </a>
            </p>
            <p style="margin:0;color:#64748b;font-size:13px;">
              Or copy this link into your browser:<br>
              <a href="{verify_link}" style="color:#3b82f6;word-break:break-all;">{verify_link}</a>
            </p>
            <p style="margin:20px 0 0;color:#64748b;font-size:13px;">
              This link expires in <strong>24 hours</strong>.
              If you did not register, you can safely ignore this email.
            </p>
          </td>
        </tr>
        <tr>
          <td style="padding:20px 32px;background:#f8fafc;border-top:1px solid #e2e8f0;">
            <p style="margin:0;color:#94a3b8;font-size:12px;">
              You are receiving this because you created an account on the
              <strong>Local Youth Development Office Platform (LYDOP)</strong>.<br>
              Questions? Contact us at
              <a href="mailto:lydolucenacity@gmail.com" style="color:#3b82f6;">lydolucenacity@gmail.com</a>.
            </p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>"""

    from_email = getattr(settings, 'DEFAULT_FROM_EMAIL', settings.EMAIL_HOST_USER)
    msg = EmailMultiAlternatives(
        subject=subject,
        body=text_body,
        from_email=from_email,
        to=[user.email],
    )
    msg.attach_alternative(html_body, "text/html")
    try:
        msg.send()
    except Exception as exc:
        logger.error("Failed to send verification email to %s: %s", user.email, exc)


# ---------------------------------------------------------------------------
# Auth views
# ---------------------------------------------------------------------------

class LoginView(FriendlyThrottleMixin, TokenObtainPairView):
    throttle_classes = [LoginThrottle]

    def post(self, request, *args, **kwargs):
        # The one box takes an email address or a username, both matched regardless of capital letters
        # (mobile keyboards often capitalise the first letter).
        identifier = str(request.data.get("email", "")).strip()
        password = request.data.get("password", "")
        candidate = find_by_identifier(identifier)

        # Say "verify your email" only to someone who already knows the password. Anyone else gets the same
        # answer as for an account that does not exist.
        if candidate and not candidate.is_email_verified and candidate.check_password(str(password)):
            return Response(
                {
                    "detail": "Please verify your email address before logging in. "
                              "Check your inbox for the verification link.",
                    "code": "email_not_verified",
                    "email": candidate.email,
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        serializer = self.get_serializer(data={
            "email": candidate.email if candidate else identifier,
            "password": password,
        })
        try:
            serializer.is_valid(raise_exception=True)
        except TokenError as e:
            raise InvalidToken(e.args[0])

        response = Response(serializer.validated_data, status=status.HTTP_200_OK)
        if candidate:
            user = User.objects.select_related("profile").get(pk=candidate.pk)
            response.data["user"] = MeSerializer(user, context={"request": request}).data
            AuditLog.objects.create(
                action="user_login",
                ip_address=get_client_ip(request),
                details={"email": candidate.email},
            )
        return response


class RegisterView(generics.CreateAPIView):
    serializer_class = RegisterSerializer
    permission_classes = [permissions.AllowAny]

    def create(self, request, *args, **kwargs):
        email = request.data.get("email", "").strip().lower()

        # If the email already exists but is UNVERIFIED, resend the verification
        # email instead of returning a 400 "email already exists" error.
        try:
            existing = User.objects.filter(email__iexact=email).first()
            if existing is None:
                raise User.DoesNotExist
            if not existing.is_email_verified:
                EmailVerificationToken.objects.filter(user=existing).delete()
                token = EmailVerificationToken.objects.create(user=existing)
                _send_verification_email(existing, token)
                return Response(
                    {
                        "detail": "A new verification email has been sent. Please check your inbox.",
                        "email": existing.email,
                    },
                    status=status.HTTP_201_CREATED,
                )
            # Email exists AND is verified → let serializer produce the proper 400
        except User.DoesNotExist:
            pass

        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()  # is_email_verified=False by default

        # Create a verification token and send email
        token = EmailVerificationToken.objects.create(user=user)
        _send_verification_email(user, token)

        return Response(
            {
                "detail": "Registration successful. Please check your email to verify your account.",
                "email": user.email,
            },
            status=status.HTTP_201_CREATED,
        )


class VerifyEmailView(generics.GenericAPIView):
    """GET /auth/verify-email/?token=<uuid>
    Verifies the token, marks the user as verified, returns JWT so they are
    immediately logged in on the frontend.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        token_str = request.query_params.get("token", "").strip()
        if not token_str:
            return Response({"detail": "Token is required."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            token_obj = EmailVerificationToken.objects.select_related("user").get(token=token_str)
        except (EmailVerificationToken.DoesNotExist, ValueError, DjangoValidationError):
            return Response(
                {"detail": "Invalid verification link.", "code": "invalid_token"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if token_obj.is_expired():
            token_obj.delete()
            return Response(
                {"detail": "This verification link has expired. Please request a new one.", "code": "token_expired"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user = token_obj.user
        if not user.is_email_verified:
            user.is_email_verified = True
            user.save(update_fields=["is_email_verified"])

        # Delete the used token
        token_obj.delete()

        # Issue JWT so the frontend can log the user in immediately
        refresh = RefreshToken.for_user(user)
        return Response(
            {
                "detail": "Email verified successfully!",
                "user": MeSerializer(user, context={"request": request}).data,
                "access": str(refresh.access_token),
                "refresh": str(refresh),
            },
            status=status.HTTP_200_OK,
        )


class GoogleAuthView(generics.GenericAPIView):
    """POST /auth/google/
    Accepts { access_token } — the OAuth access token from the implicit flow.
    Calls Google's userinfo endpoint to verify and get the user's profile,
    then creates or retrieves the matching local user and returns a JWT pair.
    """
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        access_token = request.data.get("access_token", "")
        if not access_token:
            return Response({"detail": "Google access token is required."}, status=status.HTTP_400_BAD_REQUEST)

        # Call Google's userinfo endpoint to verify the token and get profile data
        import urllib.parse
        import urllib.request
        import urllib.error
        import json as _json

        # The token must have been issued to OUR app. Otherwise a token that another site
        # obtained from the same Google user could be replayed here to sign in as them.
        expected_aud = getattr(settings, "GOOGLE_CLIENT_ID", "")
        if expected_aud:
            try:
                info_req = urllib.request.Request(
                    "https://oauth2.googleapis.com/tokeninfo",
                    data=urllib.parse.urlencode({"access_token": access_token}).encode(),
                    method="POST",
                )
                with urllib.request.urlopen(info_req, timeout=10) as info_resp:
                    token_info = _json.loads(info_resp.read().decode())
            except Exception as exc:
                logger.warning("Google tokeninfo check failed: %s", exc)
                return Response({"detail": "Invalid Google token. Please try again."}, status=status.HTTP_400_BAD_REQUEST)
            if expected_aud not in (token_info.get("aud"), token_info.get("azp")):
                logger.warning("Google token rejected: audience mismatch")
                return Response({"detail": "Invalid Google token. Please try again."}, status=status.HTTP_400_BAD_REQUEST)
        else:
            logger.warning("GOOGLE_CLIENT_ID is not set: Google tokens are not checked for audience.")

        try:
            req = urllib.request.Request(
                "https://www.googleapis.com/oauth2/v3/userinfo",
                headers={"Authorization": f"Bearer {access_token}"},
            )
            with urllib.request.urlopen(req, timeout=10) as resp:
                id_info = _json.loads(resp.read().decode())
        except urllib.error.HTTPError as exc:
            logger.warning("Google userinfo request failed: %s", exc)
            return Response({"detail": "Invalid Google token. Please try again."}, status=status.HTTP_400_BAD_REQUEST)
        except Exception as exc:
            logger.error("Google userinfo request error: %s", exc)
            return Response({"detail": "Could not verify Google account. Please try again."}, status=status.HTTP_503_SERVICE_UNAVAILABLE)

        email = id_info.get("email", "").lower()
        if not email:
            return Response({"detail": "Could not retrieve email from Google."}, status=status.HTTP_400_BAD_REQUEST)

        if not id_info.get("email_verified", False):
            return Response({"detail": "Google account email is not verified."}, status=status.HTTP_400_BAD_REQUEST)

        first_name = id_info.get("given_name", "").strip()
        last_name  = id_info.get("family_name", "").strip()

        # Get or create the user
        user = User.objects.filter(email__iexact=email).first()
        created = False
        if user is None:
            # A new account is only created after the person actively agrees to the Terms of Use and Privacy Policy.
            if str(request.data.get("accepted_terms", "")).lower() not in ("true", "1"):
                return Response(
                    {"detail": "Please read and agree to the Terms of Use and Privacy Policy to create your account.",
                     "code": "terms_required"},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            from apps.policies.views import current_versions
            user, created = User.objects.get_or_create(
                email=email,
                defaults={
                    "first_name": first_name or email.split("@")[0],
                    "last_name":  last_name or "",
                    "role":       User.Role.YOUTH,
                    "youth_type": User.YouthType.GENERAL,
                    "is_email_verified": True,
                    "policies_accepted_at": timezone.now(),
                    "policies_version": current_versions(),
                },
            )

        if not created:
            # Existing user — ensure they are marked verified & active
            changed = []
            if not user.is_email_verified:
                user.is_email_verified = True
                changed.append("is_email_verified")
            if not user.is_active:
                return Response(
                    {"detail": "Your account has been deactivated. Contact LYDO for assistance."},
                    status=status.HTTP_403_FORBIDDEN,
                )
            # Update name from Google if they had no name set
            if not user.first_name and first_name:
                user.first_name = first_name
                changed.append("first_name")
            if not user.last_name and last_name:
                user.last_name = last_name
                changed.append("last_name")
            if changed:
                user.save(update_fields=changed)
            # Also clean up any pending verification token
            EmailVerificationToken.objects.filter(user=user).delete()

        AuditLog.objects.create(
            action="google_login" if not created else "google_register",
            ip_address=get_client_ip(request),
            details={"email": email},
        )

        refresh = RefreshToken.for_user(user)
        return Response(
            {
                "user": MeSerializer(user, context={"request": request}).data,
                "access": str(refresh.access_token),
                "refresh": str(refresh),
                "created": created,
            },
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class ResendVerificationView(FriendlyThrottleMixin, generics.GenericAPIView):
    """POST /auth/resend-verification/
    Accepts { email } and sends a fresh verification email if the user exists
    and has not yet verified.
    """
    permission_classes = [permissions.AllowAny]
    throttle_classes = [EmailSendThrottle]

    def post(self, request):
        email = request.data.get("email", "").strip().lower()
        if not email:
            return Response({"detail": "Email is required."}, status=status.HTTP_400_BAD_REQUEST)

        # Always return 200 to avoid leaking whether the email exists
        try:
            user = User.objects.filter(email__iexact=email).first()
            if user is None:
                raise User.DoesNotExist
            if not user.is_email_verified:
                # Delete any existing token and issue a fresh one
                EmailVerificationToken.objects.filter(user=user).delete()
                token = EmailVerificationToken.objects.create(user=user)
                _send_verification_email(user, token)
        except User.DoesNotExist:
            pass

        return Response(
            {"detail": "If that email is registered and unverified, a new link has been sent."},
            status=status.HTTP_200_OK,
        )


# ---------------------------------------------------------------------------
# Password reset
# ---------------------------------------------------------------------------

def _send_password_reset_email(user, token):
    """Send a branded password-reset email."""
    frontend_url = getattr(settings, 'FRONTEND_URL', 'http://localhost:5173')
    reset_link = f"{frontend_url}/reset-password?token={token.token}"

    subject = "[LYDO] Reset your password"
    text_body = (
        f"Hi {user.first_name},\n\n"
        f"We received a request to reset your password on the Local Youth Development Office Platform (LYDOP).\n\n"
        f"Click the link below to choose a new password:\n\n"
        f"{reset_link}\n\n"
        f"This link expires in 1 hour.\n\n"
        f"If you did not request a password reset, you can safely ignore this email.\n\n"
        f"— LYDO Team"
    )
    html_body = f"""<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0">
    <tr><td align="center" style="padding:32px 16px;">
      <table width="600" cellpadding="0" cellspacing="0"
             style="max-width:600px;background:#ffffff;border-radius:12px;
                    overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,.08);">
        <tr>
          <td style="background:#0038a8;padding:24px 32px;">
            <p style="margin:0;color:#ffffff;font-size:13px;letter-spacing:.05em;
                      text-transform:uppercase;opacity:.8;">
              Local Youth Development Office
            </p>
            <h1 style="margin:8px 0 0;color:#ffffff;font-size:22px;line-height:1.3;">
              Reset your password
            </h1>
          </td>
        </tr>
        <tr>
          <td style="padding:32px;color:#334155;font-size:15px;line-height:1.7;">
            <p style="margin:0 0 16px;">Hi <strong>{html_escape(user.first_name)}</strong>,</p>
            <p style="margin:0 0 24px;">
              We received a request to reset your password on the
              <strong>Local Youth Development Office Platform (LYDOP)</strong>.
              Click the button below to choose a new password.
            </p>
            <p style="text-align:center;margin:0 0 24px;">
              <a href="{reset_link}"
                 style="display:inline-block;background:#0038a8;color:#ffffff;
                        font-weight:700;font-size:15px;padding:14px 32px;
                        border-radius:10px;text-decoration:none;">
                Reset my password
              </a>
            </p>
            <p style="margin:0;color:#64748b;font-size:13px;">
              Or copy this link into your browser:<br>
              <a href="{reset_link}" style="color:#3b82f6;word-break:break-all;">{reset_link}</a>
            </p>
            <p style="margin:20px 0 0;color:#64748b;font-size:13px;">
              This link expires in <strong>1 hour</strong>.
              If you did not request a password reset, you can safely ignore this email.
            </p>
          </td>
        </tr>
        <tr>
          <td style="padding:20px 32px;background:#f8fafc;border-top:1px solid #e2e8f0;">
            <p style="margin:0;color:#94a3b8;font-size:12px;">
              You are receiving this because a password reset was requested for your account on the
              <strong>Local Youth Development Office Platform (LYDOP)</strong>.<br>
              Questions? Contact us at
              <a href="mailto:lydolucenacity@gmail.com" style="color:#3b82f6;">lydolucenacity@gmail.com</a>.
            </p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>"""

    from_email = getattr(settings, 'DEFAULT_FROM_EMAIL', settings.EMAIL_HOST_USER)
    msg = EmailMultiAlternatives(
        subject=subject,
        body=text_body,
        from_email=from_email,
        to=[user.email],
    )
    msg.attach_alternative(html_body, "text/html")
    try:
        msg.send()
    except Exception as exc:
        logger.error("Failed to send password reset email to %s: %s", user.email, exc)
        return False
    return True


class ForgotPasswordView(FriendlyThrottleMixin, generics.GenericAPIView):
    """POST /auth/forgot-password/
    Accepts { email }. Always returns 200 to avoid leaking whether the email exists.
    Sends a reset link if the account exists and is active.
    """
    permission_classes = [permissions.AllowAny]
    throttle_classes = [EmailSendThrottle]

    def post(self, request):
        email = request.data.get("email", "").strip().lower()
        if not email:
            return Response({"detail": "Email is required."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            user = User.objects.filter(email__iexact=email, is_active=True).first()
            if user is None:
                raise User.DoesNotExist
            PasswordResetToken.objects.filter(user=user).delete()
            token = PasswordResetToken.objects.create(user=user)
            _send_password_reset_email(user, token)
        except User.DoesNotExist:
            pass

        return Response(
            {"detail": "If that email is registered, a password reset link has been sent."},
            status=status.HTTP_200_OK,
        )


class ResetPasswordView(generics.GenericAPIView):
    """POST /auth/reset-password/
    Accepts { token, password, password2 }. Validates token, sets new password.
    """
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        token_str = str(request.data.get("token", "")).strip()
        password = request.data.get("password", "")
        password2 = request.data.get("password2", "")

        if not token_str:
            return Response({"detail": "Token is required."}, status=status.HTTP_400_BAD_REQUEST)
        if not password or not password2:
            return Response({"detail": "Password is required."}, status=status.HTTP_400_BAD_REQUEST)
        if password != password2:
            return Response({"detail": "Passwords do not match."}, status=status.HTTP_400_BAD_REQUEST)
        if len(password) < 8:
            return Response({"detail": "Password must be at least 8 characters."}, status=status.HTTP_400_BAD_REQUEST)
        if len(password) > 128:
            return Response({"detail": "Password must be 128 characters or fewer."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            token_obj = PasswordResetToken.objects.select_related("user").get(token=token_str)
        except (PasswordResetToken.DoesNotExist, ValueError, DjangoValidationError):
            return Response(
                {"detail": "Invalid or expired reset link.", "code": "invalid_token"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if token_obj.is_expired():
            token_obj.delete()
            return Response(
                {"detail": "This reset link has expired. Please request a new one.", "code": "token_expired"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user = token_obj.user
        try:
            validate_password(password, user)
        except DjangoValidationError as exc:
            return Response({"detail": " ".join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)
        user.set_password(password)
        user.must_change_password = False
        user.save(update_fields=["password", "must_change_password"])
        token_obj.delete()

        # Sign out every existing session: whoever had the old password (or a stolen
        # refresh token) must not stay logged in after a reset.
        sign_out_everywhere(user)

        AuditLog.objects.create(
            action="password_reset",
            ip_address=get_client_ip(request),
            details={"email": user.email},
        )

        return Response({"detail": "Password reset successful. You can now log in."}, status=status.HTTP_200_OK)


class MeView(generics.RetrieveUpdateAPIView):
    serializer_class = MeSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_object(self):
        return self.request.user

    def update(self, request, *args, **kwargs):
        if "avatar" in request.FILES:
            from .uploads import IMAGE_EXTS, check_upload
            user = request.user
            try:
                check_upload(request.FILES["avatar"], IMAGE_EXTS, 5 * 1024 * 1024, field="avatar")
            except serializers.ValidationError as exc:
                return Response(exc.detail, status=status.HTTP_400_BAD_REQUEST)
            user.avatar = request.FILES["avatar"]
            user.save(update_fields=["avatar"])
        return super().update(request, *args, **kwargs)


class ProfileView(generics.RetrieveUpdateAPIView):
    serializer_class = ProfileSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_object(self):
        profile, _ = Profile.objects.get_or_create(user=self.request.user)
        return profile

    def perform_update(self, serializer):
        serializer.save()


class SkillViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = Skill.objects.all().order_by("name")
    serializer_class = SkillSerializer
    permission_classes = [permissions.IsAuthenticated]
    search_fields = ["name"]


class InterestViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = Interest.objects.all().order_by("name")
    serializer_class = InterestSerializer
    permission_classes = [permissions.IsAuthenticated]
    search_fields = ["name"]


class UserSkillView(generics.GenericAPIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        names = request.data.get("skills", [])
        if not isinstance(names, list) or len(names) > 20:
            return Response({"detail": "Invalid skills list."}, status=400)
        user = request.user
        user.user_skills.all().delete()
        for name in names[:20]:
            skill, _ = Skill.objects.get_or_create(name=name[:100].strip())
            UserSkill.objects.get_or_create(user=user, skill=skill)
        return Response({"skills": names})


class UserInterestView(generics.GenericAPIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        names = request.data.get("interests", [])
        if not isinstance(names, list) or len(names) > 20:
            return Response({"detail": "Invalid interests list."}, status=400)
        user = request.user
        user.user_interests.all().delete()
        for name in names[:20]:
            interest, _ = Interest.objects.get_or_create(name=name[:100].strip())
            UserInterest.objects.get_or_create(user=user, interest=interest)
        return Response({"interests": names})


class DocumentViewSet(viewsets.ModelViewSet):
    serializer_class = DocumentSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return Document.objects.filter(user=self.request.user)

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)


class ChangePasswordView(generics.GenericAPIView):
    serializer_class = ChangePasswordSerializer
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = request.user
        if not user.check_password(serializer.validated_data["old_password"]):
            return Response({"old_password": "Incorrect password."}, status=400)
        if serializer.validated_data["new_password"] == serializer.validated_data["old_password"]:
            return Response({"new_password": "Choose a password different from the current one."}, status=400)
        user.set_password(serializer.validated_data["new_password"])
        user.must_change_password = False
        user.save(update_fields=["password", "must_change_password"])
        return Response({"detail": "Password changed successfully."})


class CompleteOnboardingView(generics.GenericAPIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        user = request.user
        user.onboarding_complete = True
        user.save(update_fields=["onboarding_complete"])
        return Response({"detail": "Onboarding complete."})


from .user_removal import delete_user_completely


class UserAdminViewSet(viewsets.ModelViewSet):
    queryset = User.objects.select_related("profile", "id_verification").all()   # the list shows each person's verification: one query, not one per row
    serializer_class = UserAdminSerializer
    permission_classes = [IsAdminRole]
    search_fields = ["email", "username", "first_name", "last_name"]
    filterset_fields = ["role", "is_active"]
    ordering_fields = ["date_joined", "first_name"]

    def perform_create(self, serializer):
        # Admin-created users are auto-verified (admin vouches for the email)
        serializer.save(is_email_verified=True)

    def _guard_target(self, request, user, verb):
        """Return a 403 Response if request.user may not act on `user`, else None."""
        if user.pk == request.user.pk and verb in ("deactivate", "delete"):
            return Response({"detail": f"You cannot {verb} your own account."}, status=403)
        if user.role == User.Role.SUPER_ADMIN and request.user.role != User.Role.SUPER_ADMIN:
            return Response({"detail": "Only a Super Admin can manage Super Admin accounts."}, status=403)
        if verb in ("deactivate", "activate", "delete") and user.role != User.Role.YOUTH and request.user.role != User.Role.SUPER_ADMIN:
            return Response({"detail": "Only a Super Admin can suspend or delete staff accounts."}, status=403)
        if verb == "reset the password of":
            if user.pk == request.user.pk:
                return Response({"detail": "Change your own password in My Space."}, status=403)
            if user.role != User.Role.YOUTH and request.user.role != User.Role.SUPER_ADMIN:
                return Response({"detail": "Only a Super Admin can reset the password of a staff account."}, status=403)
        return None

    def update(self, request, *args, **kwargs):
        target = self.get_object()
        blocked = self._guard_target(request, target, "edit")
        if blocked:
            return blocked
        old_type = target.youth_type
        old_email, old_username = target.email, target.username
        response = super().update(request, *args, **kwargs)
        if response.status_code == 200:
            target.refresh_from_db()
            if target.email.lower() != old_email.lower():
                # links already sent to the old address must not open the account any more
                PasswordResetToken.objects.filter(user=target).delete()
                EmailVerificationToken.objects.filter(user=target).delete()
                self._record(request, "user_email_changed", target, {"from": old_email, "to": target.email})
            if target.username != old_username:
                self._record(request, "user_username_changed", target, {"from": old_username, "to": target.username})
        if response.status_code == 200 and "youth_type" in request.data:
            target.refresh_from_db()
            if target.youth_type != old_type:
                AuditLog.objects.create(
                    user=request.user, action="youth_type_changed", model_name="User", object_id=target.pk,
                    ip_address=get_client_ip(request),
                    details={"target_email": target.email, "from": old_type, "to": target.youth_type},
                )
        return response

    def destroy(self, request, *args, **kwargs):
        user = self.get_object()
        blocked = self._guard_target(request, user, "delete")
        if blocked:
            return blocked
        details = {"target_email": user.email, "target_name": user.get_full_name(), "target_role": user.role}
        files = delete_user_completely(user)   # the account, all that belongs to it, and the ID photos on the disk
        AuditLog.objects.create(
            user=request.user, action="user_deleted", ip_address=get_client_ip(request),
            details={**details, "files_removed": files},
        )
        return Response(status=status.HTTP_204_NO_CONTENT)

    def _record(self, request, action_name, target, details):
        AuditLog.objects.create(
            user=request.user, action=action_name, model_name="User", object_id=target.pk,
            ip_address=get_client_ip(request),
            details={"target_email": target.email, **details},
        )

    @action(detail=True, methods=["post"], url_path="reset-password")
    def reset_password(self, request, pk=None):
        """LYDO gives someone a way back into their account. The old password is never read or shown.

        method "email_link": the owner gets the usual reset link and chooses a password themselves.
        method "temporary": a temporary password (generated, or typed by the administrator) that the owner
        must replace at their next sign-in. It is returned once, in this response, and stored only hashed.
        """
        user = self.get_object()
        blocked = self._guard_target(request, user, "reset the password of")
        if blocked:
            return blocked
        method = request.data.get("method")
        if method == "email_link":
            if not user.is_active:
                return Response({"detail": "Reactivate the account before sending a reset link."}, status=400)
            PasswordResetToken.objects.filter(user=user).delete()
            token = PasswordResetToken.objects.create(user=user)
            if not _send_password_reset_email(user, token):
                token.delete()
                return Response({"detail": "The email could not be sent. Try again later, or set a temporary password."}, status=502)
            self._record(request, "user_password_reset", user, {"method": method})
            return Response({"detail": f"A password reset link was sent to {user.email}."})
        if method != "temporary":
            return Response({"detail": "Choose how to reset the password."}, status=400)

        chosen = request.data.get("password") or ""
        if chosen:
            if not isinstance(chosen, str) or len(chosen) > 128:
                return Response({"password": "Password must be 128 characters or fewer."}, status=400)
            try:
                validate_password(chosen, user)
            except DjangoValidationError as exc:
                return Response({"password": " ".join(exc.messages)}, status=400)
        password = chosen or temporary_password(user)
        user.set_password(password)
        user.must_change_password = True
        user.save(update_fields=["password", "must_change_password"])
        PasswordResetToken.objects.filter(user=user).delete()
        sign_out_everywhere(user)
        self._record(request, "user_password_reset", user, {"method": method})
        response = Response({
            "detail": "Temporary password set. They will be asked to choose their own when they sign in.",
            "temporary_password": password,
            "email_verified": user.is_email_verified,
        })
        response["Cache-Control"] = "no-store"
        return response

    @action(detail=False, methods=["get"], url_path="youth-type-counts")
    def youth_type_counts(self, request):
        from django.db.models import Count
        data = (
            User.objects.filter(role="youth", is_active=True)
            .values("youth_type")
            .annotate(count=Count("id"))
        )
        return Response({item["youth_type"]: item["count"] for item in data})

    @action(detail=True, methods=["post"])
    def deactivate(self, request, pk=None):
        user = self.get_object()
        blocked = self._guard_target(request, user, "deactivate")
        if blocked:
            return blocked
        user.is_active = False
        user.save(update_fields=["is_active"])
        AuditLog.objects.create(
            user=request.user,
            action="user_deactivated",
            ip_address=get_client_ip(request),
            details={"target_email": user.email},
        )
        return Response({"detail": "User deactivated."})

    @action(detail=True, methods=["post"])
    def activate(self, request, pk=None):
        user = self.get_object()
        blocked = self._guard_target(request, user, "activate")
        if blocked:
            return blocked
        user.is_active = True
        user.save(update_fields=["is_active"])
        AuditLog.objects.create(
            user=request.user,
            action="user_activated",
            ip_address=get_client_ip(request),
            details={"target_email": user.email},
        )
        return Response({"detail": "User activated."})

    @action(detail=True, methods=["post"])
    def change_role(self, request, pk=None):
        if request.user.role != User.Role.SUPER_ADMIN:
            return Response({"detail": "Only Super Admins can change roles."}, status=403)
        user = self.get_object()
        if user.pk == request.user.pk:
            return Response({"detail": "You cannot change your own role."}, status=403)
        new_role = request.data.get("role")
        if new_role not in User.Role.values:
            return Response({"detail": "Invalid role."}, status=400)
        old_role = user.role
        user.role = new_role
        user.save(update_fields=["role"])
        AuditLog.objects.create(
            user=request.user,
            action="role_changed",
            ip_address=get_client_ip(request),
            details={"target_email": user.email, "from": old_role, "to": new_role},
        )
        return Response({"detail": f"Role changed to {new_role}."})


# ── Personal Calendar ──────────────────────────────────────────────────────────

from .models import PersonalEvent
from .serializers import PersonalEventSerializer

class PersonalEventViewSet(viewsets.ModelViewSet):
    """
    CRUD for the authenticated user's personal calendar events.
    GET    /auth/personal-events/          → list own events
    POST   /auth/personal-events/          → create event
    PATCH  /auth/personal-events/{id}/     → update event
    DELETE /auth/personal-events/{id}/     → delete event
    """
    serializer_class   = PersonalEventSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return PersonalEvent.objects.filter(user=self.request.user)

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)


# ── Audit Log ──────────────────────────────────────────────────────────────────

class AuditLogListView(generics.ListAPIView):
    """GET /auth/admin/audit-logs/
    Returns a paginated, filterable list of audit log entries.
    Admin-only.

    Query params:
      action   – partial-match filter on action field
      email    – filter by actor email (partial)
      date     – filter by date (YYYY-MM-DD)
    """
    serializer_class   = AuditLogSerializer
    permission_classes = [IsAdminRole]

    def get_queryset(self):
        qs = AuditLog.objects.select_related("user").order_by("-created_at")
        action = self.request.query_params.get("action", "").strip()
        email  = self.request.query_params.get("email",  "").strip()
        date   = self.request.query_params.get("date",   "").strip()
        if action:
            qs = qs.filter(action__icontains=action)
        if email:
            qs = qs.filter(user__email__icontains=email)
        if date:
            qs = qs.filter(created_at__date=date)
        return qs


# ── Public stats ───────────────────────────────────────────────────────────────

class StatsView(generics.GenericAPIView):
    """GET /auth/stats/ — public endpoint returning platform-wide counts."""
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        from apps.sk_requirements.models import SKBarangay
        from apps.youth_orgs.models import YouthOrganization
        from apps.jobs.models import JobOpportunity

        return Response({
            'registered_youth': User.objects.filter(role='youth', is_active=True).count(),
            'barangay_sk_councils': SKBarangay.objects.count(),
            'youth_organizations': YouthOrganization.objects.count(),
            'active_jobs': JobOpportunity.objects.filter(is_active=True).count(),
        })
