"""Modules and tables: listing, the read-only table view."""

from __future__ import annotations

from typing import Annotated

from annotated_types import Ge, Lt
from ninja import Router, Schema

from featherbase.errors import ERRORS
from accounts.viewer import viewer
from featherbase.errors import NotFound
from tables import _runtime_sql, links, rights
from tables.models import Module, Table
from tables.values import ColumnSpec, show_value

Id = Annotated[int, Ge(1), Lt(2**63)]

router = Router(tags=["tables"])


class TableRef(Schema):
    id: int
    name: str


class ModuleOut(Schema):
    id: int
    name: str
    can_create_tables: bool
    tables: list[TableRef]


@router.get("/modules", response={200: list[ModuleOut], **ERRORS})
def list_modules(request):
    user = request.user
    viewable = Table.objects.where(user, "view")
    by_module: dict[int, list[TableRef]] = {}
    for t in viewable.order_by("name"):
        by_module.setdefault(t.module_id, []).append(TableRef(id=t.id, name=t.name))
    return [
        ModuleOut(
            id=m.id,
            name=m.name,
            can_create_tables=rights.can(user, "create_tables", m),
            tables=by_module.get(m.id, []),
        )
        for m in Module.objects.order_by("name")
    ]


class ColumnHead(Schema):
    id: int
    name: str
    type: str


class RecordRow(Schema):
    id: int
    version: int
    label: str  # the record shown as its display column
    cells: list[str]  # as shown


class RowsPage(Schema):
    table: TableRef
    columns: list[ColumnHead]
    rows: list[RecordRow]
    total: int
    rows_to_fix: int  # open rows waiting in the table's Rows to fix
    can_remove: bool  # the owner or an admin may send it to the trash
    can_change_columns: bool


def _viewable(request, table_id: int) -> Table:
    table = Table.objects.filter(pk=table_id).first()
    if table is None:
        raise NotFound()
    rights.require(request.user, "view", table)
    return table


@router.get("/tables/{table_id}/rows", response={200: RowsPage, **ERRORS})
def table_rows(request, table_id: Id, page: int = 1, page_size: int = 100):
    table = _viewable(request, table_id)
    page_size = max(1, min(page_size, 500))
    columns = list(table.columns.all())
    specs = [ColumnSpec.of_column(c) for c in columns]
    v = viewer(request)
    raw = _runtime_sql.select_rows(table.id, [c.id for c in columns], limit=page_size,
                                   offset=(max(page, 1) - 1) * page_size)
    shown_as = display_position(table, columns)
    # A link shows the linked record's label, never its id: one query per linked table.
    link_labels = {
        i: links.labels(c.link_to, [r[2 + i] for r in raw])
        for i, c in enumerate(columns) if c.type == "link" and c.link_to is not None
    }
    rows = []
    for r in raw:
        cells = [link_labels[i].get(val, "") if i in link_labels else show_value(val, spec, v)
                 for i, (val, spec) in enumerate(zip(r[2:], specs))]
        rows.append(RecordRow(id=r[0], version=r[1], label=cells[shown_as] if cells else "", cells=cells))
    return RowsPage(
        table=TableRef(id=table.id, name=table.name),
        columns=[ColumnHead(id=c.id, name=c.name, type=c.type) for c in columns],
        rows=rows,
        total=_runtime_sql.count_rows(table.id),
        rows_to_fix=table.rows_to_fix.filter(status="open").count(),
        can_remove=rights.can(request.user, "own", table),
        can_change_columns=rights.can(request.user, "change_columns", table),
    )


def display_position(table: Table, columns: list) -> int:
    """Which column a record shows as: the display column, else the key,
    else the first column."""
    for wanted in (table.display_column_id, table.key_column_id):
        for i, c in enumerate(columns):
            if c.id == wanted:
                return i
    return 0


# --- the trash ---------------------------------------------------------------

class Restored(Schema):
    id: int
    name: str
    note: str | None  # "Restored as “Suppliers (2)”: …" when the name was taken (V17)


class TrashedTable(Schema):
    id: int
    name: str
    module: str
    removed_by: str
    removed: str  # "1 Oct 10:42"


def _owned(request, table_id: int) -> Table:
    from featherbase.errors import Denied

    table = Table.objects.select_related("module").filter(pk=table_id).first()
    # A table in the trash is visible only to whoever may restore it (tables.rights).
    if table is None or not (rights.can(request.user, "view", table) or rights.can(request.user, "own", table)):
        raise NotFound()
    if not rights.can(request.user, "own", table):
        raise Denied("Only the table's owner or an admin can remove or restore it.")
    return table


@router.post("/tables/{table_id}/trash", response={200: TableRef, **ERRORS})
def trash_table(request, table_id: Id):
    from django.db import transaction

    from featherbase.errors import Refused
    from tables import schema

    table = _owned(request, table_id)
    if table.trashed_at is not None:
        raise Refused(f"{table.name} is already in the trash.")
    with transaction.atomic():
        schema.trash(table, request.user)
    return TableRef(id=table.id, name=table.name)


@router.post("/tables/{table_id}/restore", response={200: Restored, **ERRORS})
def restore_table(request, table_id: Id):
    from django.db import transaction

    from featherbase.errors import Refused
    from tables import schema

    table = _owned(request, table_id)
    if table.trashed_at is None:
        raise Refused(f"{table.name} isn't in the trash.")
    with transaction.atomic():
        note = schema.restore(table, request.user)
    return Restored(id=table.id, name=table.name, note=note)


@router.get("/trash", response={200: list[TrashedTable], **ERRORS})
def trash_list(request):
    """Tables in the trash that I could restore."""
    from imports.history import when

    tz = viewer(request).time_zone
    trashed = Table.objects.filter(trashed_at__isnull=False).select_related("module", "trashed_by")
    if not request.user.is_superuser:
        trashed = trashed.filter(rights__user=request.user, rights__own=True)
    return [TrashedTable(id=t.id, name=t.name, module=t.module.name,
                         removed_by=t.trashed_by.display_name if t.trashed_by else "", removed=when(t.trashed_at, tz))
            for t in trashed.order_by("-trashed_at")]


# --- columns -----------------------------------------------------------------

class NewColumnIn(Schema):
    name: str
    type: str = "text"


@router.post("/tables/{table_id}/columns", response={200: ColumnHead, **ERRORS})
def add_column(request, table_id: Id, payload: NewColumnIn):
    """Add a column by hand: refused at once while an import into the table runs."""
    from django.db import IntegrityError, transaction

    from featherbase.errors import Refused
    from tables import locks, schema
    from tables.keys import normalise_key
    from tables.values import TYPES

    table = _viewable(request, table_id)
    rights.require(request.user, "change_columns", table)
    name = payload.name.strip()
    if not name or len(name) > schema.NAME_LIMIT:
        raise Refused(f"Give the column a name of up to {schema.NAME_LIMIT} characters.", status=422)
    if payload.type not in TYPES or payload.type == "link":
        raise Refused("Choose the column's type.", status=422)
    with transaction.atomic():
        if not locks.try_import_shared(table.id):
            raise Refused(f"An import into {table.name} is running; try again in a moment.")
        if table.columns.filter(name_key=normalise_key(name)).exists():
            raise Refused(f"{table.name} already has a column called {name}.")
        try:
            column = schema.add_column(table, schema.NewColumn(name, payload.type), request.user)
        except IntegrityError:
            raise Refused(f"{table.name} already has a column called {name}.") from None
    return ColumnHead(id=column.id, name=column.name, type=column.type)
