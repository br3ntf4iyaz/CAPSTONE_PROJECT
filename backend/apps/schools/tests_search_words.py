from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.schools.models import School, SchoolOffering


class ShortSearchIsWholeWordTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='s@example.com', password='x', first_name='S', last_name='T', role='youth')
        self.client = APIClient(HTTP_HOST='localhost')
        self.client.force_authenticate(self.user)
        self.a = School.objects.create(name='Alpha Educational System', school_type='private', address='Lucena', municipality='Lucena', province='Quezon', region='IV-A')
        self.b = School.objects.create(name='Beta High', school_type='private', address='Lucena', municipality='Lucena', province='Quezon', region='IV-A', offers_senior_high=True)
        SchoolOffering.objects.create(school=self.b, kind='strand', name='Science, Technology, Engineering and Mathematics', code='STEM', verification_status='verified')

    def names(self, q):
        data = self.client.get('/api/schools/', {'search': q}).json()
        return [x['name'] for x in data.get('results', data)]

    def test_stem_finds_only_the_school_with_the_strand(self):
        self.assertEqual(self.names('STEM'), ['Beta High'])

    def test_longer_words_still_match_inside_names(self):
        self.assertEqual(self.names('Educational'), ['Alpha Educational System'])
