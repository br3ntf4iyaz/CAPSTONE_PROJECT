from django.db.models.signals import post_save
from django.dispatch import receiver

from .awards import award_internship_ready


@receiver(post_save, sender='accounts.Profile')
def profile_saved(sender, instance, **kwargs):
    award_internship_ready(instance.user)


@receiver(post_save, sender='verification.IDVerification')
def verification_saved(sender, instance, **kwargs):
    if instance.status == 'approved':
        award_internship_ready(instance.user)
