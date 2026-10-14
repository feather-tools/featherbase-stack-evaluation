"""Rows to fix: see, fix, save, discard and group-fix waiting rows (design §9).

    listing(table, user, viewer, source=, problem=, status=, page=) -> dict
    edit(row_id, typed, version, user, viewer) -> dict      typed: {column id: text}
    save(row_id, version, user, viewer) -> dict              "Fits now" → Save
    discard(row_id, reason, version, user, viewer) -> dict
    group_fix(table, fix_id, user, viewer, value=, row_ids=) -> dict
    recheck_touched(table_id, touched)                       records.on_saved, after commit

A waiting row is checked by the one reader (values.read) with the reading
its import used for each column, then by the table's own rules
(records.TableRules) against the live table. Changing rows, checking them
and saving the ones that fit happen in one transaction per batch, holding
the table's import lock shared (waiting up to 3 s for a running import) and
the rows FOR UPDATE (design review item 20): one row for an edit, up to
BATCH rows for a group fix or a recheck, each batch checked with one query
per key column and saved with one call to the row-save path. Only when the
wait runs out is an edit kept on its own, and the person told an import is
running.

The list is paged on the server, and everything it shows beside the page
(counts, filters, the fixes on offer) comes from the Problem index, so its
cost doesn't grow with the number of waiting rows (VERIFY-2 D16).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal

import json

from django.db import IntegrityError, connection, transaction
from django.db.models import Count, Min, Q

from accounts.models import User
from accounts.viewer import Viewer
from featherbase.errors import Denied, NotFound, Refused
from imports.models import AddedRecord, Import, ImportColumn
from rows_to_fix import cells
from rows_to_fix.models import Problem, RowComment, RowToFix
from rows_to_fix.waiting import problem_of
from tables import locks, records, rights
from tables.keys import normalise_key
from tables.links import LinkLookup
from tables.models import Column, Table
from tables.values import ColumnSpec, DoesntFit, Reading, read, reasons
from tables.values.cells import BLANK_CELL, NUMBER, TEXT, Cell
from tables.values.excel_format import general
from tables.values.shown import written
from imports.history import when

RUNNING = "An import into {table} is running; try again in a moment."
CHANGED = "{name} changed this row while you were editing it. Your change wasn't saved."
# A row whose save lost a race and that, checked again, shows no other problem.
LOST_RACE = {"column_id": None, "column": "", "reason": "Someone else saved a row like this first; check it again.",
             "value": ""}
PAGE_SIZE = 100
BATCH = 500
# The group fixes, by the code of the problem each fixes; some change the column.
FIXES = {"round": reasons.DECIMALS, "fill": reasons.BLANK, "add_option": reasons.NOT_OPTION,
         "long_text": reasons.TOO_LONG}
CHANGES_COLUMN = {"add_option", "long_text"}
# Problems a save elsewhere can change: rows holding these are checked again after it.
KEY_CODES = (reasons.REPEATED, reasons.EXISTS)
LINK_CODES = (reasons.NO_LINK,)


# --- rights -----------------------------------------------------------------

def can_fix(user, table) -> bool:
    """Fix, discard, be assigned: whoever can add or edit records (18c)."""
    return rights.can(user, "add", table) or rights.can(user, "edit", table)


def can_save(user, row: RowToFix, table: Table) -> bool:
    """Saving needs the right for the row's action (V1, "Who can fix")."""
    return user is not None and rights.can(user, "add" if row.action == RowToFix.Action.ADD else "edit", table)


def _viewable(table_id: int, user) -> Table:
    table = Table.objects.filter(pk=table_id).first()
    if table is None:
        raise NotFound()
    rights.require(user, "view", table)
    return table


# --- checking rows ----------------------------------------------------------

@dataclass
class Checked:
    values: dict[int, object] = field(default_factory=dict)  # by column id
    problems: list[dict] = field(default_factory=list)  # {"column_id", "column", "reason", "value"}


class _Context:
    """Per table: its columns, and for each import the reading of each column."""

    def __init__(self, table: Table, viewer: Viewer):
        self.table, self.viewer = table, viewer
        self.columns = list(table.columns.all())
        self._import_columns: dict[int, dict[int, ImportColumn]] = {}
        self._readings: dict[tuple[int, int], Reading] = {}
        self._links: dict[int, LinkLookup] = {}
        self._file_names: dict[int, str] = {}
        self._match_columns: dict[int, int | None] = {}

    def match_column(self, source_id: int) -> int | None:
        """The column the row's import matched on, for a row that updates."""
        if source_id not in self._match_columns:
            self._match_columns[source_id] = (Import.objects.filter(pk=source_id)
                                              .values_list("match_column_id", flat=True)[0])
        return self._match_columns[source_id]

    def import_columns(self, source_id: int) -> dict[int, ImportColumn]:
        if source_id not in self._import_columns:
            self._import_columns[source_id] = {
                ic.column_id: ic for ic in ImportColumn.objects.filter(source_id=source_id, column__isnull=False)}
        return self._import_columns[source_id]

    def reading(self, source_id: int, column: Column) -> Reading:
        """The choices the import made for the column, or my own settings for
        one it didn't fill."""
        key = (source_id, column.id)
        if key not in self._readings:
            self._readings[key] = self._reading(source_id, column)
        return self._readings[key]

    def _reading(self, source_id: int, column: Column) -> Reading:
        links = None
        if column.type == "link" and column.link_to_id:
            if column.link_to_id not in self._links:
                self._links[column.link_to_id] = LinkLookup(column.link_to)
            links = self._links[column.link_to_id]
        ic = self.import_columns(source_id).get(column.id)
        v = self.viewer
        if ic is None:
            return Reading(time_zone=v.time_zone, date_order=v.date_order, phone_country=v.country, links=links)
        kept = set(ic.kept_as_written or [])
        return Reading(time_zone=ic.time_zone or v.time_zone, date_order=ic.date_order or v.date_order,
                       phone_country=ic.phone_country, percent_reading=ic.percent_reading or "percentages",
                       keep_spaces="spaces" in kept, keep_links="links" in kept, keep_phones="phone numbers" in kept,
                       keep_spellings_apart="spellings" in kept, links=links)

    def file_position(self, source_id: int, column_id: int) -> int | None:
        ic = self.import_columns(source_id).get(column_id)
        return ic.position if ic else None

    def file_name(self, source_id: int) -> str:
        if source_id not in self._file_names:
            self._file_names[source_id] = Import.objects.filter(pk=source_id).values_list("file_name", flat=True)[0]
        return self._file_names[source_id]

    def prime_links(self, rows: list[RowToFix]) -> None:
        """Load the linked records a batch of rows names, one query per linked table."""
        for column in self.columns:
            if column.type == "link" and column.link_to_id:
                lookup = self._reading(rows[0].source_id, column).links if rows else None
                if lookup is not None:
                    lookup.prime([written(_cell(r, column.id)) for r in rows])


def _cell(row: RowToFix, column_id: int) -> Cell:
    entry = row.current.get(str(column_id))
    if entry is None:
        return BLANK_CELL
    if "typed" in entry:
        return Cell.text(entry["typed"])
    return cells.from_json(entry["held"])


def check_rows(rows: list[RowToFix], ctx: _Context) -> list[Checked]:
    """Every cell read into its column, then the table's rules over the rows
    together (one key query per key column); value problems first, each in
    column order (V5)."""
    if not rows:
        return []
    ctx.prime_links(rows)
    out, bad = [], []
    for row in rows:
        checked, problem_columns = Checked(), set()
        for column in ctx.columns:
            cell = _cell(row, column.id)
            result = read(cell, ColumnSpec.of_column(column), ctx.reading(row.source_id, column))
            if isinstance(result, DoesntFit):
                problem_columns.add(column.id)
                checked.problems.append({"column_id": column.id, "column": column.name, "reason": result.reason,
                                         "value": cells.escape(written(cell))})
            else:
                checked.values[column.id] = result.value
        out.append(checked)
        bad.append(problem_columns)
    _match(rows, out, ctx)
    rule_problems = records.TableRules.for_table(ctx.table).check(
        [(r.row_number, c.values, b, r.action, r.matched_record_id) for r, c, b in zip(rows, out, bad)])
    for row, checked, problems in zip(rows, out, rule_problems):
        for p in problems:
            checked.problems.append({"column_id": p.key, "column": p.name, "reason": p.reason,
                                     "value": cells.escape(written(_cell(row, p.key))) if p.value is not None else ""})
        if not any(reasons.code_of(p["reason"]) == reasons.EXISTS for p in checked.problems):
            checked.problems += _still_repeated(row, checked)
    return out


def _match(rows: list[RowToFix], checked: list[Checked], ctx: _Context) -> None:
    """A row that updates is matched again, on its import's match column, as
    it is now: a corrected key finds its record; one that matches nothing
    says so (spreadsheet-import, "A key that matches nothing")."""
    by_column: dict[int, list[tuple[RowToFix, Checked]]] = {}
    for row, c in zip(rows, checked):
        if row.action == RowToFix.Action.UPDATE and (mc := ctx.match_column(row.source_id)):
            by_column.setdefault(mc, []).append((row, c))
    for mc, pairs in by_column.items():
        matched = records.match(ctx.table, mc, [c.values.get(mc) for _, c in pairs])
        column = next(col for col in ctx.columns if col.id == mc)
        for row, c in pairs:
            key = c.values.get(mc)
            row.matched_record_id = matched.get(normalise_key(key)) if key not in (None, "") else None
            if key not in (None, "") and row.matched_record_id is None and not any(
                    p["column_id"] == mc for p in c.problems):
                c.problems.append({"column_id": mc, "column": column.name,
                                   "reason": reasons.matches_no_row_in(ctx.table.name),
                                   "value": cells.escape(written(_cell(row, mc)))})


def _still_repeated(row: RowToFix, checked: Checked) -> list[dict]:
    """A second file row with the same key keeps "is also in row <n>" (V15):
    a row that updates keeps it until its key is changed, since its first row
    already updated that record (VERIFY-3 D26); a row to be added keeps it
    while its first row is still waiting and may yet be added."""
    out = []
    for p in row.problems:
        if reasons.code_of(p["reason"]) != reasons.REPEATED or p["column_id"] not in checked.values:
            continue
        if any(q["column_id"] == p["column_id"] for q in checked.problems):
            continue  # the rules already said something about this key
        first = int(p["reason"].rsplit(" ", 1)[1])
        same_key = normalise_key(checked.values[p["column_id"]]) == normalise_key(cells.unescape(p["value"]) or "")
        if same_key and (row.action == RowToFix.Action.UPDATE or RowToFix.objects.filter(
                source_id=row.source_id, row_number=first, status=RowToFix.Status.OPEN).exists()):
            out.append(p)
    return out


# --- changing, checking and saving rows, a batch at a time ---------------------

def _lock_open(ids: list[int], *, skip_locked: bool) -> list[RowToFix]:
    return list(RowToFix.objects.select_for_update(of=("self",), skip_locked=skip_locked)
                .filter(pk__in=ids, status=RowToFix.Status.OPEN).order_by("source_id", "row_number"))


def _apply(rows: list[RowToFix], ctx: _Context, user, *, save_if_fits: bool, notes: dict[int, str]) -> None:
    """Check the rows and keep their problems; save, as their action, those
    that fit and that the user may save (a recheck saves nothing: a row that
    starts to fit shows "Fits now"). Inside the caller's transaction."""
    table = ctx.table
    checked = check_rows(rows, ctx)
    fitting = [(r, c) for r, c in zip(rows, checked)
               if not c.problems and save_if_fits and can_save(user, r, table)]
    saved_ids = _save(fitting, ctx, user, notes) if fitting else {}
    # A fitting row the save path couldn't save lost a race for a key (V11):
    # checked again now that the other save is committed, it keeps the reason.
    lost = [i for i, (r, c) in enumerate(zip(rows, checked))
            if not c.problems and save_if_fits and can_save(user, r, table) and r.pk not in saved_ids]
    if lost:
        for i, again in zip(lost, check_rows([rows[i] for i in lost], ctx)):
            checked[i] = again if again.problems else Checked(again.values, [LOST_RACE])
    for row, c in zip(rows, checked):
        row.version += 1
        if user is not None:
            row.updated_by = user
        if row.pk in saved_ids:
            done = RowToFix.Status.UPDATED if row.action == RowToFix.Action.UPDATE else RowToFix.Status.ADDED
            row.status, row.record_id, row.fits_now, row.problems = done, saved_ids[row.pk], False, []
        else:
            row.problems, row.fits_now = c.problems, not c.problems
    _write(rows)
    Problem.objects.filter(row__in=rows).delete()
    Problem.objects.bulk_create([problem_of(r, p) for r in rows if r.status == RowToFix.Status.OPEN for p in r.problems])


def _write(rows: list[RowToFix]) -> None:
    """Write a batch of waiting rows back in one statement. Django's
    bulk_update builds a CASE per field and row, which took 2.5 s per 2,000
    rows (VERIFY-2 D16); one UPDATE … FROM unnest(…) takes milliseconds."""
    if not rows:
        return
    with connection.cursor() as c:
        c.execute(
            f"UPDATE {RowToFix._meta.db_table} AS r SET current = v.current::jsonb, problems = v.problems::jsonb, "
            "fits_now = v.fits_now, status = v.status, record_id = v.record_id, version = v.version, "
            "updated_by_id = v.updated_by_id, matched_record_id = v.matched_record_id, updated_at = now() "
            "FROM (SELECT unnest(%s::bigint[]) AS id, unnest(%s::text[]) AS current, unnest(%s::text[]) AS problems, "
            "unnest(%s::boolean[]) AS fits_now, unnest(%s::text[]) AS status, unnest(%s::bigint[]) AS record_id, "
            "unnest(%s::integer[]) AS version, unnest(%s::bigint[]) AS updated_by_id, "
            "unnest(%s::bigint[]) AS matched_record_id) AS v WHERE r.id = v.id",
            [[r.pk for r in rows], [json.dumps(r.current) for r in rows], [json.dumps(r.problems) for r in rows],
             [r.fits_now for r in rows], [r.status for r in rows], [r.record_id for r in rows],
             [r.version for r in rows], [r.updated_by_id for r in rows], [r.matched_record_id for r in rows]],
        )


def _draft(row: RowToFix, c: Checked, ctx: _Context, notes: dict[int, str]):
    """The row as its action: an add, or an update of its matched record
    writing what it holds, never the match column (V7)."""
    note = notes.get(row.pk, "")
    if row.action == RowToFix.Action.UPDATE:
        mc = ctx.match_column(row.source_id)
        return records.Update(row.matched_record_id, {k: v for k, v in c.values.items() if v is not None and k != mc},
                              note=note)
    return records.Add(c.values, note=note)


def _save(fitting: list[tuple[RowToFix, Checked]], ctx: _Context, user, notes: dict[int, str]) -> dict[int, int]:
    """Save rows through the one row-save path, one call per import (whose
    history names it); if a unique index refuses a call (another save took a
    key first), row by row, and the losers stay waiting with "already
    exists" (V11). Returns {row id: record id}."""
    try:
        pairs = []
        with transaction.atomic():
            for source_id in sorted({r.source_id for r, _ in fitting}):
                group = [(r, c) for r, c in fitting if r.source_id == source_id]
                saved = records.save_rows(ctx.table, [_draft(r, c, ctx, notes) for r, c in group], user,
                                          source=records.Source(import_id=source_id))
                pairs += list(zip((r for r, _ in group), saved))
    except IntegrityError:
        pairs = []
        for row, c in fitting:
            try:
                with transaction.atomic():
                    saved = records.save_rows(ctx.table, [_draft(row, c, ctx, notes)], user,
                                              source=records.Source(import_id=row.source_id))
                pairs.append((row, saved[0]))
            except IntegrityError:
                continue
    AddedRecord.objects.bulk_create([AddedRecord(source_id=r.source_id, record_id=s.record_id)
                                     for r, s in pairs if s.action == "added"])
    return {r.pk: s.record_id for r, s in pairs}


# --- one row ----------------------------------------------------------------

def _row_for(row_id: int, user) -> RowToFix:
    row = RowToFix.objects.select_related("table").filter(pk=row_id).first()
    if row is None:
        raise NotFound()
    rights.require(user, "view", row.table)
    if not can_fix(user, row.table):
        raise Denied("You can't fix rows of this table.")
    return row


def _locked_open_row(row_id: int, version: int) -> RowToFix:
    rows = _lock_open([row_id], skip_locked=False)
    if not rows:
        raise Refused("This row has already been fixed or discarded.", status=409)
    row = rows[0]
    if row.version != version:
        # Read who changed it after the lock: a join made before the wait is stale (D15).
        who = User.objects.filter(pk=row.updated_by_id).first()
        raise Refused(CHANGED.format(name=(who.first_name or who.username) if who else "Someone"), status=409)
    return row


UNDOING = "This import is being undone; try again in a moment."


def _hold_imports(source_ids, table: Table) -> None:
    """The rows' Import rows FOR SHARE, so an undo (FOR UPDATE) and a fix
    never interleave (design review item 26, Adonis R8); then refuse if the
    table went to the trash meanwhile. Waits as long as the transaction's
    lock_timeout, at most 3 s."""
    from django.db import OperationalError
    from psycopg import errors

    with connection.cursor() as c:
        c.execute(f"SET LOCAL lock_timeout = '{locks.RUNNING_IMPORT_WAIT}'")
        try:
            c.execute(f"SELECT id FROM {Import._meta.db_table} WHERE id = ANY(%s) ORDER BY id FOR SHARE",
                      [sorted(set(source_ids))])
        except OperationalError as exc:
            if isinstance(exc.__cause__, errors.LockNotAvailable):
                raise Refused(UNDOING) from None
            raise
    if Table.objects.filter(pk=table.pk, trashed_at__isnull=False).exists():
        raise Refused(f"{table.name} is in the trash.")


def _one_row(row: RowToFix, version: int, user, viewer: Viewer, change) -> RowToFix:
    """Apply change(row) and check (and save) it in one transaction holding
    the table's import lock shared; if a running import holds the table for
    longer than the wait, keep only the change, in its own transaction."""
    ctx = _Context(row.table, viewer)
    try:
        with transaction.atomic():
            locks.wait_for_imports(row.table_id)
            _hold_imports([row.source_id], row.table)
            locked = _locked_open_row(row.pk, version)
            note = change(locked) or ""
            _apply([locked], ctx, user, save_if_fits=True, notes={locked.pk: note})
            return locked
    except locks.ImportRunning:
        with transaction.atomic():
            locked = _locked_open_row(row.pk, version)
            change(locked)
            # Checked as it now is, but not saved: the import holds the table (D32).
            _apply([locked], ctx, user, save_if_fits=False, notes={})
        raise Refused(RUNNING.format(table=row.table.name), status=409, row=row_out(locked, ctx, user)) from None


def _refused_with_row(exc: Refused, row_id: int, user, viewer: Viewer) -> Refused:
    """A conflict shows the row as it is now (design review item 23)."""
    if "row" not in exc.extra:
        current = RowToFix.objects.select_related("table").get(pk=row_id)
        exc.extra["row"] = row_out(current, _Context(current.table, viewer), user)
    return exc


def edit(row_id: int, typed: dict[int, str], version: int, user, viewer: Viewer) -> dict:
    row = _row_for(row_id, user)
    known = {c.id for c in row.table.columns.all()}
    if any(int(c) not in known for c in typed):
        raise Refused("That column isn't in this table.", status=422)

    def change(r: RowToFix):
        for column_id, text in typed.items():
            r.current[str(int(column_id))] = {"typed": text}

    try:
        done = _one_row(row, version, user, viewer, change)
    except Refused as exc:
        raise _refused_with_row(exc, row_id, user, viewer) from None
    return row_out(done, _Context(done.table, viewer), user)


def save(row_id: int, version: int, user, viewer: Viewer) -> dict:
    row = _row_for(row_id, user)
    if not can_save(user, row, row.table):
        verb = "add records to" if row.action == RowToFix.Action.ADD else "edit records of"
        raise Denied(f"You can't {verb} this table.")
    try:
        done = _one_row(row, version, user, viewer, lambda r: None)
    except Refused as exc:
        raise _refused_with_row(exc, row_id, user, viewer) from None
    return row_out(done, _Context(done.table, viewer), user)


def discard(row_id: int, reason: str, version: int, user, viewer: Viewer) -> dict:
    if not (reason or "").strip():
        raise Refused("Give a reason to discard the row.", status=422)
    row = _row_for(row_id, user)
    try:
        with transaction.atomic():
            _hold_imports([row.source_id], row.table)
            locked = _locked_open_row(row.pk, version)
            locked.status, locked.discard_reason = RowToFix.Status.DISCARDED, reason.strip()
            locked.version += 1
            locked.updated_by = user
            locked.save()
            Problem.objects.filter(row=locked).delete()
    except Refused as exc:
        raise _refused_with_row(exc, row_id, user, viewer) from None
    return row_out(locked, _Context(locked.table, viewer), user)


# --- group fixes ------------------------------------------------------------

def fixes(table: Table, user) -> list[dict]:
    """A fix for each kind of problem that has one, over the open rows (from
    the Problem index); a fix that changes a column only for people who can
    change the table's columns."""
    if not can_fix(user, table):
        return []
    change = rights.can(user, "change_columns", table)
    names = {c.id: c.name for c in table.columns.all()}
    out = []
    for kind, code in FIXES.items():
        if kind in CHANGES_COLUMN and not change:
            continue
        group = ["column_id", "value_key"] if kind == "add_option" else ["column_id"]
        found = (Problem.objects.filter(table=table, code=code, column__isnull=False).values(*group)
                 .annotate(rows=Count("row", distinct=True), value=Min("value")).order_by(*group))
        for f in found:
            value = cells.unescape(f["value"]) if kind == "add_option" else None
            fix_id = f"{kind}:{f['column_id']}" + (f":{value}" if kind == "add_option" else "")
            label = {"round": f"Round all {f['rows']:,}", "fill": "Fill all with…",
                     "add_option": f"Add {value} as an option",
                     "long_text": f"Make {names.get(f['column_id'], '')} Long text"}[kind]
            out.append({"id": fix_id, "kind": kind, "column_id": f["column_id"], "rows": f["rows"], "value": value,
                        "label": label})
    return sorted(out, key=lambda f: f["id"])


def _rounded(row: RowToFix, column: Column) -> tuple[Cell, str] | None:
    """The held number rounded as the column allows, with its history note."""
    from tables.values._readers import number_from_text

    cell = _cell(row, column.id)
    n = Decimal(str(cell.value)) if cell.kind == NUMBER else number_from_text(cell.value) if cell.kind == TEXT else None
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
    if kind not in FIXES or not column_id.isdigit():
        raise Refused("That fix isn't offered.", status=422)
    column = table.columns.filter(pk=int(column_id)).first()
    if column is None:
        raise NotFound()
    if kind in CHANGES_COLUMN:
        rights.require(user, "change_columns", table)
    if kind == "fill" and not (value or "").strip() and column.default is None:
        raise Refused("Type the value to fill with.", status=422)
    if kind in CHANGES_COLUMN:
        _change_column(table, column, kind, option)
    problems = Problem.objects.filter(table=table, code=FIXES[kind], column=column)
    if kind == "add_option":
        problems = problems.filter(value_key=cells.escape(normalise_key(option)))
    ids = sorted(set(problems.values_list("row_id", flat=True)))
    if row_ids:
        ids = sorted(set(ids) & set(row_ids))
    fill = (value or "").strip() or (str(column.default) if column.default is not None else "")

    def change(r: RowToFix) -> str | None:
        if kind == "round" and (rounded := _rounded(r, column)):
            r.current[str(column.id)] = {"held": cells.to_json(rounded[0])}
            return rounded[1]
        if kind == "fill":
            r.current[str(column.id)] = {"typed": fill}
        return None

    ctx = _Context(table, viewer)
    saved = 0
    for start in range(0, len(ids), BATCH):
        try:
            with transaction.atomic():
                locks.wait_for_imports(table.id)
                batch = ids[start:start + BATCH]
                _hold_imports(RowToFix.objects.filter(pk__in=batch).values_list("source_id", flat=True).distinct(),
                              table)
                rows = _lock_open(batch, skip_locked=True)  # a row being edited is left
                notes = {r.pk: change(r) or "" for r in rows}
                _apply(rows, ctx, user, save_if_fits=True, notes=notes)
        except locks.ImportRunning:
            raise Refused(RUNNING.format(table=table.name)) from None
        saved += sum(r.status in (RowToFix.Status.ADDED, RowToFix.Status.UPDATED) for r in rows)
    still = RowToFix.objects.filter(pk__in=ids, status=RowToFix.Status.OPEN).count()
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
    """After a save commits: open rows whose key or link problem names a value
    it wrote are checked again and their problems kept, in this table (a
    repeated or existing key) and in tables linking to it (a link that
    matched no row). A row that now fits shows "Fits now" and is never saved
    by itself (design §9.3)."""
    keys_by_column = {cid: [cells.escape(k) for k in keys] for cid, keys in touched.items() if keys}
    if not keys_by_column:
        return
    same_table = Q()
    for column_id, keys in keys_by_column.items():
        same_table |= Q(column_id=column_id, value_key__in=keys)
    all_keys = sorted({k for keys in keys_by_column.values() for k in keys})
    found = Problem.objects.filter(
        (Q(table_id=table_id, code__in=(*KEY_CODES, reasons.NO_LINK)) & same_table)
        | Q(code__in=LINK_CODES, column__link_to_id=table_id, value_key__in=all_keys))
    by_table: dict[int, set[int]] = {}
    for t, r in found.values_list("table_id", "row_id"):
        by_table.setdefault(t, set()).add(r)
    for t, row_ids in by_table.items():
        table = Table.objects.get(pk=t)
        ctx = _Context(table, Viewer())
        ids = sorted(row_ids)
        for start in range(0, len(ids), BATCH):
            with transaction.atomic():
                # A row being edited is skipped: its editor's save checks it anyway.
                rows = _lock_open(ids[start:start + BATCH], skip_locked=True)
                _apply(rows, ctx, None, save_if_fits=False, notes={})


# --- showing rows -----------------------------------------------------------

def reason_of(problems: list[dict]) -> str:
    """"Rating: “n/a” isn't a whole number; Supplier name: is blank"."""
    parts = []
    for p in problems:
        value = cells.unescape(p["value"])
        parts.append(f"{p['column']}: “{value}” {p['reason']}" if value else f"{p['column']}: {p['reason']}")
    return "; ".join(parts)


def _held(cell: Cell) -> str | None:
    """A held number's own value, when its format shows something else (3.5
    shown as 4): so the person can see what the file really holds."""
    if cell.kind == NUMBER:
        own = general(cell.value)
        return own if own != written(cell) else None
    return None


def row_out(row: RowToFix, ctx: _Context, user) -> dict:
    problem_of_column = {p["column_id"]: p["reason"] for p in row.problems}
    out_cells = []
    for column in ctx.columns:
        position = ctx.file_position(row.source_id, column.id)
        original = row.original.get(str(position)) if position else None
        cell = _cell(row, column.id)
        out_cells.append({
            "column_id": column.id, "column": column.name, "shown": written(cell),
            "original": written(cells.from_json(original)) if original else "",
            "held": _held(cell), "problem": problem_of_column.get(column.id),
        })
    return {
        "id": row.id, "row_number": row.row_number, "import_id": row.source_id,
        "file_name": ctx.file_name(row.source_id), "action": row.action, "action_label": row.get_action_display(),
        "status": row.status, "version": row.version, "fits_now": row.fits_now,
        "can_save": row.status == RowToFix.Status.OPEN and can_save(user, row, ctx.table),
        "record_id": row.record_id, "discard_reason": row.discard_reason, "reason": reason_of(row.problems),
        "problems": [{**p, "value": cells.unescape(p["value"])} for p in row.problems], "cells": out_cells,
        "assignee": _person(row.assignee) if row.assignee_id else None,
        "comments": [{"by": c.by.display_name, "when": when(c.at, ctx.viewer.time_zone), "text": c.text}
                     for c in row.comments.all()],
    }


def _person(user) -> dict:
    return {"id": user.id, "name": user.display_name}


def filtered(table: Table, *, source: int | None = None, problem: str | None = None, status: str = "open",
             assignee: int | None = None):
    rows = RowToFix.objects.filter(table=table, status=status)
    if assignee:
        rows = rows.filter(assignee_id=assignee)
    if source:
        rows = rows.filter(source_id=source)
    if problem:
        rows = rows.filter(pk__in=Problem.objects.filter(table=table, reason=problem).values("row_id"))
    return rows.order_by("source_id", "row_number")


def listing(table_id: int, user, viewer: Viewer, *, source=None, problem=None, status="open", assignee=None,
            page: int = 1, page_size: int = PAGE_SIZE) -> dict:
    """One page of waiting rows, with counts, the filters and the fixes on offer.
    assignee: a person's id, or "me"."""
    table = _viewable(table_id, user)
    ctx = _Context(table, viewer)
    if assignee == "me":
        assignee = user.id
    rows = filtered(table, source=source, problem=problem, status=status,
                    assignee=int(assignee) if assignee and str(assignee).isdigit() else None)
    page = max(page, 1)
    shown = list(rows.select_related("assignee").prefetch_related("comments__by")
                 [(page - 1) * page_size: page * page_size])
    open_rows = RowToFix.objects.filter(table=table, status=RowToFix.Status.OPEN)
    imports = Import.objects.filter(pk__in=open_rows.values("source_id")).order_by("pk").values("id", "file_name")
    return {
        "columns": [{"id": c.id, "name": c.name} for c in ctx.columns],
        "rows": [row_out(r, ctx, user) for r in shown],
        "total": rows.count(),
        "page": page,
        "page_size": page_size,
        "open_count": open_rows.count(),
        "imports": list(imports),
        "problems": sorted(set(Problem.objects.filter(table=table).values_list("reason", flat=True).distinct())),
        "fixes": fixes(table, user),
        "people": [_person(u) for u in User.objects.filter(
            pk__in=open_rows.exclude(assignee=None).values("assignee_id")).order_by("first_name", "username")],
        "can_fix": can_fix(user, table),
        "can_change_columns": rights.can(user, "change_columns", table),
    }


# --- assign and discuss ------------------------------------------------------

def _needs(rows) -> set[str]:
    """The rights saving these rows needs: add for rows to be added, edit for updates."""
    actions = set(rows.values_list("action", flat=True).distinct())
    return {"add" if a == RowToFix.Action.ADD else "edit" for a in actions}


def can_fix_rows(person, table: Table, rows) -> bool:
    return can_fix(person, table) and all(rights.can(person, r, table) for r in _needs(rows))


def people_who_can_fix(table_id: int, user, row_ids: list[int] | None = None) -> list[dict]:
    """Whoever holds every right these rows need (all open rows when none are
    named): those are the only people rows can be assigned to."""
    table = _viewable(table_id, user)
    rows = RowToFix.objects.filter(table=table, status=RowToFix.Status.OPEN)
    if row_ids:
        rows = rows.filter(pk__in=row_ids)
    candidates = User.objects.filter(Q(is_superuser=True) | Q(table_rights__table=table), is_active=True).distinct()
    return [_person(u) for u in candidates.order_by("first_name", "username") if can_fix_rows(u, table, rows)]


def assign(table_id: int, user, *, assignee: int | None, row_ids: list[int] | None = None,
           source: int | None = None) -> int:
    """Assign open rows (these, or all of one import's) to a person, or to no one."""
    table = _viewable(table_id, user)
    if not can_fix(user, table):
        raise Denied("You can't fix rows of this table.")
    rows = RowToFix.objects.filter(table=table, status=RowToFix.Status.OPEN)
    if row_ids is not None:
        rows = rows.filter(pk__in=row_ids)
    elif source is not None:
        rows = rows.filter(source_id=source)
    else:
        raise Refused("Choose the rows to assign.", status=422)
    person = None
    if assignee is not None:
        person = User.objects.filter(pk=assignee, is_active=True).first()
        if person is None:
            raise NotFound()
        if not can_fix_rows(person, table, rows):
            raise Refused(f"{person.display_name} can't fix these rows.")
    return rows.update(assignee=person)


def comment(row_id: int, text: str, user, viewer: Viewer) -> dict:
    """Anyone who can view the table may comment on a waiting row."""
    row = RowToFix.objects.select_related("table").filter(pk=row_id).first()
    if row is None:
        raise NotFound()
    rights.require(user, "view", row.table)
    if not (text or "").strip():
        raise Refused("Write the comment first.", status=422)
    RowComment.objects.create(row=row, text=text.strip(), by=user)
    return row_out(row, _Context(row.table, viewer), user)
