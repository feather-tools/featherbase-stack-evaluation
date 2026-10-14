"""Undo an import (spreadsheet-import, "Undo an import"; design review item 26).

    can_undo(import_, user)
    warning(import_, user) -> Warning   what the confirm dialog says
    undo(import_id, user)               or Refused, with the sentence why

An import that created its table sends the table to the trash, with its Rows
to fix. An import into an existing table removes the records it added,
including those later added from its Rows to fix, and discards its open
waiting rows; what it updated and the columns it added stay. Links from
other rows, in any table, trashed ones included, refuse the undo.

Locks, in the one order (tables.locks): the table's import lock exclusive
(waiting up to 3 s, as a fix does), then the Import row FOR UPDATE, then its
open waiting rows, then the records. A fix takes the import lock shared and
the Import row FOR SHARE, so the two never interleave.
"""

from __future__ import annotations

from dataclasses import dataclass

from django.db import IntegrityError, OperationalError, connection, transaction
from django.utils import timezone
from psycopg import errors

from featherbase.errors import Denied, NotFound, Refused
from imports.models import AddedRecord, Import, Status
from tables import locks, records, rights, schema
from tables.models import Column, RecordChange, Table

RUNNING = "An import into {table} is running; try again in a moment."
LINKING_RUNNING = "An import linking to {table} is running; try again in a moment."  # V16
BUSY = "Someone is saving rows of {table}; try again in a moment."
LINKS = "{n} rows of {table} link to rows this import added."


@dataclass(frozen=True)
class Warning:
    text: str  # what the undo does
    others: str | None  # who changed the rows since
    updated: str | None  # rows it updated stay as they are now
    refused: str | None  # why it can't be undone now, if it can't


def can_undo(imp: Import, user) -> bool:
    """Offered to whoever ran it, the table's owner and an admin, on a done
    import whose table isn't in the trash."""
    if imp.status != Status.DONE or imp.table is None or imp.table.trashed_at is not None:
        return False
    return user.is_superuser or imp.created_by_id == user.id or rights.can(user, "own", imp.table)


def _require(imp: Import, user) -> Table:
    if imp.table is None:
        raise NotFound()
    if not (user.is_superuser or imp.created_by_id == user.id or rights.can(user, "own", imp.table)):
        raise Denied("Only the person who ran this import, the table's owner or an admin can undo it.")
    return imp.table


def _not_done(imp: Import) -> str | None:
    if imp.status == Status.UNDONE:
        return "This import has already been undone."
    if imp.status != Status.DONE:
        return "Only a finished import can be undone."
    if imp.table.trashed_at is not None:
        return f"{imp.table.name} is in the trash."
    return None


def _added_ids(imp: Import) -> list[int]:
    return sorted(AddedRecord.objects.filter(source=imp).values_list("record_id", flat=True))


def _links_problem(table: Table, ids: list[int] | None) -> str | None:
    found = records.linking(table, ids)
    return " ".join(LINKS.format(n=f"{n:,}", table=t.name) for t, n in found) or None


def _names(people: list[str]) -> str:
    if len(people) == 1:
        return people[0]
    if len(people) == 2:
        return f"{people[0]} and {people[1]}"
    rest = len(people) - 2
    return f"{people[0]}, {people[1]} and {rest} other{'s' if rest > 1 else ''}"


def _others(imp: Import, table: Table, ids: list[int] | None, user) -> str | None:
    """"Sam and Asha changed 5 rows since.": changes after the import to its
    rows (every row of a table it created) by anyone but the person undoing,
    made by hand or by a later import (V17 Q8), never by this import or its
    own Rows to fix."""
    changes = RecordChange.objects.filter(table=table, at__gte=imp.created_at).exclude(
        source_import_id=imp.id).exclude(by=user).exclude(kind=RecordChange.Kind.REMOVED)
    if ids is not None:
        changes = changes.filter(record_id__in=ids)
    rows = list(changes.order_by("at", "id").values_list("record_id", "by__first_name", "by__username"))
    if not rows:
        return None
    people: list[str] = []
    for _, first, username in rows:
        name = first or username
        if name not in people:
            people.append(name)
    n = len({r for r, _, _ in rows})
    if ids is None:
        return f"{_names(people)} changed {n:,} row{'s' if n != 1 else ''} since."
    return f"{_names(people)} changed {n:,} of the {len(ids):,} added rows since."


def _updated(imp: Import, table: Table, added: list[int]) -> str | None:
    """Records whose values the import or its fixes changed (V16)."""
    n = (RecordChange.objects.filter(table=table, source_import_id=imp.id, kind=RecordChange.Kind.UPDATED)
         .exclude(record_id__in=added).values("record_id").distinct().count())
    if not n:
        return None
    return f"{n:,} row{'s were' if n != 1 else ' was'} updated; undo can't restore their old values"


def warning(imp: Import, user) -> Warning:
    table = _require(imp, user)
    refused = _not_done(imp)
    if imp.created_table:
        n = _count(table)
        text = f"This removes {table.name} and its {n:,} row{'s' if n != 1 else ''}."
        return Warning(text, _others(imp, table, None, user), None, refused or _links_problem(table, None))
    added = _added_ids(imp)
    text = (f"This removes the {len(added):,} row{'s' if len(added) != 1 else ''} this import added." if added
            else "This import added no rows, so undo removes nothing.")
    return Warning(text, _others(imp, table, added, user) if added else None, _updated(imp, table, added),
                   refused or (_links_problem(table, added) if added else None))


def _count(table: Table) -> int:
    from tables import _runtime_sql

    return _runtime_sql.count_rows(table.id)


def _running_message(table: Table) -> str:
    """Which import holds the table: one into it, or one linking to it (V16)."""
    if Import.objects.filter(table=table, status=Status.IMPORTING).exists():
        return RUNNING.format(table=table.name)
    linking_tables = Column.objects.filter(link_to=table).exclude(table=table).values("table_id")
    if Import.objects.filter(status=Status.IMPORTING, table_id__in=linking_tables).exists():
        return LINKING_RUNNING.format(table=table.name)
    return RUNNING.format(table=table.name)


def undo(import_id: int, user) -> Import:
    imp = Import.objects.select_related("table", "table__module").filter(pk=import_id).first()
    if imp is None:
        raise NotFound()
    table = _require(imp, user)
    waiting_for = "import"
    try:
        with transaction.atomic():
            with connection.cursor() as c:
                c.execute(f"SET LOCAL lock_timeout = '{locks.RUNNING_IMPORT_WAIT}'")
                c.execute("SELECT pg_advisory_xact_lock(%s, %s)", [locks.IMPORT, table.id])
            waiting_for = "rows"
            imp = Import.objects.select_for_update(of=("self",)).select_related("table").get(pk=import_id)
            table = imp.table
            if problem := _not_done(imp):
                raise Refused(problem)
            if imp.created_table:
                _undo_new_table(imp, table, user)
            else:
                _undo_added_rows(imp, table, user)
            Import.objects.filter(pk=imp.pk).update(status=Status.UNDONE, undone_by=user, undone_at=timezone.now())
    except OperationalError as exc:
        if isinstance(exc.__cause__, errors.LockNotAvailable):
            raise Refused(_running_message(table) if waiting_for == "import" else BUSY.format(table=table.name)) \
                from None
        raise
    except IntegrityError as exc:
        if isinstance(exc.__cause__, errors.ForeignKeyViolation):
            # A link saved between the count and the delete: say whose.
            raise Refused(_links_problem(table, _added_ids(imp)) or LINKS.format(n="Some", table="another table")) \
                from None
        raise
    imp.refresh_from_db()
    return imp


def _undo_new_table(imp: Import, table: Table, user) -> None:
    records.lock_rows(table)  # no link to its rows can be saved until we're done
    if problem := _links_problem(table, None):
        raise Refused(problem)
    schema.trash(table, user)  # its Rows to fix stay with it, and come back on restore


def _undo_added_rows(imp: Import, table: Table, user) -> None:
    from rows_to_fix.models import Problem, RowToFix

    waiting = list(RowToFix.objects.select_for_update(of=("self",))
                   .filter(source=imp, status=RowToFix.Status.OPEN).order_by("id").values_list("id", flat=True))
    added = _added_ids(imp)
    records.lock_rows(table, added)
    if added and (problem := _links_problem(table, added)):
        raise Refused(problem)
    records.remove_rows(table, added, user, source=records.Source(import_id=imp.id))
    RowToFix.objects.filter(pk__in=waiting).update(status=RowToFix.Status.DISCARDED, discard_reason="import undone",
                                                   updated_by=user, updated_at=timezone.now())
    Problem.objects.filter(row_id__in=waiting).delete()
    if waiting:
        with connection.cursor() as c:
            c.execute(f"UPDATE {RowToFix._meta.db_table} SET version = version + 1 WHERE id = ANY(%s)", [waiting])
