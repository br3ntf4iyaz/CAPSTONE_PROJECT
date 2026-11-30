from django.urls import include, path
from rest_framework.routers import DefaultRouter, SimpleRouter
from rest_framework_nested.routers import NestedDefaultRouter

from .registry import RegistryViewSet
from .views import OrgAccomplishmentViewSet, OrgRequirementViewSet, YouthOrgViewSet

# Root router
registry_router = SimpleRouter()
registry_router.register(r'registry', RegistryViewSet, basename='org-registry')
router = DefaultRouter()
router.register(r'', YouthOrgViewSet, basename='youth-org')

# Nested: /youth-orgs/{org_pk}/accomplishments/
orgs_router = NestedDefaultRouter(router, r'', lookup='org')
orgs_router.register(r'accomplishments', OrgAccomplishmentViewSet, basename='org-accomplishment')
orgs_router.register(r'requirements', OrgRequirementViewSet, basename='org-requirement')

urlpatterns = [
    path('', include(registry_router.urls)),   # /youth-orgs/registry/... must come before the organization detail route
    path('', include(router.urls)),
    path('', include(orgs_router.urls)),
]
