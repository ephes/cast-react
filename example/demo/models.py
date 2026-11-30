from django.db import models


class SeededPodcast(models.Model):
    """Identifies the podcast the demo command may replace on a Wagtail site."""

    site = models.OneToOneField("wagtailcore.Site", on_delete=models.CASCADE)
    podcast = models.OneToOneField("cast.Podcast", on_delete=models.CASCADE)
