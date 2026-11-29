from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import Interest, Skill, UserInterest, UserSkill
from apps.notifications.models import Notification
from apps.verification.models import IDVerification

from .models import UserBadge

User = get_user_model()


def complete_everything(user, id_verified=True, email_verified=True):
    """Make an account 100% complete: photo, details, skills, interests, a verified email and a verified ID."""
    p = user.profile
    p.bio, p.phone, p.barangay, p.birthdate = 'About me', '09171234567', 'Ilayang Talim', '2003-09-13'
    p.save()
    user.avatar = 'avatars/x.jpg'
    user.is_email_verified = email_verified
    user.save()
    UserSkill.objects.get_or_create(user=user, skill=Skill.objects.get_or_create(name='Speaking')[0])
    UserInterest.objects.get_or_create(user=user, interest=Interest.objects.get_or_create(name='Sports')[0])
    if id_verified:
        IDVerification.objects.update_or_create(user=user, defaults={'id_type': 'umid', 'status': 'approved'})


class InternshipReadyTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='p@t.local', password='x', role='youth', is_active=True)

    def _held(self):
        return UserBadge.objects.filter(user=self.user, badge__name='Internship Ready').count()

    def test_a_fully_complete_and_verified_account_earns_it_once_and_is_told(self):
        complete_everything(self.user, id_verified=False)
        self.assertEqual(self.user.profile.completeness_percent, 88)  # the ID is the missing 9th item
        self.assertEqual(self._held(), 0)
        IDVerification.objects.create(user=self.user, id_type='umid', status='approved')
        self.assertEqual(self.user.profile.completeness_percent, 100)
        self.assertEqual(self._held(), 1)
        self.user.profile.save()  # saving again changes nothing
        self.assertEqual(self._held(), 1)
        self.assertEqual(Notification.objects.filter(user=self.user, title='You earned a badge', message__contains='Internship Ready').count(), 1)

    def test_100_percent_means_the_email_is_verified_too(self):
        complete_everything(self.user, email_verified=False)
        self.assertEqual(self.user.profile.completeness_percent, 88)
        self.assertIn('verified email', self.user.profile.missing_fields)
        self.assertEqual(self._held(), 0)

    def test_someone_who_already_qualifies_gets_it_when_they_open_their_badges(self):
        complete_everything(self.user, id_verified=False)
        IDVerification.objects.bulk_create([IDVerification(user=self.user, id_type='umid', status='approved')])  # no signal
        self.assertEqual(self._held(), 0)
        c = APIClient()
        c.force_authenticate(self.user)
        rows = c.get('/api/recognition/user-badges/').data
        rows = rows['results'] if isinstance(rows, dict) else rows
        self.assertIn('Internship Ready', [r['badge']['name'] for r in rows])
