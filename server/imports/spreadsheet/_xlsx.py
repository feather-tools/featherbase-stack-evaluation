"""The .xlsx adapter: openpyxl in read-only mode, two passes in lockstep.

Pass 1 (data_only=True) gives cached values, number formats, booleans and
error cells. Pass 2 (data_only=False) only tells a formula saved without a
value (None in pass 1, a formula in pass 2) from an empty cell.
"""

from __future__ import annotations

import datetime as dt
import itertools
import re
import zipfile
from typing import BinaryIO, Iterator

import openpyxl

from imports.spreadsheet._ooxml_strings import Fictitious1900Date
from imports.spreadsheet._ooxml_strings import install as _decode_strings_exactly
from featherbase.errors import Refused
from imports.spreadsheet import _workbook
from imports.spreadsheet._workbook import SheetRow, Workbook
from tables.values import cells as C
from tables.values.cells import BLANK_CELL, Cell


_decode_strings_exactly()


def read_xlsx(file: BinaryIO) -> Workbook:
    widths = _sheet_widths(file)
    file.seek(0)
    values = openpyxl.load_workbook(file, read_only=True, data_only=True)
    file.seek(0)
    formulas = openpyxl.load_workbook(file, read_only=True, data_only=False)
    try:
        sheet_rows: dict[str, list[SheetRow]] = {}
        filled: dict[str, int] = {}
        hidden: set[str] = set()
        for ws_values, ws_formulas in zip(values.worksheets, formulas.worksheets):
            name = ws_values.title
            if ws_values.sheet_state != "visible":
                hidden.add(name)
            kept: list[SheetRow] = []
            count = cells = 0
            for row in _rows(ws_values, ws_formulas, widths.get(name), keep=lambda: count < _workbook.KEEP_ROWS,
                             epoch=values.epoch):
                count += 1
                if row is not None:
                    cells += len(row.cells)
                    if cells > _workbook.LIMIT_CELLS:
                        raise Refused(
                            f"The sheet {name} has more than {_workbook.LIMIT_CELLS:,} cells; "
                            f"the limit is {_workbook.LIMIT_CELLS:,} per import.", status=422)
                    kept.append(row)
            sheet_rows[name] = kept
            filled[name] = count
        return Workbook("xlsx", sheet_rows, hidden, filled)
    finally:
        values.close()
        formulas.close()


def _rows(ws_values, ws_formulas, width: int | None, keep, epoch=None) -> Iterator[SheetRow | None]:
    """Each filled row; None for a filled row past what keep() allows (it is
    counted, but no cells are built for it)."""
    # A wrong or missing <dimension> must not cut rows short, and cells out of
    # column order must not be dropped: openpyxl sizes an unsized row by its
    # last cell, so every row is read to the sheet's true width.
    ws_values.reset_dimensions()
    ws_formulas.reset_dimensions()
    pairs = itertools.zip_longest(
        ws_values.iter_rows(max_col=width), ws_formulas.iter_rows(max_col=width), fillvalue=()
    )
    for number, (vrow, frow) in enumerate(pairs, start=1):
        if not any(c.value is not None for c in itertools.chain(vrow, frow)):
            continue  # empty rows are dropped before any Cell is built
        if not keep():
            if any(_cell(c, None) is not BLANK_CELL or getattr(c, "data_type", None) == "f"
                   for c in itertools.chain(vrow, frow) if c.value is not None):
                yield None
            continue
        vby, fby = _by_column(vrow), _by_column(frow)
        width = max(max(vby, default=0), max(fby, default=0))
        cells = [_cell(vby.get(i), fby.get(i), epoch) for i in range(1, width + 1)]
        while cells and cells[-1].is_blank:
            cells.pop()
        if cells:  # a row of empty results holds nothing
            yield SheetRow(number, cells)


def _by_column(row) -> dict:
    """Cells by 1-based column number. Read-only rows can leave out empty
    cells (EmptyCell has no column), so cells are placed by their column."""
    return {c.column: c for c in row if c.value is not None and getattr(c, "column", None)}


def _cell(vcell, fcell, epoch=None) -> Cell:
    value = getattr(vcell, "value", None)
    fmt = getattr(vcell, "number_format", None) or "General"
    if value is None:
        # Any formula, including array and data-table formulas, saved without a value.
        if getattr(fcell, "data_type", None) == "f":
            formula = getattr(fcell, "value", None)
            text = formula if isinstance(formula, str) else getattr(formula, "text", None) or "formula"
            return Cell(C.FORMULA_WITHOUT_VALUE, str(text), fmt)
        return BLANK_CELL
    data_type = getattr(vcell, "data_type", None)
    if data_type == "e":
        return Cell(C.ERROR, str(value), fmt)
    if isinstance(value, Fictitious1900Date):
        return Cell(C.INVALID_DATE, value.text, fmt)
    if isinstance(value, bool):
        return Cell(C.BOOLEAN, value, fmt)
    if isinstance(value, dt.datetime):
        return Cell(C.DATETIME, value, fmt)
    if isinstance(value, dt.date):
        return Cell(C.DATETIME, dt.datetime.combine(value, dt.time()), fmt)
    if isinstance(value, dt.time):
        # openpyxl turns a serial below 1 into a time. In a 1904 workbook,
        # serial 0 is 1 January 1904; with a date in its format it is a date.
        from tables.values.excel_format import ExcelFormat

        if epoch is not None and epoch.year == 1904 and ExcelFormat.of(fmt).date_pattern:
            return Cell(C.DATETIME, dt.datetime.combine(epoch.date(), value), fmt)
        return Cell(C.TIME, value, fmt)
    if isinstance(value, dt.timedelta):
        return Cell(C.DURATION, value, fmt)
    if isinstance(value, (int, float)):
        return Cell(C.NUMBER, value, fmt)
    if value == "":
        return BLANK_CELL  # an empty text, such as a formula's empty result
    return Cell(C.TEXT, str(value), None if fmt == "General" else fmt)


_NS_REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
_LETTERS = re.compile(r"[A-Za-z]{1,3}")


def _column_number(letters: str) -> int:
    n = 0
    for ch in letters.upper():
        n = n * 26 + (ord(ch) - 64)
    return n


def _sheet_widths(file: BinaryIO) -> dict[str, int | None]:
    """Each sheet's true width: the largest column any cell names, read from
    the sheet XML itself (OOXML: workbook.xml, its rels, and each sheet).
    None when the cells name no columns (then they are in order)."""
    from openpyxl.xml.functions import fromstring as parse_xml

    widths: dict[str, int | None] = {}
    with zipfile.ZipFile(file) as z:
        book = parse_xml(z.read("xl/workbook.xml"))
        rels = parse_xml(z.read("xl/_rels/workbook.xml.rels"))
        targets = {r.get("Id"): r.get("Target") for r in rels}
        for sheet in book.iter():
            if not sheet.tag.endswith("}sheet"):
                continue
            target = targets.get(sheet.get(_NS_REL), "")
            path = target.lstrip("/") if target.startswith("/") else f"xl/{target}"
            if path not in z.namelist():
                continue
            widths[sheet.get("name")] = _widest_reference(z, path)
    return widths


def _widest_reference(z: zipfile.ZipFile, path: str) -> int | None:
    """The largest column a <c r="…"> names, read with an XML parser."""
    from openpyxl.xml.functions import iterparse

    widest = None
    position = 0  # the column of the previous cell in this row
    with z.open(path) as src:
        for _, element in iterparse(src, events=("end",)):
            if element.tag.endswith("}c"):
                ref = element.get("r")
                m = _LETTERS.match(ref) if ref else None
                # A cell without a reference is the one after the previous cell.
                position = _column_number(m.group(0)) if m else position + 1
                widest = position if widest is None or position > widest else widest
            elif element.tag.endswith("}row"):
                position = 0
                element.clear()  # stream: keep no rows in memory
    return widest
