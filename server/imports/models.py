"""Uploads, imports and what each import chose and added (data-model.md)."""

import uuid

from django.conf import settings
from django.db import models

from tables.models import Column, ColumnType, Module, Table, TimeShownTo


def _upload_path(upload: "Upload", filename: str) -> str:
    return f"uploads/{upload.id}/{filename}"


def _original_path(import_: "Import", filename: str) -> str:
    return f"imports/{import_.id}/{filename}"


class Upload(models.Model):
    """A file uploaded for an import, before Import is pressed. Removed after
    a day if it never became an import."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    file = models.FileField(upload_to=_upload_path, max_length=500)
    name = models.CharField(max_length=255)
    size = models.BigIntegerField()
    started_from = models.ForeignKey(Module, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)


class Destination(models.TextChoices):
    NEW_TABLE = "new", "new table"
    EXISTING_TABLE = "existing", "existing table"


class Mode(models.TextChoices):
    ADD = "add", "Add every row"
    UPDATE = "update", "Update matching rows"
    UPDATE_AND_ADD = "update_and_add", "Update matching rows and add the rest"


class Status(models.TextChoices):
    QUEUED = "queued", "Queued"
    IMPORTING = "importing", "Importing"
    DONE = "done", "Done"
    INTERRUPTED = "interrupted", "Interrupted"
    UNDONE = "undone", "Undone"


class Import(models.Model):
    """One upload brought into one table; kept forever."""

    table = models.ForeignKey(Table, null=True, blank=True, on_delete=models.SET_NULL, related_name="imports")
    destination = models.CharField(max_length=10, choices=Destination.choices)
    module = models.ForeignKey(Module, on_delete=models.PROTECT, related_name="+")
    table_name = models.CharField(max_length=100)
    created_table = models.BooleanField(default=False)
    original_file = models.FileField(upload_to=_original_path, max_length=500)
    file_name = models.CharField(max_length=255)
    sheet = models.CharField(max_length=255, blank=True)
    header_row = models.PositiveIntegerField(null=True, blank=True)
    mode = models.CharField(max_length=20, choices=Mode.choices, default=Mode.ADD)
    match_column = models.ForeignKey(Column, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    display_column_position = models.PositiveIntegerField(null=True, blank=True)
    key_column_position = models.PositiveIntegerField(null=True, blank=True)
    automations_off = models.BooleanField(default=False)

    added = models.PositiveIntegerField(default=0)
    updated = models.PositiveIntegerField(default=0)
    unchanged = models.PositiveIntegerField(default=0)
    sent_to_fix = models.PositiveIntegerField(default=0)

    status = models.CharField(max_length=12, choices=Status.choices, default=Status.QUEUED)
    stopped_because = models.TextField(blank=True)
    taken_by_table = models.ForeignKey(
        Table, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )  # "Import into Suppliers" after "Someone took the name first"

    # Everything chosen, and the settings values were read with, so the job
    # and Run again plan exactly what was previewed.
    choices = models.JSONField(default=dict)
    viewer = models.JSONField(default=dict)

    # The signed preview the person saw (design §2.4).
    preview_counts = models.JSONField(default=dict)
    preview_fix_rows = models.JSONField(default=list)
    rows_total = models.PositiveIntegerField(default=0)

    # The job (design §7).
    attempt = models.PositiveIntegerField(default=0)
    claimed_at = models.DateTimeField(null=True, blank=True)
    worker_pid = models.IntegerField(null=True, blank=True)
    done_rows = models.PositiveIntegerField(default=0)
    last_progress_at = models.DateTimeField(null=True, blank=True)
    job_id = models.BigIntegerField(null=True, blank=True)

    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    undone_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    undone_at = models.DateTimeField(null=True, blank=True)


    @property
    def summary(self) -> str:
        parts = []
        if self.added:
            parts.append(f"{self.added:,} added")
        if self.updated:
            parts.append(f"{self.updated:,} updated")
        if self.unchanged:
            parts.append(f"{self.unchanged:,} unchanged")
        if self.sent_to_fix:
            parts.append(f"{self.sent_to_fix:,} sent to Rows to fix")
        return " · ".join(parts)


class ImportColumn(models.Model):
    """What was chosen for one file column, kept for Run again."""

    class Action(models.TextChoices):
        MAPPED = "mapped"
        SKIPPED = "skipped"
        ADDED = "added"

    source = models.ForeignKey(Import, on_delete=models.CASCADE, related_name="columns")
    position = models.PositiveIntegerField()  # 1 for the file's first column
    header = models.CharField(max_length=500)
    action = models.CharField(max_length=10, choices=Action.choices)
    column = models.ForeignKey(Column, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    name = models.CharField(max_length=500, blank=True)
    type = models.CharField(max_length=20, choices=ColumnType.choices, blank=True)
    required = models.BooleanField(default=False)
    unique = models.BooleanField(default=False)
    key = models.BooleanField(default=False)
    display_column = models.BooleanField(default=False)
    link_to = models.ForeignKey(Table, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    options = models.JSONField(default=list, blank=True)
    decimal_places = models.PositiveSmallIntegerField(null=True, blank=True)
    currency = models.CharField(max_length=3, blank=True)
    date_pattern = models.CharField(max_length=40, blank=True)
    date_order = models.CharField(max_length=10, blank=True)
    time_zone = models.CharField(max_length=64, blank=True)
    time_shown_to = models.CharField(max_length=12, choices=TimeShownTo.choices, blank=True)
    phone_country = models.CharField(max_length=2, blank=True)
    percent_reading = models.CharField(max_length=12, blank=True)  # percentages | fractions
    kept_as_written = models.JSONField(default=list, blank=True)  # spaces, spellings, links, phones

    class Meta:
        ordering = ["position"]
        constraints = [
            models.UniqueConstraint(fields=["source", "position"], name="one_choice_per_file_column")
        ]


class AddedRecord(models.Model):
    """A record an import added (or that was added later from its Rows to fix)."""

    source = models.ForeignKey(Import, on_delete=models.CASCADE, related_name="added_records")
    record_id = models.BigIntegerField()

    class Meta:
        constraints = [models.UniqueConstraint(fields=["source", "record_id"], name="added_once")]
