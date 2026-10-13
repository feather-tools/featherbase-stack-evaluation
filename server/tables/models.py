"""Fixed tables of the table designer: modules, tables, columns, rights,
record history and comments. Each Table's records live in a runtime table
t_<id> (tables/_runtime_sql.py)."""

from django.conf import settings
from django.core.serializers.json import DjangoJSONEncoder
from django.db import models
from django.db.models import Q


class ColumnType(models.TextChoices):
    TEXT = "text", "Text"
    LONG_TEXT = "long_text", "Long text"
    WHOLE_NUMBER = "whole_number", "Whole number"
    NUMBER = "number", "Number"
    CURRENCY = "currency", "Currency"
    PERCENT = "percent", "Percent"
    YES_NO = "yes_no", "Yes/No"
    DATE = "date", "Date"
    DATE_TIME = "date_time", "Date & time"
    SINGLE_CHOICE = "single_choice", "Single choice"
    MULTIPLE_CHOICE = "multiple_choice", "Multiple choice"
    EMAIL = "email", "Email"
    URL = "url", "URL"
    PHONE = "phone", "Phone"
    LINK = "link", "Link"


class TimeShownTo(models.TextChoices):
    MINUTE = "minute", "minute"
    SECOND = "second", "second"
    MILLISECOND = "millisecond", "millisecond"


class Module(models.Model):
    name = models.CharField(max_length=100, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self) -> str:
        return self.name


class TableQuerySet(models.QuerySet):
    def where(self, user, right: str):
        """Tables not in the trash on which `user` holds `right` (tables.rights)."""
        from tables.rights import tables_where

        return tables_where(user, right).filter(pk__in=self.values("pk"))


class Table(models.Model):
    module = models.ForeignKey(Module, on_delete=models.PROTECT, related_name="tables")
    name = models.CharField(max_length=100)
    # tables.keys.normalise_key(name): case folding can make it up to 3 times longer.
    name_key = models.CharField(max_length=300)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    key_column = models.ForeignKey(
        "Column", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    display_column = models.ForeignKey(
        "Column", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    trashed_at = models.DateTimeField(null=True, blank=True)
    trashed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )

    objects = TableQuerySet.as_manager()

    class Meta:
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(
                fields=["module", "name_key"],
                condition=Q(trashed_at__isnull=True),
                name="table_name_unique_in_module",
            )
        ]

    def __str__(self) -> str:
        return self.name

    @property
    def db_table(self) -> str:
        return f"t_{int(self.pk)}"


class Column(models.Model):
    table = models.ForeignKey(Table, on_delete=models.CASCADE, related_name="columns")
    position = models.PositiveIntegerField()
    name = models.CharField(max_length=100)
    name_key = models.CharField(max_length=300)  # case folding can make it up to 3 times longer
    type = models.CharField(max_length=20, choices=ColumnType.choices)
    required = models.BooleanField(default=False)
    unique = models.BooleanField(default=False)
    options = models.JSONField(default=list, blank=True)  # choice options
    decimal_places = models.PositiveSmallIntegerField(null=True, blank=True)  # None: General
    currency = models.CharField(max_length=3, blank=True)  # symbol, e.g. "₹"
    date_pattern = models.TextField(blank=True)
    time_shown_to = models.CharField(max_length=12, choices=TimeShownTo.choices, blank=True)
    link_to = models.ForeignKey(
        Table, null=True, blank=True, on_delete=models.PROTECT, related_name="linked_from"
    )
    default = models.JSONField(null=True, blank=True)

    class Meta:
        ordering = ["position"]
        constraints = [
            models.UniqueConstraint(fields=["table", "name_key"], name="column_name_unique_in_table")
        ]

    def __str__(self) -> str:
        return self.name

    @property
    def db_column(self) -> str:
        return f"c_{int(self.pk)}"

    @property
    def db_key_column(self) -> str:
        return f"k_{int(self.pk)}"

    @property
    def has_key_column(self) -> bool:
        """Key and unique columns store their normalised key beside the value."""
        return self.unique or (self.table.key_column_id == self.pk)


class TableRight(models.Model):
    """Rights a person holds on one table (V1). Presets set several at once."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="table_rights")
    table = models.ForeignKey(Table, on_delete=models.CASCADE, related_name="rights")
    view = models.BooleanField(default=False)
    add = models.BooleanField(default=False)
    edit = models.BooleanField(default=False)
    change_columns = models.BooleanField(default=False)
    own = models.BooleanField(default=False)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "table"], name="one_right_row_per_table")]


class ModuleRight(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="module_rights")
    module = models.ForeignKey(Module, on_delete=models.CASCADE, related_name="rights")
    create_tables = models.BooleanField(default=False)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "module"], name="one_right_row_per_module")]


class RecordChange(models.Model):
    """One entry of a record's history."""

    class Kind(models.TextChoices):
        ADDED = "added"
        UPDATED = "updated"
        REMOVED = "removed"

    table = models.ForeignKey(Table, on_delete=models.CASCADE, related_name="+")
    record_id = models.BigIntegerField()
    version = models.PositiveIntegerField()
    kind = models.CharField(max_length=10, choices=Kind.choices)
    changes = models.JSONField(default=dict, encoder=DjangoJSONEncoder)  # {column id: [old, new]}
    note = models.TextField(blank=True)
    by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    at = models.DateTimeField(auto_now_add=True)
    # The import that made the change, if any. Not a foreign key: tables
    # doesn't depend on imports.
    source_import_id = models.BigIntegerField(null=True, blank=True)

    class Meta:
        indexes = [models.Index(fields=["table", "record_id"])]


class Comment(models.Model):
    table = models.ForeignKey(Table, on_delete=models.CASCADE, related_name="+")
    record_id = models.BigIntegerField()
    text = models.TextField()
    by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    at = models.DateTimeField(auto_now_add=True)
