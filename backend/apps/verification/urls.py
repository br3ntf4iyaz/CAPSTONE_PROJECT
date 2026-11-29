from django.urls import path
from .views import (
    VerificationStatusView,
    VerificationSubmitView,
    AdminVerificationListView,
    AdminVerificationDetailView,
    AdminVerificationBulkView,
    AdminVerificationFileView,
    IDTypeListView,
    MyIdFrontView,
    MyVerifiedPhotoView,
    MyCheckLinkView,
    PublicVerificationCheckView,
    VerificationRetakeSelfieView,
    AdminIDTypeView,
    AdminIDTypeDetailView,
)

urlpatterns = [
    path("",             VerificationStatusView.as_view(),    name="verification-status"),
    path("submit/",      VerificationSubmitView.as_view(),    name="verification-submit"),
    path("admin/",       AdminVerificationListView.as_view(), name="verification-admin-list"),
    path("admin/bulk/",  AdminVerificationBulkView.as_view(), name="verification-admin-bulk"),
    path("admin/<int:pk>/", AdminVerificationDetailView.as_view(), name="verification-admin-detail"),
    path("admin/<int:pk>/file/<str:which>/", AdminVerificationFileView.as_view(), name="verification-admin-file"),
    path("id-types/", IDTypeListView.as_view(), name="verification-id-types"),
    path("mine/id-front/", MyIdFrontView.as_view(), name="verification-mine-id-front"),
    path("mine/file/<str:which>/", MyVerifiedPhotoView.as_view(), name="verification-mine-file"),
    path("mine/check-link/", MyCheckLinkView.as_view(), name="verification-mine-check-link"),
    path("check/<str:token>/", PublicVerificationCheckView.as_view(), name="verification-check"),
    path("retake-selfie/", VerificationRetakeSelfieView.as_view(), name="verification-retake-selfie"),
    path("admin/id-types/", AdminIDTypeView.as_view(), name="verification-admin-id-types"),
    path("admin/id-types/<str:code>/", AdminIDTypeDetailView.as_view(), name="verification-admin-id-type"),
]
