from django.db import models
from django.conf import settings


class ChatSession(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True)
    session_key = models.CharField(max_length=64, unique=True)  # for anonymous sessions
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"Session {self.session_key} ({'anonymous' if not self.user else self.user})"


class ChatMessage(models.Model):
    ROLE_CHOICES = [('user', 'User'), ('assistant', 'Assistant')]
    session = models.ForeignKey(ChatSession, on_delete=models.CASCADE, related_name='messages')
    role = models.CharField(max_length=10, choices=ROLE_CHOICES)
    content = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at']

    def __str__(self):
        return f"[{self.role}] {self.content[:50]}"


class RecordVersion(models.Model):
    """An earlier or current copy of the public details of a record, kept when it changes or is deleted (see versions.py)."""
    ACTIONS = [('earlier', 'Before the first recorded change'), ('created', 'Created'), ('updated', 'Updated'), ('deleted', 'Deleted')]

    model_label = models.CharField(max_length=60)
    object_id = models.PositiveIntegerField()
    action = models.CharField(max_length=10, choices=ACTIONS)
    title = models.CharField(max_length=255, blank=True)
    data = models.JSONField(default=dict)
    recorded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-recorded_at', '-id']
        indexes = [models.Index(fields=['model_label', 'object_id'])]

    def __str__(self):
        return f'{self.model_label} #{self.object_id} {self.action}'
