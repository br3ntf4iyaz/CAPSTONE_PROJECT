from django.test import SimpleTestCase
from rest_framework.test import APITestCase

from apps.accounts.models import User

from .words import count_of, plural, plural_of


class PluralWordsTests(SimpleTestCase):
    def test_regular_and_irregular_words(self):
        for one, many in {'user': 'users', 'youth organization': 'youth organizations', 'category': 'categories', 'activity': 'activities',
                          'policy': 'policies', 'status': 'statuses', 'analysis': 'analyses', 'person': 'people', 'child': 'children',
                          'day': 'days', 'match': 'matches', 'PPA': 'PPAs', 'SK Secretary': 'SK Secretaries', 'youth': 'youth'}.items():
            self.assertEqual(plural_of(one), many, one)

    def test_only_one_is_singular(self):
        self.assertEqual([count_of(n, 'program') for n in (0, 1, 2, 5, 10, 1200)],
                         ['0 programs', '1 program', '2 programs', '5 programs', '10 programs', '1,200 programs'])
        self.assertEqual(plural(1, 'application has', 'applications have'), 'application has')
        self.assertEqual(plural(3, 'application has', 'applications have'), 'applications have')


class AdminReminderWordsTests(APITestCase):
    def test_the_to_do_list_agrees_with_its_count(self):
        from apps.verification.models import IDVerification

        admin = User.objects.create_user(email='ad@t.local', password='x', role='lgu_admin')
        self.client.force_authenticate(admin)

        def label():
            items = self.client.get('/api/auth/admin/todo/').data['items']
            return next(i['label'] for i in items if i['key'] == 'ids')

        def waiting(n):
            youth = User.objects.create_user(email=f'y{n}@t.local', password='x', role='youth')
            IDVerification.objects.create(user=youth, id_type='umid', status='pending')

        waiting(1)
        self.assertEqual(label(), 'ID verification waiting for review')
        waiting(2)
        self.assertEqual(label(), 'ID verifications waiting for review')
