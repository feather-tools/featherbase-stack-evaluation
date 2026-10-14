"""Creating and changing tables and columns at run time (design §2.7, §10)."""

from __future__ import annotations

from dataclasses import dataclass

from django.db import IntegrityError, transaction

from featherbase.errors import Refused
from tables import _runtime_sql, rights
from tables.keys import normalise_key
from tables.models import Column, Module, Table


# The longest name a table or a column can have (spreadsheet-import, Q14).
NAME_LIMIT = 100


@dataclass(frozen=True)
class NewColumn:
    name: str
    type: str
    decimal_places: int | None = None
    currency: str = ""
    date_pattern: str = ""
    time_shown_to: str = ""
    required: bool = False
    unique: bool = False
    link_to: int | None = None
    options: tuple[str, ...] = ()
    key: bool = False  # the table's key column (required and unique)
    display: bool = False  # the column records show as


class TableNameTaken(Refused):
    """The name was taken first; said as the existing table spells it."""

    def __init__(self, module: Module, name: str, existing: Table | None):
        super().__init__(f"{module.name} already has a table called {existing.name if existing else name}.")
        self.existing = existing


def create_table(module: Module, name: str, columns: list[NewColumn], by) -> tuple[Table, list[Column]]:
    """A new table with its columns and its runtime table; whoever creates
    it owns it. Must run inside the caller's transaction."""
    try:
        with transaction.atomic():
            table = Table.objects.create(
                module=module, name=name, name_key=normalise_key(name), owner=by, created_by=by
            )
    except IntegrityError:
        existing = Table.objects.filter(module=module, name_key=normalise_key(name), trashed_at__isnull=True).first()
        raise TableNameTaken(module, name, existing) from None
    created = [
        Column.objects.create(
            table=table, position=i + 1, name=c.name, name_key=normalise_key(c.name), type=c.type,
            decimal_places=c.decimal_places, currency=c.currency, date_pattern=c.date_pattern,
            time_shown_to=c.time_shown_to, required=c.required or c.key, unique=c.unique, link_to_id=c.link_to,
            options=list(c.options),
        )
        for i, c in enumerate(columns)
    ]
    table.key_column = next((col for col, c in zip(created, columns) if c.key), None)
    table.display_column = next((col for col, c in zip(created, columns) if c.display), None)
    table.save(update_fields=["key_column", "display_column"])
    _runtime_sql.create_table(table, created)
    rights.grant(by, table, "Owner")
    return table, created


def add_column(table: Table, column: NewColumn, by) -> Column:
    """A new column at the end of a table, and its runtime column (and key
    column, when unique). Must run inside the caller's transaction; the
    caller holds the table's import lock."""
    position = (table.columns.order_by("-position").values_list("position", flat=True).first() or 0) + 1
    created = Column.objects.create(
        table=table, position=position, name=column.name, name_key=normalise_key(column.name), type=column.type,
        decimal_places=column.decimal_places, currency=column.currency, date_pattern=column.date_pattern,
        time_shown_to=column.time_shown_to, required=column.required, unique=column.unique,
        link_to_id=column.link_to, options=list(column.options),
    )
    _runtime_sql.add_column(table, created)
    return created


def trash(table: Table, by) -> None:
    """Send a table to the trash: hidden everywhere, its records, history,
    imports and Rows to fix kept as they are, so a restore brings it back
    whole. Inside the caller's transaction."""
    from django.utils import timezone

    Table.objects.filter(pk=table.pk).update(trashed_at=timezone.now(), trashed_by=by)
    table.refresh_from_db()


def restore(table: Table, by) -> str | None:
    """Bring a table back from the trash. If its module has since got a
    table of the same name, it comes back as "<name> (2)" (or the next free
    number), and the returned note says so (V17); otherwise None."""
    note = None
    name = table.name
    taken = Table.objects.filter(module=table.module, trashed_at__isnull=True)
    if taken.filter(name_key=normalise_key(name)).exists():
        n = 2
        while True:
            suffix = f" ({n})"
            candidate = name[: NAME_LIMIT - len(suffix)] + suffix
            if not taken.filter(name_key=normalise_key(candidate)).exists():
                break
            n += 1
        note = f"Restored as “{candidate}”: {table.module.name} already has a table called {name}."
        name = candidate
    try:
        with transaction.atomic():
            Table.objects.filter(pk=table.pk).update(trashed_at=None, trashed_by=None, name=name,
                                                     name_key=normalise_key(name))
    except IntegrityError:
        raise Refused("Another table took that name just now; try again.") from None
    table.refresh_from_db()
    return note


def remove_column(table: Table, column: Column) -> None:
    """Remove a column and its values. Inside the caller's transaction; the
    caller holds the table's import lock."""
    if table.key_column_id == column.id or table.display_column_id == column.id:
        raise Refused(f"{column.name} is the table's key or display column and can't be removed.")
    column_id = column.id
    column.delete()
    _runtime_sql.drop_column(table.id, column_id)
