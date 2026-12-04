from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.programs.models import YouthProgram

URL = '/api/programs/'


class TwoCategoriesTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(email='ad@t.local', password='x', role='lgu_admin')
        self.client.force_authenticate(self.admin)
        self.old = YouthProgram.objects.create(title='Old one', description='d', category='health')

    def make(self, **extra):
        return self.client.post(URL, {'title': 'Eco health', 'description': 'd', 'category': 'environment', 'status': 'ongoing', **extra}, format='json')

    def test_two_categories_are_saved_shown_filtered_and_searched(self):
        res = self.make(second_category='health')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual([c['label'] for c in res.data['categories']], ['Environment', 'Health'])
        self.assertEqual(YouthProgram.objects.count(), 2)

        def titles(query):
            return sorted(p['title'] for p in self.client.get(URL + query).data['results'])

        self.assertEqual(titles('?category=health'), ['Eco health', 'Old one'])
        self.assertEqual(titles('?category=environment'), ['Eco health'])
        self.assertEqual(titles('?search=environ'), ['Eco health'])
        self.assertEqual([c['key'] for c in self.client.get(f'{URL}{self.old.pk}/').data['categories']], ['health'])

    def test_the_same_category_twice_is_refused_on_create_and_edit(self):
        self.assertEqual(self.make(second_category='environment').status_code, 400)
        res = self.client.patch(f'{URL}{self.old.pk}/', {'second_category': 'health'}, format='json')
        self.assertEqual(res.status_code, 400)
        ok = self.client.patch(f'{URL}{self.old.pk}/', {'second_category': 'education'}, format='json')
        self.assertEqual(ok.status_code, 200, ok.data)
        gone = self.client.patch(f'{URL}{self.old.pk}/', {'second_category': ''}, format='json')
        self.assertEqual(len(gone.data['categories']), 1)
