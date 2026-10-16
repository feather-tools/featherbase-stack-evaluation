"""Rows that couldn't join their table, waiting to be fixed (data-model.md;
design §9). Nothing here writes a runtime table: a fixed row is saved
through tables.records."""

from django.conf import settings
from django.db import models

from imports.models import Import
from tables.models import Column, Table


class RowToFix(models.Model):
    class Action(models.TextChoices):
        ADD = "add", "to be added"
        UPDATE = "update", "to update its record"

    class Status(models.TextChoices):
        OPEN = "open", "open"
        ADDED = "added", "added"
        UPDATED = "updated", "updated"
        DISCARDED = "discarded", "discarded"

    table = models.ForeignKey(Table, on_delete=models.CASCADE, related_name="rows_to_fix")
    source = models.ForeignKey(Import, on_delete=models.CASCADE, related_name="rows_to_fix")
    row_number = models.PositiveIntegerField()  # the row of the file
    action = models.CharField(max_length=10, choices=Action.choices, default=Action.ADD)
    matched_record_id = models.BigIntegerField(null=True, blank=True)
    # Each file cell as read, by file position (the cell's JSON form, NUL escaped).
    original = models.JSONField(default=dict)
    # Per table column id: {"held": <cell>} as read from the file, or {"typed": "<text>"}.
    current = models.JSONField(default=dict)
    # The row's problems, as last checked: [{"column_id", "column", "reason", "value"}].
    problems = models.JSONField(default=list)
    fits_now = models.BooleanField(default=False)  # a recheck found it fits: offered "Save"
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.OPEN)
    discard_reason = models.TextField(blank=True)
    record_id = models.BigIntegerField(null=True, blank=True)  # the record it became
    version = models.PositiveIntegerField(default=1)
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT,
                                   related_name="+")
    updated_at = models.DateTimeField(auto_now=True)
    assignee = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
                                 related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["source_id", "row_number"]
        indexes = [models.Index(fields=["table", "status"])]


class Problem(models.Model):
    """One problem of an open waiting row, indexed by its column and the
    value's key so that a save touching that value finds the rows to check
    again (design §9.3)."""

    row = models.ForeignKey(RowToFix, on_delete=models.CASCADE, related_name="problem_rows")
    table = models.ForeignKey(Table, on_delete=models.CASCADE, related_name="+")
    column = models.ForeignKey(Column, null=True, on_delete=models.CASCADE, related_name="+")
    reason = models.TextField()
    code = models.CharField(max_length=20, blank=True)  # tables.values.reasons code_of(reason)
    value = models.TextField(blank=True)  # as written, NUL escaped (rows_to_fix.cells)
    value_key = models.TextField(blank=True)  # tables.keys.normalise_key of the value

    class Meta:
        indexes = [models.Index(fields=["table", "column", "value_key"]),
                   models.Index(fields=["table", "code", "column"])]


class RowComment(models.Model):
    """A comment on a waiting row; anyone who can view the table may comment
    (rows-to-fix, "Assign and discuss")."""

    row = models.ForeignKey(RowToFix, on_delete=models.CASCADE, related_name="comments")
    text = models.TextField()
    by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["at", "id"]
