from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.notifications.models import Notification
from apps.verification.models import IDVerification

from .models import UserBadge

User = get_user_model()


def fill(profile):
    profile.bio = 'About me'
    profile.phone = '09171234567'
    profile.barangay = 'Ilayang Talim'
    profile.municipality = 'Lucena City'
    profile.province = 'Quezon'
    profile.birthdate = '2003-09-13'
    profile.gender = 'male'
    profile.save()


class InternshipReadyTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='p@t.local', password='x', role='youth', is_active=True)

    def _held(self):
        return UserBadge.objects.filter(user=self.user, badge__name='Internship Ready').count()

    def test_complete_profile_and_verified_id_earns_it_once_and_tells_the_person(self):
        fill(self.user.profile)
        self.assertEqual(self._held(), 0)  # the ID is not verified yet
        IDVerification.objects.create(user=self.user, id_type='umid', status='approved')
        self.assertEqual(self._held(), 1)
        fill(self.user.profile)  # saving again changes nothing
        self.assertEqual(self._held(), 1)
        self.assertEqual(Notification.objects.filter(user=self.user, title='You earned a badge', message__contains='Internship Ready').count(), 1)

    def test_an_incomplete_profile_does_not_earn_it(self):
        IDVerification.objects.create(user=self.user, id_type='umid', status='approved')
        self.assertEqual(self._held(), 0)

    def test_someone_who_already_qualifies_gets_it_when_they_open_their_badges(self):
        p = self.user.profile
        for f, v in [('bio', 'x'), ('phone', '1'), ('barangay', 'b'), ('municipality', 'm'), ('province', 'p'), ('birthdate', '2003-09-13'), ('gender', 'male')]:
            setattr(p, f, v)
        type(p).objects.filter(pk=p.pk).update(**{f: getattr(p, f) for f in ['bio', 'phone', 'barangay', 'municipality', 'province', 'birthdate', 'gender']})
        IDVerification.objects.filter(user=self.user).delete()
        v = IDVerification(user=self.user, id_type='umid', status='approved')
        IDVerification.objects.bulk_create([v])  # no signal: like a person verified before this existed
        self.assertEqual(self._held(), 0)
        c = APIClient()
        c.force_authenticate(self.user)
        rows = c.get('/api/recognition/user-badges/').data
        rows = rows['results'] if isinstance(rows, dict) else rows
        self.assertIn('Internship Ready', [r['badge']['name'] for r in rows])
