"""The .csv adapter: every value is a text cell (spreadsheet-import, "A .csv
file"; Q1 for encodings and separators).

Encoding: UTF-8 with or without a BOM, UTF-16 by its BOM, else Windows-1252,
whose five undefined bytes (0x81, 0x8D, 0x8F, 0x90, 0x9D) are read as
Latin-1 rather than replaced, so no value is silently changed.
Separator: comma, semicolon or tab, worked out by csv.Sniffer; comma when
it can't tell.
"""

from __future__ import annotations

import codecs
import csv
import io
import unicodedata

from featherbase.errors import Refused
from imports.spreadsheet import _workbook
from imports.spreadsheet._workbook import SheetRow, Workbook
from tables.values.cells import Cell

SEPARATORS = ",;\t"
SNIFF_CHARACTERS = 64_000
# A text file holds almost no control characters (a stray NUL, say); a
# binary one holds many.
CONTROL_SHARE = 0.01
CONTROL_ALLOWANCE = 8


def _latin1_for_undefined(error: UnicodeDecodeError):
    return error.object[error.start:error.end].decode("latin-1"), error.end


codecs.register_error("featherbase-latin1", _latin1_for_undefined)


def decode(data: bytes) -> str | None:
    """The file's text, or None when it isn't text."""
    if data.startswith(codecs.BOM_UTF8):
        text = data[len(codecs.BOM_UTF8):].decode("utf-8", errors="strict")
    elif data.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)):
        try:
            text = data.decode("utf-16")
        except UnicodeDecodeError:
            return None
    else:
        try:
            text = data.decode("utf-8")
        except UnicodeDecodeError:
            text = data.decode("cp1252", errors="featherbase-latin1")
    controls = sum(1 for ch in text[:SNIFF_CHARACTERS] if unicodedata.category(ch) == "Cc" and ch not in "\t\r\n")
    if controls > max(CONTROL_ALLOWANCE, CONTROL_SHARE * min(len(text), SNIFF_CHARACTERS)):
        return None
    return text


def _separator(text: str) -> str:
    sample = text[:SNIFF_CHARACTERS]
    first_line = sample.splitlines()[0] if sample else ""
    try:
        found = csv.Sniffer().sniff(sample, delimiters=SEPARATORS).delimiter
    except csv.Error:
        found = ","
    return found if found in first_line else ","


def read_csv(name: str, text: str) -> Workbook:
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=_separator(text))
    kept: list[SheetRow] = []
    count = cells = characters = 0
    for number, values in enumerate(reader, start=1):
        row = [Cell.text(v) for v in values]
        while row and row[-1].is_blank:
            row.pop()
        if not any(not c.is_blank and c.value.strip() for c in row):
            continue  # an empty row
        count += 1
        cells += len(row)
        characters += sum(len(v) for v in values)
        if cells > _workbook.LIMIT_CELLS:
            raise Refused(_workbook.sheet_has_too_many_cells(name), status=422)
        if characters > _workbook.LIMIT_TEXT_CHARACTERS:
            _workbook.refuse_over("text")
        if count <= _workbook.KEEP_ROWS:
            kept.append(SheetRow(number, row))
    sheet = sheet_name(name)
    return Workbook("csv", {sheet: kept}, set(), {sheet: count})


def sheet_name(file_name: str) -> str:
    """A CSV's one sheet is named after the file, as Excel names it."""
    stem = file_name.rsplit("/", 1)[-1]
    return stem[: -len(".csv")] if stem.lower().endswith(".csv") else stem.rsplit(".", 1)[0] or stem
