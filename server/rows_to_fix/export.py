"""Export the rows I see as .xlsx (rows-to-fix, "Export the list").

From one import: Row, Reason, then every column of that file in order, with
the file's original values for columns the import skipped. From several:
Row, File, Reason, then the table's columns in table order. Values are the
rows' current values.
"""

from __future__ import annotations

import io

from openpyxl import Workbook

from imports.models import ImportColumn
from rows_to_fix import cells, service

CELL_LIMIT = 32_767  # the most an Excel cell holds


def _fit(text: str) -> str:
    return text if len(text) <= CELL_LIMIT else text[: CELL_LIMIT - 1] + "…"


def export(table_id: int, user, viewer, **filters) -> bytes:
    table = service._viewable(table_id, user)
    ctx = service._Context(table, viewer)
    rows = list(service.filtered(table, **filters))
    sources = sorted({r.source_id for r in rows})
    book = Workbook()
    sheet = book.active
    sheet.title = "Rows to fix"
    if len(sources) == 1:
        file_columns = list(ImportColumn.objects.filter(source_id=sources[0]).order_by("position"))
        sheet.append(["Row", "Reason", *[c.header for c in file_columns]])
        for r in rows:
            values = []
            for fc in file_columns:
                if fc.column_id is not None and fc.action != ImportColumn.Action.SKIPPED:
                    values.append(service._written(service._cell(r, fc.column_id)))
                else:
                    original = r.original.get(str(fc.position))
                    values.append(service._written(cells.from_json(original)) if original else "")
            sheet.append([r.row_number, _fit(service.reason_of(r.problems)), *[_fit(v) for v in values]])
    else:
        sheet.append(["Row", "File", "Reason", *[c.name for c in ctx.columns]])
        for r in rows:
            values = [service._written(service._cell(r, c.id)) for c in ctx.columns]
            sheet.append([r.row_number, r.source.file_name, _fit(service.reason_of(r.problems)),
                          *[_fit(v) for v in values]])
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()
