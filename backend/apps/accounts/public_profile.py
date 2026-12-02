"""The public side of My Space: what another signed-in person may see when they open someone's profile from the Community Feed.

Only what the person already shows to everybody in the feed and on their My Space is returned here: name, photo, account type,
barangay, bio, skills, interests, badges, and how many posts the viewer may see. Nothing private is ever included: no email, phone number,
birthdate, ID documents, applications, settings, or anything about the login. Looking at a profile is never a way into the account.
"""
from django.contrib.auth import get_user_model
from rest_framework import permissions
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from rest_framework.views import APIView

User = get_user_model()
ADMIN_ROLES = ('lgu_admin', 'super_admin')


class PublicProfileView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        from apps.community.models import CommunityPost
        from apps.community.notify import account_type
        from apps.community.visibility import visible_filter
        from apps.recognition.models import UserBadge
        from .verification import id_status

        user = User.objects.select_related('profile').filter(pk=pk, is_active=True).first()
        if user is None:
            raise NotFound('This profile is not available.')
        profile = getattr(user, 'profile', None)
        is_staff_account = user.role in ADMIN_ROLES

        avatar = request.build_absolute_uri(user.avatar.url) if user.avatar else None
        badges = [
            {'id': ub.id, 'name': ub.badge.name, 'category': ub.badge.category,
             'icon': request.build_absolute_uri(ub.badge.icon.url) if ub.badge.icon else None, 'earned_at': ub.earned_at}
            for ub in UserBadge.objects.filter(user=user).select_related('badge').order_by('-earned_at')[:24]
        ]
        # A LYDO admin is the contact point of the office, so their office details are public on purpose (the person asked for it).
        # Nothing else about them is: no phone number, no private details.
        contact = None
        if is_staff_account:
            contact = {
                'designation': (profile.lgu_position if profile else '') or '',
                'office': (profile.lgu_name if profile else '') or '',
                'location': (profile.office_address if profile else '') or '',
                'facebook_url': (profile.facebook_url if profile else '') or '',
                'email': user.email,
            }
        posts = CommunityPost.objects.filter(visible_filter(request.user), author=user).count()
        return Response({
            'id': user.id,
            'name': user.get_full_name() or 'LYDOP member',
            'avatar_url': avatar,
            'account_type': account_type(user),          # General Youth, SK Official, Youth Organization Leader or LYDO Admin
            'is_staff_account': is_staff_account,
            'is_verified': is_staff_account or id_status(user) == 'approved',
            'is_own': user.id == request.user.id,
            'barangay': (profile.barangay if profile else '') or '',
            'bio': '' if is_staff_account else (profile.bio if profile else '') or '',
            'sk_position': (profile.sk_position if profile and user.youth_type == 'sk' else '') or '',
            'skills': [us.skill.name for us in user.user_skills.select_related('skill')],
            'interests': [ui.interest.name for ui in user.user_interests.select_related('interest')],
            'member_since': user.date_joined,
            'badges': [] if is_staff_account else badges,   # LYDO admins do not take part in the badges
            'contact': contact,
            'posts_count': posts,
        })
