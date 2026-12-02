from django.urls import path

from .views import RecordHistoryView, RecordView, SearchView, SourcesView, StatusView

urlpatterns = [
    path('sources/', SourcesView.as_view(), name='knowledge-sources'),
    path('search/', SearchView.as_view(), name='knowledge-search'),
    path('status/', StatusView.as_view(), name='knowledge-status'),
    path('records/<str:key>/<str:record_id>/', RecordView.as_view(), name='knowledge-record'),
    path('records/<str:key>/<str:record_id>/history/', RecordHistoryView.as_view(), name='knowledge-history'),
]
