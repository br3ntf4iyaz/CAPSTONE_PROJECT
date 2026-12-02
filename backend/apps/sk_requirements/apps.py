from django.apps import AppConfig


class SkRequirementsConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.sk_requirements"

    def ready(self):
        from . import history, signals  # noqa: F401
