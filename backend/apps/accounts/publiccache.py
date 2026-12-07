"""A short memory for what every visitor asks for: on a small server the Home page of a visitor who is not signed in asks for the same
lists again and again (statistics, slides, events, programs, jobs...). The answer is kept for a minute, so the server answers once and not
for every visitor.

Only a visitor's reading of a public list is kept: a GET without a sign-in, to one of the places below, that was answered with 200.
Anyone who is signed in (an administrator among them) always gets the live answer, so a change made in the admin is seen at once by
its author and by everybody else within a minute. Nothing private is ever kept.
"""
import re

from django.conf import settings
from django.core.cache import cache
from django.http import HttpResponse

PUBLIC_READS = re.compile(
    r'^/api/('
    r'auth/stats/|stats/public/|programs/slides/(\d+/)?|programs/home/|programs/(\d+/)?|'
    r'events/(\d+/)?|events/featured-posts/(home/|\d+/)?|events/surveys/|'
    r'jobs/(\d+/)?|schools/(\d+/)?|scholarships/(\d+/)?'
    r')$'
)
KEEP_HEADERS = ('Content-Type', 'Content-Language')


class PublicReadCacheMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        seconds = getattr(settings, 'PUBLIC_CACHE_SECONDS', 0)
        if not seconds or request.method != 'GET' or request.META.get('HTTP_AUTHORIZATION') or not PUBLIC_READS.match(request.path):
            return self.get_response(request)
        key = 'public-read:' + request.get_full_path()
        kept = cache.get(key)
        if kept is not None:
            response = HttpResponse(kept['body'], status=200)
            for name, value in kept['headers']:
                response[name] = value
            response['X-Public-Cache'] = 'hit'
            return response
        response = self.get_response(request)
        if response.status_code == 200 and not getattr(response, 'streaming', False) and 'Set-Cookie' not in response:
            cache.set(key, {'body': response.content, 'headers': [(h, response[h]) for h in KEEP_HEADERS if response.has_header(h)]}, seconds)
            response['X-Public-Cache'] = 'miss'
        return response
