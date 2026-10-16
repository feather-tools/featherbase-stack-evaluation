"""map + check + preview for one workbook and one set of choices: the same
code for the review and for the job (design §2.4)."""

from __future__ import annotations

from dataclasses import dataclass, replace

from accounts.viewer import Viewer
from imports.pipeline import _check, _columns, _frame, _preview
from imports.pipeline.choices import Choices
from imports.spreadsheet import LIMIT_ROWS, Workbook
from tables.values.cells import BLANK_CELL
from tables.values.shown import shown_text


from tables.schema import NAME_LIMIT  # noqa: E402
# Postgres holds at most 1,600 columns in a table, counting system columns,
# key columns (k_<id>) and columns dropped later; 1,000 leaves room for them.
COLUMN_LIMIT = 1_000
# Cells planned (rows × columns, blanks included) per import: checked before
# any column is read, so a sparse sheet with one far cell can't expand.
PLAN_CELL_LIMIT = 5_000_000


def _final_names(plans: list[_columns.ColumnPlan]) -> list[_columns.ColumnPlan]:
    """The names the new table's columns will have: unique among the columns
    kept (letter case and spaces ignored). Columns keeping their header claim
    their names first; a column I renamed onto a taken name gets " (2)"."""
    from dataclasses import replace

    from tables.keys import normalise_key

    taken: set[str] = set()
    final: dict[int, _columns.ColumnPlan] = {}
    kept = [p for p in plans if not p.skip]
    for p in [p for p in kept if p.name == p.header] + [p for p in kept if p.name != p.header]:
        name, n = p.name, 1
        while normalise_key(name) in taken:
            n += 1
            name = f"{p.name} ({n})"
        taken.add(normalise_key(name))
        if name != p.name:
            note = f"Saved as “{name}”: another column is called {p.name}."
            p = replace(p, name=name, name_note=note, spec=replace(p.spec, name=name))
        final[p.position] = p
    return [final.get(p.position, p) for p in plans]


@dataclass
class Plan:
    sheet: str
    frame: _frame.Frame
    columns: list[_columns.ColumnPlan]
    outcomes: dict[int, _columns.Outcome]
    rows: list[_check.RowOutcome]
    preview: _preview.Preview
    rows_below_header: int  # every filled row below the header, kept in memory or not
    too_large: str | None = None  # set when the sheet was too large to plan at all
    key_column: int | None = None  # file position
    display_column: int | None = None  # file position
    target: object = None  # the existing table imported into (_target.Target), else None

    def rule_count(self, position: int, code: str) -> int:
        """Rows with a table-rule problem of this kind (tables.values.reasons) on this column."""
        from tables.values.reasons import code_of

        return sum(1 for r in self.rows for pos, reason in r.rule_problems
                   if pos == position and code_of(reason) == code)

    @property
    def over_limit(self) -> str | None:
        """Why these rows can't be imported, if they can't: too many below the
        header, or a header so far down that its data wasn't all kept."""
        if self.too_large:
            return self.too_large
        if self.rows_below_header > LIMIT_ROWS:
            return f"This sheet has {self.rows_below_header:,} rows; the limit is {LIMIT_ROWS:,} per import."
        kept = sum(1 for c in self.columns if not c.skip)
        if self.target is not None:
            for c in self.columns:
                if c.gone:
                    return f"{c.header} no longer exists in {self.target.table.name}; start a new import."
            mapped = [c.maps_to for c in self.columns if not c.skip and c.maps_to]
            for column_id in {m for m in mapped if mapped.count(m) > 1}:
                return f"Two file columns go into {self.target.column(column_id).name}; skip one."
            taken = {c.name_key for c in self.target.columns}
            from tables.keys import normalise_key

            for c in self.columns:
                if c.adds and not c.skip and normalise_key(c.name) in taken:
                    return f"{self.target.table.name} already has a column called {c.name}; map to it instead."
        if kept > COLUMN_LIMIT:
            return (f"This sheet has {kept:,} columns to import; the limit is {COLUMN_LIMIT:,}. "
                    "Skip the columns you don't need.")
        for c in self.columns:
            if not c.skip and c.spec.type == "link" and c.spec.link_to is None:
                return f"Choose the table {c.name} links to."
            if not c.skip and len(c.name) > NAME_LIMIT:
                return f"The column name “{c.name}” is longer than {NAME_LIMIT} characters. Rename it."
        if len(self.frame.data) < self.rows_below_header:
            above = sum(1 for r in self.frame.rows if self.frame.header_row and r.number < self.frame.header_row)
            return (f"This sheet has {above:,} rows above its header; with them, it is too long to import. "
                    "Delete the rows above the header in Excel and upload it again.")
        return None


def plan(workbook: Workbook, upload_key: str, choices: Choices, viewer: Viewer, *, memo: bool = True,
         links: dict | None = None, target=None) -> Plan:
    """memo: reuse reads across reviews of one upload; the job plans once and
    keeps nothing. links: a LinkLookup for each file position that is a
    Link (see link_lookups). target: the existing table imported into
    (_target.Target), whose rows are matched and checked live."""
    links = links or {}
    sheet = choices.sheet or workbook.default_sheet
    rows = workbook.rows(sheet)  # refuses an unknown sheet
    frame = _frame.frame(rows, choices.header_row, choices.no_header, shown_text)
    below = workbook.rows_below(sheet, frame.header_row)
    planned_cells = frame.width * len(frame.data)
    if planned_cells > PLAN_CELL_LIMIT:
        message = (f"This sheet has {len(frame.data):,} rows of {frame.width:,} columns, more than "
                   f"{PLAN_CELL_LIMIT:,} cells; the limit is {PLAN_CELL_LIMIT:,} per import. "
                   "Delete the rows or columns you don't need in Excel and upload it again.")
        empty = _preview.preview([])
        return Plan(sheet, frame, [], {}, [], empty, below, message)
    plans, outcomes = [], {}
    for i, header in enumerate(frame.headers):
        position = i + 1
        key = (upload_key, sheet, frame.header_row, position)
        numbered, cells = _columns.column_cells(key, frame.data, i, memo=memo)
        if target is None:
            p = _columns.plan_column(key, position, header, cells, choices.column(position), viewer,
                                     memo=memo, links=links.get(position))
        else:
            p = _plan_into(target, key, position, header, cells, choices.column(position), viewer, memo, links)
        plans.append(p)
        outcomes[position] = _columns.read_column(key, numbered, p, memo=memo)
    if target is not None:
        checked = _check.check_into(target, [r.number for r in frame.data], plans, outcomes)
        pv = _preview.preview(checked, above_header=_above(frame), empty_rows=_empty(frame), existing=True)
        return Plan(sheet, frame, plans, outcomes, checked, pv, below, target=target)
    plans = _final_names(plans)
    key = choices.key_column if any(p.position == choices.key_column and not p.skip for p in plans) else None
    plans = [replace(p, key=True) if p.position == key else p for p in plans]
    checked = _check.check([r.number for r in frame.data], plans, outcomes)
    above = frame.header_row - 1 if frame.header_row else 0
    last = max((r.number for r in frame.data), default=frame.header_row or 0)
    empty = (last - (frame.header_row or 0)) - len(frame.data)
    pv = _preview.preview(checked, above_header=above, empty_rows=empty)
    return Plan(sheet, frame, plans, outcomes, checked, pv, below,
                key_column=key, display_column=display_column(plans, choices.display_column))


def headers(workbook: Workbook, choices: Choices) -> list[str]:
    """The file columns' names, as the chosen sheet and header row give them."""
    sheet = choices.sheet or workbook.default_sheet
    return _frame.frame(workbook.rows(sheet), choices.header_row, choices.no_header, shown_text).headers


def _above(frame) -> int:
    return frame.header_row - 1 if frame.header_row else 0


def _empty(frame) -> int:
    last = max((r.number for r in frame.data), default=frame.header_row or 0)
    return (last - (frame.header_row or 0)) - len(frame.data)


def _plan_into(target, key, position, header, cells, choice, viewer, memo, links) -> _columns.ColumnPlan:
    """A file column of an import into an existing table: mapped to the
    column I chose, or the one with the same name (letter case and spaces
    ignored), else skipped; or added as a new column."""
    from tables.keys import normalise_key
    from tables.links import LinkLookup

    if choice.add:
        p = _columns.plan_column(key, position, header, cells, choice, viewer, memo=memo, links=links.get(position))
        return replace(p, adds=True, skip=bool(choice.skip))
    column = target.column(choice.maps_to) if choice.maps_to else None
    if choice.maps_to and column is None and not choice.skip:
        # Mapped to a column that has since been removed: refused (7.2), never skipped silently.
        p = _columns.plan_column(key, position, header, cells, choice, viewer, memo=memo)
        return replace(p, skip=False, maps_to=choice.maps_to, gone=True)
    if column is None and not choice.maps_to:
        column = next((c for c in target.columns if c.name_key == normalise_key(header)), None)
    if column is None or choice.skip:
        p = _columns.plan_column(key, position, header, cells, choice, viewer, memo=memo)
        return replace(p, skip=True, maps_to=None)
    lookup = LinkLookup(column.link_to) if column.type == "link" and column.link_to_id else None
    return _columns.plan_mapped(key, position, header, cells, choice, viewer, column, links=lookup)


def display_column(plans: list[_columns.ColumnPlan], chosen: int | None) -> int | None:
    """The column records show as: the one I chose, else the first Text column
    that isn't the key, else the key, else the first column (V5)."""
    kept = [p for p in plans if not p.skip]
    if chosen is not None and any(p.position == chosen for p in kept):
        return chosen
    for p in kept:
        if p.spec.type == "text" and not p.key:
            return p.position
    key = next((p for p in kept if p.key), None)
    if key is not None:
        return key.position
    return kept[0].position if kept else None


def link_lookups(choices: Choices, user) -> dict:
    """The lookup of each table the choices link to, refusing a table the
    user can't view (as if it didn't exist)."""
    from featherbase.errors import NotFound
    from tables import rights
    from tables.links import LinkLookup
    from tables.models import Table

    out = {}
    for c in choices.columns:
        if c.type == "link" and c.link_to is not None:
            table = Table.objects.filter(pk=c.link_to).first()
            if table is None or not rights.can(user, "view", table):
                raise NotFound()
            out[c.position] = LinkLookup(table)
    return out
