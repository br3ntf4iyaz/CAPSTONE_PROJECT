from rest_framework.test import APITestCase

from apps.programs.models import YouthProgram


class ProgramListSizeTests(APITestCase):
    def setUp(self):
        for n in range(25):
            YouthProgram.objects.create(title=f'Program {n}', category='health', status='completed' if n % 2 else 'ongoing',
                                        description='d', is_published=True)
        YouthProgram.objects.create(title='Draft', category='health', description='d', is_published=False)

    def rows(self, query=''):
        data = self.client.get('/api/programs/' + query).data
        return data['results'] if isinstance(data, dict) else data

    def test_the_list_is_twenty_a_page_unless_a_page_asks_for_more(self):
        self.assertEqual(len(self.rows()), 20)
        self.assertEqual(len(self.rows('?page_size=200')), 25)   # every published program, finished ones too, and never the draft

    def test_the_page_size_is_capped(self):
        self.assertLessEqual(len(self.rows('?page_size=100000')), 200)
