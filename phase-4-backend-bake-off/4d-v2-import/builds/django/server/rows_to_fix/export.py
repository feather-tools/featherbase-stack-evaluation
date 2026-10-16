"""Export the rows I see as .xlsx (rows-to-fix, "Export the list").

From one import: Row, Reason, then every column of that file in order, with
the file's original values for columns the import skipped. From several:
Row, File, Reason, then the table's columns in table order. Values are the
rows' current values: a held number is written as a number; everything else
as text, never as a formula (text starting with "=" stays text), and
characters an .xlsx can't hold, such as NUL, as � (VERIFY-2 D20).
"""

from __future__ import annotations

import io

from openpyxl import Workbook
from openpyxl.cell import WriteOnlyCell
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE

from imports.models import ImportColumn
from rows_to_fix import cells, service
from tables.values.cells import NUMBER, Cell
from tables.values.shown import written

CELL_LIMIT = 32_767  # the most an Excel cell holds


def _text(text: str) -> str:
    text = ILLEGAL_CHARACTERS_RE.sub("�", text)
    return text if len(text) <= CELL_LIMIT else text[: CELL_LIMIT - 1] + "…"


def _value(cell: Cell):
    if cell.kind == NUMBER and not isinstance(cell.value, bool):
        return cell.value
    return _text(written(cell))


def _append(sheet, values: list) -> None:
    """A row of the export: numbers as numbers, text always as text. The
    sheet is write-only, so each row is written once and never looked up
    again: linear in the rows (VERIFY-3 D28)."""
    row = []
    for v in values:
        cell = WriteOnlyCell(sheet, value=v)
        if isinstance(v, str):
            cell.data_type = "s"  # never a formula, whatever it starts with
        row.append(cell)
    sheet.append(row)


def export(table_id: int, user, viewer, **filters) -> bytes:
    table = service._viewable(table_id, user)
    ctx = service._Context(table, viewer)
    rows = service.filtered(table, **filters)
    sources = sorted(set(rows.values_list("source_id", flat=True).distinct()))
    book = Workbook(write_only=True)
    sheet = book.create_sheet("Rows to fix")
    if len(sources) == 1:
        file_columns = list(ImportColumn.objects.filter(source_id=sources[0]).order_by("position"))
        _append(sheet, ["Row", "Reason", *[_text(c.header) for c in file_columns]])
        for r in rows.iterator(chunk_size=2000):
            values = []
            for fc in file_columns:
                if fc.column_id is not None and fc.action != ImportColumn.Action.SKIPPED:
                    values.append(_value(service._cell(r, fc.column_id)))
                else:
                    original = r.original.get(str(fc.position))
                    values.append(_value(cells.from_json(original)) if original else "")
            _append(sheet, [r.row_number, _text(service.reason_of(r.problems)), *values])
    else:
        _append(sheet, ["Row", "File", "Reason", *[_text(c.name) for c in ctx.columns]])
        for r in rows.iterator(chunk_size=2000):
            values = [_value(service._cell(r, c.id)) for c in ctx.columns]
            _append(sheet, [r.row_number, _text(ctx.file_name(r.source_id)), _text(service.reason_of(r.problems)),
                            *values])
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()
