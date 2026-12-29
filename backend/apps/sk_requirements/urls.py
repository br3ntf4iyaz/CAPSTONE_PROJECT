from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .config_views import ConfigViewSet, DeadlineViewSet
from .feedback import FeedbackReportViewSet, SKFeedbackViewSet
from .representative import DecideRepresentativeView, MyRepresentativeView, RemoveRepresentativeView, RepresentativeRequestsView
from .views import SKBarangayViewSet, SKMemberViewSet, SKRequirementViewSet

router = DefaultRouter()
router.register(r'barangays', SKBarangayViewSet, basename='sk-barangay')
router.register(r'members', SKMemberViewSet, basename='sk-member')
router.register(r'requirements', SKRequirementViewSet, basename='sk-requirement')
router.register(r'feedback', SKFeedbackViewSet, basename='sk-feedback')
router.register(r'feedback-reports', FeedbackReportViewSet, basename='feedback-report')
router.register(r'config', ConfigViewSet, basename='sk-config')
router.register(r'deadlines', DeadlineViewSet, basename='sk-deadline')

urlpatterns = [
    path('representative/', MyRepresentativeView.as_view(), name='sk-representative'),
    path('representative/requests/', RepresentativeRequestsView.as_view(), name='sk-representative-requests'),
    path('representative/requests/<int:pk>/decide/', DecideRepresentativeView.as_view(), name='sk-representative-decide'),
    path('representative/<int:barangay_id>/remove/', RemoveRepresentativeView.as_view(), name='sk-representative-remove'),
    path('', include(router.urls)),
]
