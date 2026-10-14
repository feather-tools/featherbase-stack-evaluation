"""Rows to fix: see, fix, save, discard and group-fix waiting rows (design §9).

    listing(table, user, viewer, source=, problem=, status=) -> dict
    edit(row_id, typed, version, user, viewer) -> dict      typed: {column id: text}
    save(row_id, version, user, viewer) -> dict              "Fits now" → Save
    discard(row_id, reason, version, user, viewer) -> dict
    group_fix(table, fix_id, user, viewer, value=, row_ids=) -> dict
    recheck_touched(table_id, touched)                       records.on_saved, after commit

A waiting row is checked by the one reader (values.read) with the reading
its import used for each column, then by the table's own rules
(records.TableRules) against the live table. An edit, its check and the
save of the record happen in one transaction, holding the table's import
lock shared (waiting up to 3 s for a running import) and the row FOR
UPDATE (design review item 20). Only when the wait runs out is the edit
kept on its own, and the person told an import is running.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal

from django.db import IntegrityError, transaction

from accounts.viewer import Viewer
from featherbase.errors import Denied, NotFound, Refused
from imports.models import AddedRecord, ImportColumn
from rows_to_fix import cells
from rows_to_fix.models import Problem, RowToFix
from tables import locks, records, rights
from tables.keys import normalise_key
from tables.links import LinkLookup
from tables.models import Column, Table
from tables.values import ColumnSpec, DoesntFit, Reading, read
from tables.values.cells import BLANK_CELL, NUMBER, Cell
from tables.values.excel_format import general
from tables.values.shown import shown_text

RUNNING = "An import into {table} is running; try again in a moment."
CHANGED = "{name} changed this row while you were editing it. Your change wasn't saved."
FIXES_ON = {"round": ("has decimals", "has more decimals than"), "fill": ("is blank",),
            "add_option": ("isn't one of the options",), "long_text": ("is longer than 255 characters",)}
CHANGES_COLUMN = {"add_option", "long_text"}
# Reasons a save elsewhere can change: rows holding these are checked again after it.
KEY_REASONS = ("is also in row", "already exists", "matches no row in")


# --- rights -----------------------------------------------------------------

def can_fix(user, table) -> bool:
    """Fix, discard, be assigned: whoever can add or edit records (18c)."""
    return rights.can(user, "add", table) or rights.can(user, "edit", table)


def can_save(user, row: RowToFix) -> bool:
    """Saving needs the right for the row's action (V1, "Who can fix")."""
    return rights.can(user, "add" if row.action == RowToFix.Action.ADD else "edit", row.table)


def _viewable(table_id: int, user) -> Table:
    table = Table.objects.filter(pk=table_id).first()
    if table is None:
        raise NotFound()
    rights.require(user, "view", table)
    return table


# --- checking a row ---------------------------------------------------------

@dataclass
class Checked:
    values: dict[int, object] = field(default_factory=dict)  # by column id
    problems: list[dict] = field(default_factory=list)  # {"column_id", "column", "reason", "value"}


class _Context:
    """Per table: its columns, and for each import the reading of each column."""

    def __init__(self, table: Table, viewer: Viewer):
        self.table, self.viewer = table, viewer
        self.columns = list(table.columns.all())
        self._readings: dict[int, dict[int, ImportColumn]] = {}
        self._links: dict[int, LinkLookup] = {}

    def import_columns(self, source_id: int) -> dict[int, ImportColumn]:
        if source_id not in self._readings:
            self._readings[source_id] = {ic.column_id: ic for ic in
                                         ImportColumn.objects.filter(source_id=source_id, column__isnull=False)}
        return self._readings[source_id]

    def reading(self, source_id: int, column: Column) -> Reading:
        """The choices the import made for the column, or my own settings for
        one it didn't fill."""
        links = None
        if column.type == "link" and column.link_to_id:
            if column.link_to_id not in self._links:
                self._links[column.link_to_id] = LinkLookup(column.link_to)
            links = self._links[column.link_to_id]
        ic = self.import_columns(source_id).get(column.id)
        if ic is None:
            v = self.viewer
            return Reading(time_zone=v.time_zone, date_order=v.date_order, phone_country=v.country, links=links)
        kept = set(ic.kept_as_written or [])
        return Reading(time_zone=ic.time_zone or self.viewer.time_zone, date_order=ic.date_order or self.viewer.date_order,
                       phone_country=ic.phone_country, percent_reading=ic.percent_reading or "percentages",
                       keep_spaces="spaces" in kept, keep_links="links" in kept, keep_phones="phone numbers" in kept,
                       keep_spellings_apart="spellings" in kept, links=links)

    def file_position(self, source_id: int, column_id: int) -> int | None:
        ic = self.import_columns(source_id).get(column_id)
        return ic.position if ic else None


def _cell(row: RowToFix, column_id: int) -> Cell:
    entry = row.current.get(str(column_id))
    if entry is None:
        return BLANK_CELL
    if "typed" in entry:
        return Cell.text(entry["typed"])
    return cells.from_json(entry["held"])


def _written(cell: Cell) -> str:
    return "" if cell.is_blank else shown_text(cell)


def check(row: RowToFix, ctx: _Context) -> Checked:
    """Every cell read into its column, then the table's rules; value
    problems first, each in column order (V5)."""
    out = Checked()
    bad = set()
    for column in ctx.columns:
        cell = _cell(row, column.id)
        result = read(cell, ColumnSpec.of_column(column), ctx.reading(row.source_id, column))
        if isinstance(result, DoesntFit):
            bad.add(column.id)
            out.problems.append({"column_id": column.id, "column": column.name, "reason": result.reason,
                                 "value": cells.escape(_written(cell))})
        else:
            out.values[column.id] = result.value
    rules = records.TableRules.for_table(ctx.table)
    for p in rules.check([(row.row_number, out.values, bad)])[0]:
        out.problems.append({"column_id": p.key, "column": p.name, "reason": p.reason,
                             "value": cells.escape(_written(_cell(row, p.key))) if p.value is not None else ""})
    if not any(p["reason"] == "already exists" for p in out.problems):
        out.problems += _still_repeated(row, out, ctx)
    return out


def _still_repeated(row: RowToFix, checked: Checked, ctx: _Context) -> list[dict]:
    """A second file row with a key whose first row is still waiting keeps
    "is also in row <n>" (V15): the first row may yet be added."""
    out = []
    for p in row.problems:
        if not p["reason"].startswith("is also in row") or p["column_id"] not in checked.values:
            continue
        first = int(p["reason"].rsplit(" ", 1)[1])
        same_key = normalise_key(checked.values[p["column_id"]]) == normalise_key(cells.unescape(p["value"]) or "")
        if same_key and RowToFix.objects.filter(source_id=row.source_id, row_number=first,
                                                status=RowToFix.Status.OPEN).exists():
            out.append(p)
    return out


def _persist(row: RowToFix, checked: Checked, user) -> None:
    row.problems = checked.problems
    row.version += 1
    if user is not None:
        row.updated_by = user
    row.save()
    Problem.objects.filter(row=row).delete()
    Problem.objects.bulk_create([
        Problem(row=row, table_id=row.table_id, column_id=p["column_id"], reason=p["reason"],
                value_key=cells.problem_key(p["value"]))
        for p in checked.problems
    ])


def _save_record(row: RowToFix, checked: Checked, user, note: str = "") -> bool:
    """Save the row as its action, through the one row-save path; False if a
    unique index refused it (another save took the key first, V11)."""
    try:
        with transaction.atomic():
            saved = records.save_rows(row.table, [records.Add(checked.values, note=note)], user,
                                      source=records.Source(import_id=row.source_id))
    except IntegrityError:
        return False
    AddedRecord.objects.create(source_id=row.source_id, record_id=saved[0].record_id)
    row.status, row.record_id, row.fits_now = RowToFix.Status.ADDED, saved[0].record_id, False
    Problem.objects.filter(row=row).delete()
    row.save(update_fields=["status", "record_id", "fits_now", "updated_at"])
    return True


def _check_and_save(row: RowToFix, ctx: _Context, user, *, save_if_fits: bool, note: str = "") -> None:
    checked = check(row, ctx)
    _persist(row, checked, user)
    if checked.problems:
        if row.fits_now:
            row.fits_now = False
            row.save(update_fields=["fits_now"])
        return
    if save_if_fits and user is not None and can_save(user, row):
        if _save_record(row, checked, user, note):
            return
        checked = check(row, ctx)  # the key was taken meanwhile: "already exists"
        _persist(row, checked, user)
        return
    row.fits_now = True
    row.save(update_fields=["fits_now"])


# --- one row ----------------------------------------------------------------

def _locked_open_row(row_id: int, version: int):
    row = RowToFix.objects.select_for_update(of=("self",)).select_related("table", "updated_by", "source").get(pk=row_id)
    if row.status != RowToFix.Status.OPEN:
        raise Refused("This row has already been fixed or discarded.", status=409)
    if row.version != version:
        name = row.updated_by.first_name or row.updated_by.username if row.updated_by else "Someone"
        raise Refused(CHANGED.format(name=name), status=409)
    return row


def _row_for(row_id: int, user) -> RowToFix:
    row = RowToFix.objects.select_related("table").filter(pk=row_id).first()
    if row is None:
        raise NotFound()
    rights.require(user, "view", row.table)
    if not can_fix(user, row.table):
        raise Denied("You can't fix rows of this table.")
    return row


def _with_the_table(row: RowToFix, version: int, user, viewer: Viewer, change, *, save_if_fits=True):
    """Apply change(row), which may return a history note for the record, and
    check (and save) in one transaction holding the table's import lock
    shared; if a running import holds the table for longer than the wait,
    keep only the change, in its own transaction."""
    ctx = _Context(row.table, viewer)
    try:
        with transaction.atomic():
            locks.wait_for_imports(row.table_id)
            locked = _locked_open_row(row.pk, version)
            note = change(locked) or ""
            _check_and_save(locked, ctx, user, save_if_fits=save_if_fits, note=note)
            return locked
    except locks.ImportRunning:
        with transaction.atomic():
            locked = _locked_open_row(row.pk, version)
            change(locked)
            locked.version += 1
            locked.updated_by = user
            locked.save()
        raise Refused(RUNNING.format(table=row.table.name), status=409, row=row_out(locked, ctx)) from None


def _refused_with_row(exc: Refused, row_id: int, viewer: Viewer) -> Refused:
    """A conflict shows the row as it is now (design review item 23)."""
    if "row" not in exc.extra:
        current = RowToFix.objects.select_related("table").get(pk=row_id)
        exc.extra["row"] = row_out(current, _Context(current.table, viewer))
    return exc


def edit(row_id: int, typed: dict[int, str], version: int, user, viewer: Viewer) -> dict:
    row = _row_for(row_id, user)

    def change(r: RowToFix):
        known = {c.id for c in row.table.columns.all()}
        for column_id, text in typed.items():
            if int(column_id) not in known:
                raise Refused("That column isn't in this table.", status=422)
            r.current[str(int(column_id))] = {"typed": text}

    try:
        done = _with_the_table(row, version, user, viewer, change)
    except Refused as exc:
        raise _refused_with_row(exc, row_id, viewer) from None
    return row_out(done, _Context(done.table, viewer))


def save(row_id: int, version: int, user, viewer: Viewer) -> dict:
    row = _row_for(row_id, user)
    try:
        done = _with_the_table(row, version, user, viewer, lambda r: None)
    except Refused as exc:
        raise _refused_with_row(exc, row_id, viewer) from None
    return row_out(done, _Context(done.table, viewer))


def discard(row_id: int, reason: str, version: int, user, viewer: Viewer) -> dict:
    if not (reason or "").strip():
        raise Refused("Give a reason to discard the row.", status=422)
    row = _row_for(row_id, user)
    try:
        with transaction.atomic():
            locked = _locked_open_row(row.pk, version)
            locked.status, locked.discard_reason = RowToFix.Status.DISCARDED, reason.strip()
            locked.version += 1
            locked.updated_by = user
            locked.save()
            Problem.objects.filter(row=locked).delete()
    except Refused as exc:
        raise _refused_with_row(exc, row_id, viewer) from None
    return row_out(locked, _Context(locked.table, viewer))


# --- group fixes ------------------------------------------------------------

def fixes(table: Table, user, open_rows: list[RowToFix]) -> list[dict]:
    """A fix for each kind of problem that has one, over the open rows; a fix
    that changes a column only for people who can change the table's columns."""
    if not can_fix(user, table):
        return []
    change = rights.can(user, "change_columns", table)
    names = {c.id: c.name for c in table.columns.all()}
    found: dict[str, dict] = {}
    for row in open_rows:
        for p in row.problems:
            for kind, reasons in FIXES_ON.items():
                if not p["reason"].startswith(reasons) or p["column_id"] is None:
                    continue
                if kind in CHANGES_COLUMN and not change:
                    continue
                value = cells.unescape(p["value"])
                key = f"{kind}:{p['column_id']}" + (f":{value}" if kind == "add_option" else "")
                fix = found.setdefault(key, {"id": key, "kind": kind, "column_id": p["column_id"], "rows": 0,
                                             "value": value if kind == "add_option" else None})
                fix["rows"] += 1
    for fix in found.values():
        name = names.get(fix["column_id"], "")
        fix["label"] = {"round": f"Round all {fix['rows']}", "fill": "Fill all with…",
                        "add_option": f"Add {fix['value']} as an option", "long_text": f"Make {name} Long text"}[fix["kind"]]
    return sorted(found.values(), key=lambda f: f["id"])


def _rounded(row: RowToFix, column: Column) -> tuple[Cell, str] | None:
    """The held number rounded as the column allows, with its history note."""
    from tables.values._readers import number_from_text

    cell = _cell(row, column.id)
    n = Decimal(str(cell.value)) if cell.kind == NUMBER else number_from_text(cell.value) if cell.kind == "text" else None
    if n is None:
        return None
    places = 0 if column.type == "whole_number" else (column.decimal_places or 0)
    r = n.quantize(Decimal(1).scaleb(-places), rounding=ROUND_HALF_UP)
    return Cell(NUMBER, int(r) if places == 0 else float(r), cell.format), f"rounded {general(n)} to {general(r)}"


def group_fix(table_id: int, fix_id: str, user, viewer: Viewer, value: str | None = None,
              row_ids: list[int] | None = None) -> dict:
    table = _viewable(table_id, user)
    if not can_fix(user, table):
        raise Denied("You can't fix rows of this table.")
    kind, _, rest = fix_id.partition(":")
    column_id, _, option = rest.partition(":")
    if kind not in FIXES_ON or not column_id.isdigit():
        raise Refused("That fix isn't offered.", status=422)
    column = table.columns.filter(pk=int(column_id)).first()
    if column is None:
        raise NotFound()
    if kind in CHANGES_COLUMN:
        rights.require(user, "change_columns", table)
        _change_column(table, column, kind, option)
    if kind == "fill" and not (value or "").strip() and column.default is None:
        raise Refused("Type the value to fill with.", status=422)
    from django.db.models import Q

    with_problem = Q()
    for reason in FIXES_ON[kind]:
        with_problem |= Q(problem_rows__reason__startswith=reason)
    rows = RowToFix.objects.filter(with_problem, table=table, status=RowToFix.Status.OPEN,
                                   problem_rows__column=column)
    if kind == "add_option":
        rows = rows.filter(problem_rows__value_key=cells.escape(normalise_key(option)))
    if row_ids:
        rows = rows.filter(pk__in=row_ids)

    def change(r: RowToFix) -> str | None:
        if kind == "round" and (rounded := _rounded(r, column)):
            r.current[str(column.id)] = {"held": cells.to_json(rounded[0])}
            return rounded[1]
        if kind == "fill":
            r.current[str(column.id)] = {"typed": (value or "").strip() or str(column.default)}
        return None

    saved = still = 0
    for row in rows.distinct().order_by("source_id", "row_number"):
        try:
            done = _with_the_table(row, row.version, user, viewer, change)
        except Refused:
            still += 1
            continue
        saved += done.status == RowToFix.Status.ADDED
        still += done.status == RowToFix.Status.OPEN
    return {"saved": saved, "still_open": still}


def _change_column(table: Table, column: Column, kind: str, option: str) -> None:
    """A group fix that changes the column: refused at once while an import
    into the table runs (design §8.1)."""
    with transaction.atomic():
        if not locks.try_import_shared(table.id):
            raise Refused(RUNNING.format(table=table.name))
        if kind == "add_option" and option and option not in (column.options or []):
            column.options = [*(column.options or []), option]
            column.save(update_fields=["options"])
        elif kind == "long_text" and column.type == "text":
            column.type = "long_text"
            column.save(update_fields=["type"])


# --- rechecks after a save elsewhere ---------------------------------------

def recheck_touched(table_id: int, touched: dict[int, set[str]]) -> None:
    """After a save commits: open rows whose key, unique or link problem names
    a value it wrote are checked again and their problems kept; a row that
    now fits shows "Fits now" and is never saved by itself (design §9.3)."""
    table = Table.objects.filter(pk=table_id).first()
    if table is None:
        return
    from django.db.models import Q

    q = Q()
    for column_id, keys in touched.items():
        q |= Q(column_id=column_id, value_key__in=[cells.escape(k) for k in keys])
    candidates = (Problem.objects.filter(q, table_id=table_id).filter(
        Q(reason__startswith="is also in row") | Q(reason="already exists")).values_list("row_id", flat=True))
    ctx = _Context(table, _system_viewer())
    for row_id in sorted(set(candidates)):
        with transaction.atomic():
            row = RowToFix.objects.select_for_update(skip_locked=True).filter(pk=row_id, status="open").first()
            if row is not None:  # a row being edited is skipped: its editor's save checks it anyway
                _check_and_save(row, ctx, None, save_if_fits=False)


def _system_viewer() -> Viewer:
    return Viewer()


# --- showing rows -----------------------------------------------------------

def reason_of(problems: list[dict]) -> str:
    """"Rating: “n/a” isn't a whole number; Supplier name: is blank"."""
    parts = []
    for p in problems:
        value = cells.unescape(p["value"])
        parts.append(f"{p['column']}: “{value}” {p['reason']}" if value else f"{p['column']}: {p['reason']}")
    return "; ".join(parts)


def row_out(row: RowToFix, ctx: _Context) -> dict:
    problem_of = {p["column_id"]: p["reason"] for p in row.problems}
    out_cells = []
    for column in ctx.columns:
        position = ctx.file_position(row.source_id, column.id)
        original = row.original.get(str(position)) if position else None
        out_cells.append({
            "column_id": column.id, "column": column.name,
            "shown": _written(_cell(row, column.id)),
            "original": _written(cells.from_json(original)) if original else "",
            "problem": problem_of.get(column.id),
        })
    return {
        "id": row.id, "row_number": row.row_number, "import_id": row.source_id, "file_name": row.source.file_name,
        "action": row.action, "action_label": row.get_action_display(), "status": row.status,
        "version": row.version, "fits_now": row.fits_now, "record_id": row.record_id,
        "discard_reason": row.discard_reason, "reason": reason_of(row.problems),
        "problems": [{**p, "value": cells.unescape(p["value"])} for p in row.problems], "cells": out_cells,
    }


def filtered(table: Table, *, source: int | None = None, problem: str | None = None, status: str = "open"):
    rows = RowToFix.objects.filter(table=table, status=status).select_related("source", "updated_by")
    if source:
        rows = rows.filter(source_id=source)
    if problem:
        rows = rows.filter(problem_rows__reason=problem).distinct()
    return rows.order_by("source_id", "row_number")


def listing(table_id: int, user, viewer: Viewer, *, source=None, problem=None, status="open",
            page: int = 1, page_size: int = 100) -> dict:
    table = _viewable(table_id, user)
    ctx = _Context(table, viewer)
    rows = filtered(table, source=source, problem=problem, status=status)
    total = rows.count()
    start = (max(page, 1) - 1) * page_size
    shown = list(rows[start:start + page_size])
    open_rows = list(filtered(table))
    return {
        "columns": [{"id": c.id, "name": c.name} for c in ctx.columns],
        "rows": [row_out(r, ctx) for r in shown],
        "total": total,
        "open_count": len(open_rows),
        "imports": [{"id": i, "file_name": n} for i, n in sorted({(r.source_id, r.source.file_name) for r in open_rows})],
        "problems": sorted({p["reason"] for r in open_rows for p in r.problems}),
        "fixes": fixes(table, user, open_rows),
        "can_fix": can_fix(user, table),
        "can_change_columns": rights.can(user, "change_columns", table),
    }
