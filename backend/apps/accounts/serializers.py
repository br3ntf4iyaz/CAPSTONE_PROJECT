import bleach
from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers
from .models import User, Profile, Skill, Interest, UserSkill, UserInterest, Document, PersonalEvent, AuditLog
from .usernames import clean_username


class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, validators=[validate_password])
    password2 = serializers.CharField(write_only=True)
    organization = serializers.CharField(write_only=True, required=False, allow_blank=True, default='')
    job_title = serializers.CharField(write_only=True, required=False, allow_blank=True, default='')
    barangay = serializers.CharField(write_only=True, required=False, allow_blank=True, default='')
    # The person must actively confirm they read the Terms of Use and Privacy Policy. Never assumed.
    accepted_terms = serializers.BooleanField(write_only=True, required=True)
    username = serializers.CharField(required=False, allow_blank=True, allow_null=True, default=None, max_length=30)

    class Meta:
        model = User
        fields = ["email", "username", "first_name", "last_name", "barangay", "role", "youth_type", "password", "password2", "organization", "job_title", "accepted_terms"]

    def validate_accepted_terms(self, value):
        if value is not True:
            raise serializers.ValidationError("You must read and agree to the Terms of Use and Privacy Policy to create an account.")
        return value

    def validate(self, attrs):
        if attrs["password"] != attrs["password2"]:
            raise serializers.ValidationError({"password": "Passwords do not match."})
        role = attrs.get("role", User.Role.YOUTH)
        if role == User.Role.SUPER_ADMIN:
            raise serializers.ValidationError({"role": "Cannot self-register as Super Admin."})
        if role == User.Role.LGU_ADMIN:
            raise serializers.ValidationError({"role": "Cannot self-register as LGU Admin."})
        # youth_type only matters for youth role
        if role != User.Role.YOUTH:
            attrs["youth_type"] = User.YouthType.GENERAL
        return attrs

    def validate_email(self, value):
        # Store emails lower-cased and reject case-variants of an existing account, so
        # "Juan@Gmail.com" and "juan@gmail.com" are the same person (phone keyboards
        # often capitalise the first letter).
        value = value.strip().lower()
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError("A user with this email already exists.")
        return value

    def validate_username(self, value):
        return clean_username(value)

    def validate_first_name(self, value):
        return bleach.clean(value.strip(), tags=[], strip=True)

    def validate_last_name(self, value):
        return bleach.clean(value.strip(), tags=[], strip=True)

    def create(self, validated_data):
        validated_data.pop("password2")
        validated_data.pop("accepted_terms", None)
        password = validated_data.pop("password")
        organization = validated_data.pop("organization", "")
        job_title = validated_data.pop("job_title", "")
        barangay = validated_data.pop("barangay", "")
        user = User(**validated_data)
        user.set_password(password)
        from django.utils import timezone
        from apps.policies.views import current_versions
        user.policies_accepted_at = timezone.now()
        user.policies_version = current_versions()
        user.save()
        profile_fields = {}
        if organization:
            profile_fields["organization"] = organization
        if job_title:
            profile_fields["job_title"] = job_title
        if barangay:
            profile_fields["barangay"] = barangay
        if profile_fields:
            profile = user.profile
            for k, v in profile_fields.items():
                setattr(profile, k, v)
            profile.save(update_fields=list(profile_fields.keys()))
        return user


class UserMiniSerializer(serializers.ModelSerializer):
    full_name = serializers.CharField(read_only=True)
    avatar_url = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "email", "full_name", "role", "avatar_url"]

    def get_avatar_url(self, obj):
        request = self.context.get("request")
        if obj.avatar and request:
            return request.build_absolute_uri(obj.avatar.url)
        return None


class ProfileSerializer(serializers.ModelSerializer):
    completeness_percent = serializers.IntegerField(read_only=True)
    missing_fields = serializers.ListField(child=serializers.CharField(), read_only=True)

    class Meta:
        model = Profile
        exclude = ["user"]

    def validate_bio(self, value):
        return bleach.clean(value, tags=[], strip=True)[:1000]


class SkillSerializer(serializers.ModelSerializer):
    class Meta:
        model = Skill
        fields = "__all__"


class InterestSerializer(serializers.ModelSerializer):
    class Meta:
        model = Interest
        fields = "__all__"


class MeSerializer(serializers.ModelSerializer):
    profile = ProfileSerializer(read_only=True)
    full_name = serializers.CharField(read_only=True)
    avatar_url = serializers.SerializerMethodField()
    skills = serializers.SerializerMethodField()
    interests = serializers.SerializerMethodField()
    id_verification_status = serializers.SerializerMethodField()
    id_verified = serializers.SerializerMethodField()
    account_notice = serializers.SerializerMethodField()
    username = serializers.CharField(required=False, allow_blank=True, allow_null=True, max_length=30)

    class Meta:
        model = User
        fields = [
            "id", "email", "username", "must_change_password", "first_name", "last_name", "full_name",
            "role", "youth_type", "is_email_verified", "avatar_url", "onboarding_complete", "date_joined",
            "profile", "skills", "interests", "id_verification_status", "id_verified", "account_notice",
        ]
        # A person edits their own name and photo here. Who they are to the system (role, type, email, verification) is never theirs to change.
        read_only_fields = ["id", "email", "must_change_password", "role", "youth_type", "is_email_verified", "onboarding_complete", "date_joined"]

    def validate_username(self, value):
        return clean_username(value, self.instance)

    def get_account_notice(self, obj):
        from .moderation import notice_of
        return notice_of(obj)

    def get_id_verification_status(self, obj):
        from .verification import id_status
        return id_status(obj)

    def get_id_verified(self, obj):
        from .verification import is_id_verified
        return is_id_verified(obj)

    def get_avatar_url(self, obj):
        request = self.context.get("request")
        if obj.avatar and request:
            return request.build_absolute_uri(obj.avatar.url)
        return None

    def get_skills(self, obj):
        return [us.skill.name for us in obj.user_skills.select_related("skill").all()]

    def get_interests(self, obj):
        return [ui.interest.name for ui in obj.user_interests.select_related("interest").all()]


class UserAdminSerializer(serializers.ModelSerializer):
    profile = ProfileSerializer(read_only=True)
    full_name = serializers.CharField(read_only=True)
    is_verified = serializers.SerializerMethodField()
    email = serializers.EmailField()
    username = serializers.CharField(required=False, allow_blank=True, allow_null=True, max_length=30)

    # Passwords are deliberately absent: neither the password nor its hash is ever read or written through this serializer.
    class Meta:
        model = User
        fields = [
            "id", "email", "username", "must_change_password", "is_email_verified", "first_name", "last_name", "full_name",
            "role", "youth_type", "is_active", "date_joined", "onboarding_complete", "profile",
            "is_verified",
        ]
        read_only_fields = ["date_joined", "must_change_password", "is_email_verified"]

    def validate_email(self, value):
        value = value.strip().lower()
        taken = User.objects.filter(email__iexact=value)
        if self.instance is not None:
            taken = taken.exclude(pk=self.instance.pk)
        if taken.exists():
            raise serializers.ValidationError("A user with this email already exists.")
        return value

    def validate_username(self, value):
        return clean_username(value, self.instance)

    def validate(self, attrs):
        # Only a Super Admin may grant or change roles; an LGU Admin can only manage youth accounts.
        request = self.context.get("request")
        actor = getattr(request, "user", None)
        if actor is not None and actor.role != User.Role.SUPER_ADMIN:
            new_role = attrs.get("role")
            if self.instance is None:
                if new_role not in (None, User.Role.YOUTH):
                    raise serializers.ValidationError({"role": "Only a Super Admin can create admin accounts."})
            elif new_role is not None and new_role != self.instance.role:
                raise serializers.ValidationError({"role": "Only a Super Admin can change roles."})
        if actor is not None and self.instance is not None and self.instance.pk == actor.pk:
            if attrs.get("is_active") is False:
                raise serializers.ValidationError({"is_active": "You cannot deactivate your own account."})
            if "role" in attrs and attrs["role"] != self.instance.role:
                raise serializers.ValidationError({"role": "You cannot change your own role."})
        # Changing how a staff account signs in is as powerful as taking it over.
        if (actor is not None and self.instance is not None and self.instance.pk != actor.pk
                and self.instance.role != User.Role.YOUTH and actor.role != User.Role.SUPER_ADMIN):
            for field in ("email", "username"):
                if field in attrs and (attrs[field] or "").lower() != (getattr(self.instance, field) or "").lower():
                    raise serializers.ValidationError({field: "Only a Super Admin can change how a staff account signs in."})
        return attrs

    def get_is_verified(self, obj):
        try:
            return obj.id_verification.status == "approved"
        except Exception:
            return False


class DocumentSerializer(serializers.ModelSerializer):
    class Meta:
        model = Document
        fields = "__all__"
        read_only_fields = ["user", "uploaded_at"]

    def validate_file(self, value):
        max_size = 10 * 1024 * 1024
        if value.size > max_size:
            raise serializers.ValidationError("File too large. Max 10 MB.")
        from .uploads import DOC_EXTS, IMAGE_EXTS, check_upload
        check_upload(value, DOC_EXTS | {".jpg", ".jpeg", ".png"}, max_size, field=None)
        return value


class ChangePasswordSerializer(serializers.Serializer):
    old_password = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True, validators=[validate_password])
    new_password2 = serializers.CharField(write_only=True)

    def validate(self, attrs):
        if attrs["new_password"] != attrs["new_password2"]:
            raise serializers.ValidationError({"new_password": "Passwords do not match."})
        return attrs


class PersonalEventSerializer(serializers.ModelSerializer):
    class Meta:
        model  = PersonalEvent
        fields = ['id', 'title', 'description', 'date', 'time', 'color', 'created_at']
        read_only_fields = ['id', 'created_at']


class AuditLogSerializer(serializers.ModelSerializer):
    user_email    = serializers.EmailField(source='user.email', read_only=True, default=None)
    user_name     = serializers.CharField(source='user.full_name', read_only=True, default=None)

    class Meta:
        model  = AuditLog
        fields = ['id', 'user_email', 'user_name', 'action', 'model_name', 'object_id', 'details', 'ip_address', 'created_at']
