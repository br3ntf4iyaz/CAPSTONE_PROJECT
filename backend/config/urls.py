from django.contrib import admin
from django.http import HttpResponseNotFound
from django.urls import path, include, re_path
from django.views.static import serve
from django.conf import settings

from apps.accounts.video import serve_video
from apps.accounts.public_stats import PublicStatsView, DashboardStatsView

def serve_with_cache(request, path):
    """An uploaded picture or file is served as before, and the browser is told it may keep it for a day: a photo has its own name,
    so it never changes, and the small server is not asked for the same picture at every visit."""
    response = serve(request, path, document_root=settings.MEDIA_ROOT)
    if response.status_code in (200, 304):
        response.setdefault("Cache-Control", "public, max-age=86400")
    return response


urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/stats/public/", PublicStatsView.as_view(), name="public-stats"),
    path("api/stats/dashboard/", DashboardStatsView.as_view(), name="dashboard-stats"),
    path("api/auth/", include("apps.accounts.urls")),
    path("api/courses/", include("apps.courses.urls")),
    path("api/internships/", include("apps.internships.urls")),
    path("api/events/", include("apps.events.urls")),
    path("api/applications/", include("apps.applications.urls")),
    path("api/projects/", include("apps.projects.urls")),
    path("api/volunteers/", include("apps.volunteers.urls")),
    path("api/recognition/", include("apps.recognition.urls")),
    path("api/schools/", include("apps.schools.urls")),
    path("api/resources/", include("apps.resources.urls")),
    path("api/scholarships/", include("apps.resources.scholarship_urls")),
    path("api/compliance/", include("apps.compliance.urls")),
    path("api/notifications/", include("apps.notifications.urls")),
    path("api/support/", include("apps.support.urls")),
    path("api/youth-orgs/", include("apps.youth_orgs.urls")),
    path("api/sk-requirements/", include("apps.sk_requirements.urls")),
    path("api/jobs/", include("apps.jobs.urls")),
    path("api/programs/", include("apps.programs.urls")),
    path("api/policies/", include("apps.policies.urls")),
    path("api/chatbot/", include("apps.chatbot.urls")),
    path("api/knowledge/", include("apps.knowledge.urls")),
    path("api/ledger/", include("apps.ledger.urls")),
    path("api/verification/", include("apps.verification.urls")),
    path("api/community/", include("apps.community.urls")),
    # static() is a no-op when DEBUG is off, so serve uploads explicitly.
    # Sensitive folders must never be reachable by URL, even if a copy is still in the public media dir
    re_path(r"^media/(verification|applications|sk_requirements|sk_compliance|disclosure)/", lambda request, *a, **k: HttpResponseNotFound()),
    re_path(r"^media/videos/(?P<path>.+)$", serve_video),
    re_path(r"^media/(?P<path>.*)$", serve_with_cache),
]
