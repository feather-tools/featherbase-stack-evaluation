"""The .xlsx adapter: one streaming pass over each sheet's XML.

It reads only the rows and cells the file actually holds (a sparse sheet
costs what its cells cost), with each cell's raw value, its formula if any,
and its number format, so that:

- a formula saved without a value is told from a blank in the same pass;
- dates are converted from the raw serial by one rule (ExcelFormat decides
  what is a date; milliseconds kept, float noise rounded; the 1900 and 1904
  systems; Excel's fictitious 29 February 1900 kept apart);
- text is decoded exactly (OOXML _xHHHH_ escapes, per text run).

openpyxl provides the defused XML parser and Excel's built-in number formats;
the workbook's parts are read as OOXML (ECMA-376) describes them.
"""

from __future__ import annotations

import datetime as dt
import logging
import posixpath
import re
import zipfile
import zlib
from typing import BinaryIO, Iterator

from defusedxml import DefusedXmlException
from openpyxl.styles.numbers import BUILTIN_FORMATS
from openpyxl.xml.functions import fromstring, iterparse

from featherbase.errors import Refused
from imports.spreadsheet import _workbook
from imports.spreadsheet._ooxml_strings import read_string_table, text_of, unescape
from imports.spreadsheet._workbook import SheetRow, Workbook
from tables.values import cells as C
from tables.values.cells import BLANK_CELL, Cell
from tables.values.excel_format import ExcelFormat

log = logging.getLogger("featherbase.imports")

MAIN = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL_ID = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
_REF = re.compile(r"([A-Za-z]{1,3})([0-9]*)")
MAX_COLUMNS = 16_384  # XFD, Excel's last column


DAMAGED = "This workbook is damaged. Open it in Excel, save it again, and upload that."
MISSING_SHEET = "This workbook is damaged: a sheet is missing. Open it in Excel, save it again, and upload that."
TOO_LARGE = "This file is too large to read once it is uncompressed."


# What a damaged or hostile file raises while it is read: a broken zip or
# compressed stream, a missing part, malformed XML or forbidden entities
# (defusedxml), text that isn't UTF-8, a number that isn't one. Anything
# else is a bug in this reader and surfaces as one.
_DAMAGE = (zipfile.BadZipFile, zipfile.LargeZipFile, zlib.error, EOFError, KeyError, SyntaxError,
           ValueError, UnicodeError, DefusedXmlException)


def read_xlsx(file: BinaryIO) -> Workbook:
    try:
        return _read(file)
    except Refused:
        raise
    except _DAMAGE as exc:
        log.warning("refused a damaged workbook: %s", exc, exc_info=True)
        raise Refused(DAMAGED, status=422) from exc


def _read(file: BinaryIO) -> Workbook:
    with zipfile.ZipFile(file) as z:
        if sum(i.file_size for i in z.infolist()) > _workbook.LIMIT_UNCOMPRESSED_BYTES:
            raise Refused(TOO_LARGE, status=422)
        names = set(z.namelist())
        book = fromstring(z.read("xl/workbook.xml"))
        rels = fromstring(z.read("xl/_rels/workbook.xml.rels"))
        targets = {r.get("Id"): r.get("Target") for r in rels}
        by_type = {(r.get("Type") or "").rsplit("/", 1)[-1]: _part(r.get("Target") or "") for r in rels}
        pr = book.find(f"{MAIN}workbookPr")
        date1904 = pr is not None and pr.get("date1904") in ("1", "true")
        # Parts are found through the workbook's relationships, wherever they are.
        styles_part, strings_part = by_type.get("styles"), by_type.get("sharedStrings")
        for part in (styles_part, strings_part):
            if part is not None and part not in names:
                raise Refused(DAMAGED, status=422)
        formats = _cell_formats(z, styles_part) if styles_part else []
        shared = read_string_table(
            z.open(strings_part), max_entries=_workbook.LIMIT_WORKBOOK_CELLS,
            max_characters=_workbook.LIMIT_TEXT_CHARACTERS, refuse=_workbook.refuse_over,
        ) if strings_part else []

        sheet_rows: dict[str, list[SheetRow]] = {}
        filled: dict[str, int] = {}
        hidden: set[str] = set()
        seen_parts: set[str] = set()
        workbook_cells = 0
        text_characters = 0
        for sheet in book.iter(f"{MAIN}sheet"):
            name = sheet.get("name")
            if sheet.get("state") in ("hidden", "veryHidden"):
                hidden.add(name)
            path = _part(targets.get(sheet.get(REL_ID), ""))
            if path not in names:
                raise Refused(MISSING_SHEET, status=422)
            if path in seen_parts or name in sheet_rows:
                raise Refused(DAMAGED, status=422)  # two sheets can't share a part or a name
            seen_parts.add(path)
            kept: list[SheetRow] = []
            count = cells = 0
            with z.open(path) as src:
                for number, by_column in _rows(src, shared, formats, date1904):
                    count += 1
                    keep = count <= _workbook.KEEP_ROWS
                    # Kept rows are charged their full width (what they take in
                    # memory); rows past the limit only their real cells, and
                    # are never expanded.
                    width = max(by_column) if keep else len(by_column)
                    cells += width if keep else 0
                    workbook_cells += width
                    text_characters += sum(len(c.value) for c in by_column.values() if c.kind == C.TEXT)
                    if workbook_cells > _workbook.LIMIT_WORKBOOK_CELLS:
                        _workbook.refuse_over("cells")
                    if text_characters > _workbook.LIMIT_TEXT_CHARACTERS:
                        _workbook.refuse_over("text")
                    if cells > _workbook.LIMIT_CELLS:
                        raise Refused(_workbook.sheet_has_too_many_cells(name), status=422)
                    if keep:
                        kept.append(SheetRow(number, [by_column.get(i, BLANK_CELL) for i in range(1, width + 1)]))
            sheet_rows[name], filled[name] = kept, count
        return Workbook("xlsx", sheet_rows, hidden, filled)


def _part(target: str) -> str:
    """A relationship target as a package path: absolute from the package
    root, or relative to the workbook part in xl/."""
    if target.startswith("/"):
        return posixpath.normpath(target.lstrip("/"))
    return posixpath.normpath(posixpath.join("xl", target))


def _cell_formats(z: zipfile.ZipFile, part: str) -> list[str]:
    """The number-format code of each cell style (cellXfs), by style index."""
    styles = fromstring(z.read(part))
    custom = {}
    numfmts = styles.find(f"{MAIN}numFmts")
    if numfmts is not None:
        for nf in numfmts.iter(f"{MAIN}numFmt"):
            custom[int(nf.get("numFmtId"))] = nf.get("formatCode") or "General"
    out = []
    xfs = styles.find(f"{MAIN}cellXfs")
    if xfs is not None:
        for xf in xfs.iter(f"{MAIN}xf"):
            fid = int(xf.get("numFmtId") or 0)
            out.append(custom.get(fid) or BUILTIN_FORMATS.get(fid, "General"))
    return out


def _column(letters: str) -> int:
    n = 0
    for ch in letters.upper():
        n = n * 26 + (ord(ch) - 64)
    return n


def _rows(src, shared: list[str], formats: list[str], date1904: bool) -> Iterator[tuple[int, dict[int, Cell]]]:
    """(row number, {column: cell}) for each row holding something: only the
    cells the file holds, never expanded here."""
    row_number = 0
    by_column: dict[int, Cell] = {}
    position = 0
    sheet_data = None
    for event, el in iterparse(src, events=("start", "end")):
        tag = el.tag
        if event == "start":
            if tag == f"{MAIN}sheetData":
                sheet_data = el
            continue
        if tag == f"{MAIN}c":
            ref = el.get("r")
            m = _REF.fullmatch(ref) if ref else None
            position = _column(m.group(1)) if m else position + 1
            if position > MAX_COLUMNS:
                raise Refused("This file has a cell beyond Excel's last column.", status=422)
            cell = _cell(el, shared, formats, date1904)
            if not cell.is_blank:
                by_column[position] = cell
            el.clear()
        elif tag == f"{MAIN}row":
            r = el.get("r")
            row_number = int(r) if r and r.isdigit() else row_number + 1
            if by_column:
                yield row_number, by_column
            by_column, position = {}, 0
            if sheet_data is not None:
                sheet_data.clear()  # detach the rows read, so memory stays flat
            else:
                el.clear()


def _cell(el, shared: list[str], formats: list[str], date1904: bool) -> Cell:
    t = el.get("t") or "n"
    s = el.get("s") or "0"  # no style index means style 0
    fmt = formats[int(s)] if s.isdigit() and int(s) < len(formats) else "General"
    v = el.find(f"{MAIN}v")
    raw = v.text if v is not None else None
    formula = el.find(f"{MAIN}f")
    has_formula = formula is not None
    if t == "inlineStr":
        inline = el.find(f"{MAIN}is")
        return _text(text_of(inline) if inline is not None else "", fmt)
    if raw is None:
        # An empty saved result exists only as text (t="str" with <v></v>);
        # any other formula with no value in <v> has no saved value.
        if t == "str" and v is not None:
            return BLANK_CELL
        if not has_formula:
            return BLANK_CELL
        # As the file writes it; a shared formula's other cells hold no text.
        return Cell(C.FORMULA_WITHOUT_VALUE, f"={formula.text}" if formula.text else "formula", fmt)
    if t == "s":
        index = int(raw) if raw.strip().isdigit() else -1
        if not 0 <= index < len(shared):
            return Cell(C.ERROR, "#REF!", fmt)  # a damaged reference: never another string
        return _text(shared[index], fmt)
    if t == "str":
        return _text(unescape(raw), fmt)
    if t == "b":
        return Cell(C.BOOLEAN, raw.strip() in ("1", "true"), fmt)
    if t == "e":
        return Cell(C.ERROR, raw, fmt)
    if t == "d":
        return _iso_cell(raw.strip(), fmt)
    try:
        number = int(raw) if re.fullmatch(r"-?\d+", raw) else float(raw)
    except ValueError:
        return Cell(C.ERROR, "#VALUE!", fmt)
    f = ExcelFormat.of(fmt)
    if f.is_date:
        return _date_cell(number, f, fmt, date1904)
    return Cell(C.NUMBER, number, fmt)


def _iso_cell(raw: str, fmt: str) -> Cell:
    """An ISO 8601 date cell (t="d"): a date and time (an offset, if given,
    is kept), a date, or a time of day."""
    try:
        if "T" in raw or " " in raw:
            return Cell(C.DATETIME, dt.datetime.fromisoformat(raw.replace("Z", "+00:00")), fmt)
        if ":" in raw:
            return Cell(C.TIME, dt.time.fromisoformat(raw), fmt)
        return Cell(C.DATETIME, dt.datetime.combine(dt.date.fromisoformat(raw), dt.time()), fmt)
    except ValueError:
        return Cell(C.INVALID_DATE, raw, fmt)


def _text(value: str, fmt: str) -> Cell:
    if value == "":
        return BLANK_CELL
    return Cell(C.TEXT, value, None if fmt == "General" else fmt)


WINDOWS_EPOCH = dt.datetime(1899, 12, 30)  # serial 61 onwards (after Excel's fictitious 29 Feb 1900)
MAC_EPOCH = dt.datetime(1904, 1, 1)
LAST_SERIAL = 2_958_465  # 31 December 9999 (any time that day)
LAST_SERIAL_1904 = LAST_SERIAL - 1_462


def _date_cell(serial: float, f: ExcelFormat, fmt: str, date1904: bool) -> Cell:
    """A date-formatted number: one rule for every workbook."""
    if f.has_elapsed:
        return Cell(C.DURATION, dt.timedelta(milliseconds=round(serial * 86_400_000)), fmt)
    last = LAST_SERIAL_1904 if date1904 else LAST_SERIAL
    if serial < 0 or serial >= last + 1:
        return Cell(C.INVALID_DATE, "#" * 8, fmt)  # Excel shows ######## for these
    days = int(serial)
    ms = round((serial - days) * 86_400_000)
    if not f.date_pattern:
        # A time-of-day format: the time the serial holds.
        return Cell(C.TIME, (dt.datetime.min + dt.timedelta(milliseconds=ms)).time(), fmt)
    if date1904:
        base = MAC_EPOCH
    elif days == 60:
        return Cell(C.INVALID_DATE, "1900-02-29", fmt)  # a day that never existed
    elif days == 0:
        return Cell(C.INVALID_DATE, "1900-01-00", fmt)
    elif days < 60:
        base = dt.datetime(1899, 12, 31)
    else:
        base = WINDOWS_EPOCH
    try:
        return Cell(C.DATETIME, base + dt.timedelta(days=days, milliseconds=ms), fmt)
    except OverflowError:
        return Cell(C.INVALID_DATE, "#" * 8, fmt)
