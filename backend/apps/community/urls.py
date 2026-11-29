from rest_framework.routers import DefaultRouter
from .reports import ReportAdminViewSet
from .views import CommunityPostViewSet

router = DefaultRouter()
router.register(r'posts', CommunityPostViewSet, basename='community-post')
router.register(r'reports', ReportAdminViewSet, basename='community-report')
urlpatterns = router.urls
