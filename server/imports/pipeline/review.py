"""Everything the wizard shows, computed from the upload and the choices.
Nothing here writes to the database."""

from __future__ import annotations

from ninja import Schema

from accounts.viewer import Viewer
from imports import spreadsheet
from imports.pipeline.choices import Choices


class SheetOut(Schema):
    name: str
    hidden: bool
    rows: int


class Review(Schema):
    upload_id: str
    file_name: str
    sheets: list[SheetOut]
    sheet: str
    first_step: str  # "sheet" when there is a sheet to choose, else "header_row"


def review(upload, choices: Choices, user, viewer: Viewer) -> Review:
    workbook = spreadsheet.open_upload(upload)
    sheets = workbook.sheets
    sheet = choices.sheet or workbook.default_sheet
    workbook.rows(sheet)  # refuses an unknown sheet
    return Review(
        upload_id=str(upload.id),
        file_name=upload.name,
        sheets=[SheetOut(name=s.name, hidden=s.hidden, rows=s.rows) for s in sheets],
        sheet=sheet,
        first_step="sheet" if len(sheets) > 1 else "header_row",
    )
