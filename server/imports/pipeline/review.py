"""Everything the wizard shows, computed from the upload and the choices.
Nothing here writes to the database."""

from __future__ import annotations

from ninja import Schema

from accounts.viewer import Viewer
from imports import spreadsheet
from imports.pipeline import _check, _columns, _frame, _preview, destination
from imports.pipeline.choices import Choices
from tables import values
from tables.values.cells import BLANK_CELL
from tables.values.shown import shown_text


class SheetOut(Schema):
    name: str
    hidden: bool
    rows: int


class RowOut(Schema):
    number: int
    cells: list[str]


class NoteOut(Schema):
    key: str
    text: str
    action: str | None = None


class BadValueOut(Schema):
    row: int
    value: str
    reason: str


class ColumnOut(Schema):
    position: int  # 1 for the file's first column
    header: str
    name: str
    skip: bool
    type: str
    type_label: str
    type_reason: str
    decimal_places: int | None
    currency: str
    date_pattern: str
    time_shown_to: str
    time_zone: str
    notes: list[NoteOut]
    samples: list[str]  # as they will be shown
    stored_samples: list[str | None]  # as they will be stored (None: doesn't fit)
    fit: str  # "all 40 fit" or "2 of 40 don't fit"
    bad_count: int
    bad_values: list[BadValueOut]


class ModuleRef(Schema):
    id: int
    name: str


class TableRef(Schema):
    id: int
    name: str
    module: str


class DestinationOut(Schema):
    kind: str  # "new" or "existing"
    name: str
    module: ModuleRef
    table: TableRef | None


class Option(Schema):
    value: str
    label: str


class PreviewOut(Schema):
    counts: str  # "37 will be added · 3 will go to Rows to fix"
    groups: list[str]  # "Rating: isn't a whole number (2)"
    button: str  # "Import 37 rows"
    snapshot: str  # signed; start checks it and stores what was previewed


class Review(Schema):
    upload_id: str
    file_name: str
    sheets: list[SheetOut]
    sheet: str
    first_step: str  # "sheet" when there is a sheet to choose, else "header_row"
    header_row: int | None
    first_rows: list[RowOut]  # the first 10 rows, to choose another header
    data_rows: int
    columns: list[ColumnOut]
    destination: DestinationOut
    type_options: list[Option]  # the column types a column can be given
    preview: PreviewOut
    new_table_modules: list[ModuleRef]  # where I can create tables


def _first_rows(rows, width: int) -> list[RowOut]:
    """Rows 1 to 10 of the sheet as it shows them, empty rows included."""
    by_number = {r.number: r for r in rows if r.number <= 10}
    out = []
    last = max(by_number, default=0)
    for n in range(1, last + 1):
        cells = [shown_text(c) for c in by_number[n].cells] if n in by_number else []
        out.append(RowOut(number=n, cells=cells + [""] * (width - len(cells))))
    return out


def _plan_columns(upload, sheet: str, frame, choices: Choices, viewer: Viewer):
    """Each file column's plan and every cell read."""
    plans, outcomes = [], {}
    for i, header in enumerate(frame.headers):
        position = i + 1
        numbered = [(r.number, r.cells[i] if i < len(r.cells) else BLANK_CELL) for r in frame.data]
        key = (str(upload.id), sheet, frame.header_row, position)
        plan = _columns.plan_column(key, position, header, [c for _, c in numbered], choices.column(position), viewer)
        plans.append(plan)
        outcomes[position] = _columns.read_column(key, numbered, plan)
    return plans, outcomes


def _review_columns(plans, outcomes, frame, viewer: Viewer) -> list[ColumnOut]:
    out = []
    total = len(frame.data)
    for plan in plans:
        position, header = plan.position, plan.header
        outcome = outcomes[position]
        bad = outcome.bad
        shown, stored = _columns.samples(plan, outcome, viewer)
        out.append(ColumnOut(
            position=position,
            header=header,
            name=plan.name,
            skip=plan.skip,
            type=plan.spec.type,
            type_label=_columns.type_label(plan.spec.type),
            type_reason=plan.type_reason,
            decimal_places=plan.spec.decimal_places,
            currency=plan.spec.currency,
            date_pattern=plan.spec.date_pattern,
            time_shown_to=plan.spec.time_shown_to,
            time_zone=plan.reading.time_zone,
            notes=[NoteOut(**n) for n in _columns.notes(plan, outcome)],
            samples=shown,
            stored_samples=stored,
            fit=f"all {total:,} fit" if not bad else f"{len(bad):,} of {total:,} don't fit",
            bad_count=len(bad),
            bad_values=[BadValueOut(row=n, value=shown_text(c), reason=r.reason) for n, c, r in bad[:1000]],
        ))
    return out


def review(upload, choices: Choices, user, viewer: Viewer) -> Review:
    workbook = spreadsheet.open_upload(upload)
    sheets = workbook.sheets
    sheet = choices.sheet or workbook.default_sheet
    rows = workbook.rows(sheet)  # refuses an unknown sheet
    frame = _frame.frame(rows, choices.header_row, choices.no_header, shown_text)
    plans, outcomes = _plan_columns(upload, sheet, frame, choices, viewer)
    row_outcomes = _check.check([r.number for r in frame.data], plans, outcomes)
    pv = _preview.preview(row_outcomes)
    dest = destination.choose(
        file_name=upload.name, started_from=upload.started_from, user=user,
        new_name=choices.new_table_name, module_id=choices.module_id,
    )
    return Review(
        upload_id=str(upload.id),
        file_name=upload.name,
        sheets=[SheetOut(name=s.name, hidden=s.hidden, rows=s.rows) for s in sheets],
        sheet=sheet,
        first_step="sheet" if len(sheets) > 1 else "header_row",
        header_row=frame.header_row,
        first_rows=_first_rows(rows, frame.width),
        data_rows=len(frame.data),
        columns=_review_columns(plans, outcomes, frame, viewer),
        destination=DestinationOut(
            kind=dest.kind, name=dest.name, module=ModuleRef(id=dest.module.id, name=dest.module.name),
            table=None,
        ),
        preview=PreviewOut(counts=pv.counts, groups=pv.groups, button=pv.button,
                           snapshot=_preview.sign(str(upload.id), choices, pv)),
        type_options=[Option(value=t, label=_columns.type_label(t)) for t in values.TYPES],
        new_table_modules=[ModuleRef(id=m.id, name=m.name) for m in destination.creatable_modules(user)],
    )
