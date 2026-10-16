from django.contrib.auth.models import AbstractUser
from django.db import models


class DateOrder(models.TextChoices):
    DAY_MONTH = "day/month", "day/month"
    MONTH_DAY = "month/day", "month/day"


class User(AbstractUser):
    """A person who signs in. Profile settings are blank until set; the
    browser's settings are used meanwhile (accounts.viewer)."""

    time_zone = models.CharField(max_length=64, blank=True)
    date_order = models.CharField(max_length=10, choices=DateOrder.choices, blank=True)
    country = models.CharField(max_length=2, blank=True)

    @property
    def display_name(self) -> str:
        return self.first_name or self.username
