from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from .models import Event


class UpcomingEventsTests(TestCase):
    def setUp(self):
        now = timezone.now()
        # 25 events that are over, then 1 that is still to come, 1 that is happening now
        for i in range(25):
            Event.objects.create(title=f'Old {i}', event_type='workshop', location='x', start_datetime=now - timedelta(days=60 - i), end_datetime=now - timedelta(days=60 - i) + timedelta(hours=2), is_published=True)
        Event.objects.create(title='Next', event_type='workshop', location='x', start_datetime=now + timedelta(days=5), end_datetime=now + timedelta(days=5, hours=2), is_published=True)
        Event.objects.create(title='Now', event_type='workshop', location='x', start_datetime=now - timedelta(hours=1), end_datetime=now + timedelta(hours=1), is_published=True)
        self.c = APIClient()

    def titles(self, **params):
        return [e['title'] for e in self.c.get('/api/events/', {'ordering': 'start_datetime', **params}).data['results']]

    def test_the_first_page_has_20_but_a_page_can_ask_for_more(self):
        self.assertEqual(len(self.titles()), 20)
        self.assertNotIn('Next', self.titles())  # the old events fill the first page
        everything = self.titles(page_size=200)
        self.assertEqual(len(everything), 27)
        self.assertIn('Next', everything)

    def test_upcoming_has_only_what_has_not_ended(self):
        self.assertEqual(self.titles(upcoming=1), ['Now', 'Next'])  # an event that is happening now is still upcoming
        self.assertEqual(self.titles(upcoming='true', page_size=1), ['Now'])
