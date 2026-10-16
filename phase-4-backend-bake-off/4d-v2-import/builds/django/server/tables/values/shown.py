"""The text a cell shows in the file, as Excel shows it."""

from __future__ import annotations

from tables.values import cells as C
from tables.values.cells import Cell


def shown_text(cell: Cell) -> str:
    if cell.kind in (C.BLANK,):
        return ""
    if cell.kind == C.TEXT:
        return cell.value
    if cell.kind == C.BOOLEAN:
        return "TRUE" if cell.value else "FALSE"
    if cell.kind in (C.ERROR, C.FORMULA_WITHOUT_VALUE, C.INVALID_DATE):
        return str(cell.value)
    from tables.values.excel_format import ExcelFormat

    return ExcelFormat.of(cell.format).render(cell.value, cell.kind)


def written(cell: Cell) -> str:
    """The value as the file shows it; "" for a blank."""
    return "" if cell.is_blank else shown_text(cell)
