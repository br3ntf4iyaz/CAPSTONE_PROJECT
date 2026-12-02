from django.db import models


class RetrievalLog(models.Model):
    """One retrieval, for monitoring. Deliberately holds no question text, no record content and no account."""
    CHANNELS = [('api', 'Knowledge API'), ('chat', 'Assistant')]
    OUTCOMES = [('found', 'Found'), ('not_found', 'Nothing found'), ('error', 'Failed'), ('to_model', 'Left to the AI model')]

    channel = models.CharField(max_length=10, choices=CHANNELS)
    source = models.CharField(max_length=30)
    outcome = models.CharField(max_length=10, choices=OUTCOMES)
    results = models.PositiveIntegerField(default=0)
    duration_ms = models.PositiveIntegerField(default=0)
    role = models.CharField(max_length=20, blank=True)
    error = models.CharField(max_length=80, blank=True)   # the kind of failure only
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [models.Index(fields=['created_at']), models.Index(fields=['source', 'outcome'])]
