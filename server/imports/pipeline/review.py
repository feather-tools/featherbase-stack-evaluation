"""Everything the wizard shows, computed from the upload and the choices.
Nothing here writes to the database."""

from __future__ import annotations

from ninja import Schema

from accounts.viewer import Viewer
from imports import spreadsheet
from imports.pipeline import _frame
from imports.pipeline.choices import Choices
from tables.values.shown import shown_text


class SheetOut(Schema):
    name: str
    hidden: bool
    rows: int


class RowOut(Schema):
    number: int
    cells: list[str]


class ColumnOut(Schema):
    position: int  # 1 for the file's first column
    header: str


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


def _first_rows(rows, width: int) -> list[RowOut]:
    """Rows 1 to 10 of the sheet as it shows them, empty rows included."""
    by_number = {r.number: r for r in rows if r.number <= 10}
    out = []
    last = max(by_number, default=0)
    for n in range(1, last + 1):
        cells = [shown_text(c) for c in by_number[n].cells] if n in by_number else []
        out.append(RowOut(number=n, cells=cells + [""] * (width - len(cells))))
    return out


def review(upload, choices: Choices, user, viewer: Viewer) -> Review:
    workbook = spreadsheet.open_upload(upload)
    sheets = workbook.sheets
    sheet = choices.sheet or workbook.default_sheet
    rows = workbook.rows(sheet)  # refuses an unknown sheet
    frame = _frame.frame(rows, choices.header_row, choices.no_header, shown_text)
    return Review(
        upload_id=str(upload.id),
        file_name=upload.name,
        sheets=[SheetOut(name=s.name, hidden=s.hidden, rows=s.rows) for s in sheets],
        sheet=sheet,
        first_step="sheet" if len(sheets) > 1 else "header_row",
        header_row=frame.header_row,
        first_rows=_first_rows(rows, frame.width),
        data_rows=len(frame.data),
        columns=[ColumnOut(position=i + 1, header=h) for i, h in enumerate(frame.headers)],
    )
