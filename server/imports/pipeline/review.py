"""Everything the wizard shows, computed from the upload and the choices.
Nothing here writes to the database."""

from __future__ import annotations

from functools import cache

from ninja import Schema

from accounts.viewer import Viewer
from imports import spreadsheet
from imports.pipeline import _columns, _plan, _preview, _target, destination
from imports.pipeline.choices import Choices
from imports.pipeline.start import blocked, mapped_columns, prepare, resolved_choices
from tables import values
from tables.models import Table
from tables.values.cells import BLANK_CELL
from tables.values.shown import shown_text
from tables.values import reasons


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
    date_order: str  # how text dates are read: day/month or month/day
    phone_country: str  # "" when phones without a code are kept as written
    options: list[str]  # a choice column's options
    maps_to: int | None  # into an existing table: the column it goes into
    adds: bool  # into an existing table: added as a new column
    required: bool
    unique: bool  # a unique or key column
    link_to: int | None  # the table a Link column links to
    notes: list[NoteOut]
    samples: list[str]  # as they will be shown
    stored_samples: list[str | None]  # as they will be stored (None: doesn't fit)
    fit: str  # "all 40 fit" or "2 of 40 don't fit"
    bad_count: int
    bad_values: list[BadValueOut]


class ModuleRef(Schema):
    id: int
    name: str


class DestinationTable(Schema):
    id: int
    name: str
    module: str


class DestinationOut(Schema):
    kind: str  # "new" or "existing"
    name: str
    module: ModuleRef
    table: DestinationTable | None
    import_into: DestinationTable | None  # the table that already has the new name, when I can view it


class TableColumnOut(Schema):
    id: int
    name: str
    type: str


class Option(Schema):
    value: str
    label: str


class PreviewOut(Schema):
    counts: str  # "37 will be added · 3 will go to Rows to fix"
    left_out: str | None  # "Rows 1–2 above the header and 3 empty rows are not imported"
    warning: str | None  # "8 rows will be updated. Undo can't restore their old values."
    typed_count: int | None  # a large update: the number to type before Import starts
    fix_reasons: list[str]  # the first rows going to Rows to fix: "Code: “P-900” matches no row in Products"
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
    key_column: int | None  # the new table's key column, by file position
    display_column: int | None  # the column records show as, by file position
    destination: DestinationOut
    mode: str | None  # into an existing table: add | update | update_and_add
    modes: list[Option]  # the modes offered: only what I could do by hand
    match_column: int | None  # the column rows match on, when the mode updates
    match_options: list[Option]  # the key and unique columns
    can_add_columns: bool
    table_columns: list[TableColumnOut]  # the existing table's columns, to map to
    alternatives: list[DestinationTable]  # existing tables matching the file, best first
    type_options: list[Option]  # the column types a column can be given
    preview: PreviewOut
    blocked: str | None  # why Import can't be pressed with these choices, if it can't
    destination_problem: str | None  # why the destination step can't go on: a taken or too long name
    new_table_modules: list[ModuleRef]  # where I can create tables
    country_options: list[Option]  # for a phone column's country
    link_options: list[Option]  # the tables a column can link to: those I can view


FIRST_ROWS_WIDTH = 200  # columns shown when choosing the header
FIX_REASONS = 100  # the rows going to Rows to fix whose reasons the preview names


def _reason(row) -> str:
    return "; ".join(p.text for p in row.problems)


def _first_rows(rows, width: int) -> list[RowOut]:
    """Rows 1 to 10 of the sheet as it shows them, empty rows included, to
    at most FIRST_ROWS_WIDTH columns."""
    by_number = {r.number: r for r in rows if r.number <= 10}
    out = []
    last = max(by_number, default=0)
    for n in range(1, last + 1):
        cells = [shown_text(c) for c in by_number[n].cells[:width]] if n in by_number else []
        out.append(RowOut(number=n, cells=cells + [""] * (width - len(cells))))
    return out


def _rule_notes(p, plan) -> list[NoteOut]:
    """What the table's rules find on a column: blanks in a required column,
    repeated keys or values."""
    out = []
    if plan.required or plan.key:
        n = p.rule_count(plan.position, reasons.BLANK)
        if n:
            out.append(NoteOut(key="required", text=f"{n:,} blank in a required column"))
    if plan.key or plan.unique:
        n = p.rule_count(plan.position, reasons.REPEATED)
        if n:
            what = ("repeated key", "repeated keys") if plan.key else ("repeated value", "repeated values")
            out.append(NoteOut(key="key" if plan.key else "unique", text=f"{n:,} {what[0] if n == 1 else what[1]}"))
    return out


def _review_columns(p, viewer: Viewer) -> list[ColumnOut]:
    plans, outcomes, frame = p.columns, p.outcomes, p.frame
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
            date_order=plan.reading.date_order,
            phone_country=plan.reading.phone_country,
            options=list(plan.spec.options),
            notes=[NoteOut(**n) for n in _columns.notes(plan, outcome)] + _rule_notes(p, plan),
            link_to=plan.spec.link_to,
            maps_to=plan.maps_to,
            adds=plan.adds,
            required=plan.required or plan.key,
            unique=plan.unique or plan.key,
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
    p, dest = prepare(upload, choices, user, viewer)
    sheet, frame, plans, outcomes, pv = p.sheet, p.frame, p.columns, p.outcomes, p.preview
    rows = workbook.rows(sheet)
    target = p.target
    return Review(
        upload_id=str(upload.id),
        file_name=upload.name,
        sheets=[SheetOut(name=s.name, hidden=s.hidden, rows=s.rows) for s in sheets],
        sheet=sheet,
        first_step="sheet" if len(sheets) > 1 else "header_row",
        header_row=frame.header_row,
        first_rows=_first_rows(rows, min(frame.width, FIRST_ROWS_WIDTH)),
        data_rows=len(frame.data),
        columns=_review_columns(p, viewer),
        key_column=p.key_column,
        display_column=p.display_column,
        destination=DestinationOut(
            kind=dest.kind, name=dest.name, module=ModuleRef(id=dest.module.id, name=dest.module.name),
            table=table_ref(dest.table), import_into=table_ref(dest.import_into),
        ),
        alternatives=[table_ref(t) for t in dest.alternatives],
        blocked=blocked(p, dest, user),
        mode=target.mode if target else None,
        modes=[Option(value=m, label=_target.MODE_LABELS[m]) for m in target.modes] if target else [],
        match_column=target.match_column.id if target and target.match_column else None,
        match_options=[Option(value=str(c.id), label=c.name) for c in target.match_options] if target else [],
        can_add_columns=target.can_add_columns if target else False,
        table_columns=[TableColumnOut(id=c.id, name=c.name, type=c.type) for c in target.columns] if target else [],
        preview=PreviewOut(counts=pv.counts, left_out=pv.left_out, groups=pv.groups, button=pv.button,
                           warning=pv.warning, typed_count=pv.typed_count,
                           fix_reasons=[_reason(r) for r in p.rows if r.action == "fix"][:FIX_REASONS],
                           snapshot=_preview.sign(str(upload.id), choices, pv, viewer, mapped_columns(p),
                                                  resolved_choices(p, dest))),
        type_options=[Option(value=t, label=_columns.type_label(t)) for t in values.TYPES],
        new_table_modules=[ModuleRef(id=m.id, name=m.name) for m in destination.creatable_modules(user)],
        country_options=_countries(),
        link_options=[Option(value=str(t.id), label=f"{t.name} in {t.module.name}")
                      for t in Table.objects.where(user, "view").select_related("module").order_by("name", "module__name")],
        destination_problem=destination.name_problem(dest),
    )


def table_ref(table) -> DestinationTable | None:
    return DestinationTable(id=table.id, name=table.name, module=table.module.name) if table is not None else None


@cache
def _countries() -> list[Option]:
    """Every country a phone number can be read for, by name."""
    import phonenumbers

    from tables.values._phones import country_label

    return sorted((Option(value=r, label=country_label(r)) for r in phonenumbers.SUPPORTED_REGIONS),
                  key=lambda o: o.label)
