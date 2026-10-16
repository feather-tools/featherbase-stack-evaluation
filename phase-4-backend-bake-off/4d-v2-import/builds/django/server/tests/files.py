"""Spreadsheet files generated in code for tests (tasks.md: "Test files are
generated in code by the tests themselves")."""

from __future__ import annotations

import csv
import datetime as dt
import io
from dataclasses import dataclass
from typing import Any

import xlsxwriter


@dataclass
class Fmt:
    """A number or date cell with an Excel number format."""

    value: Any
    format: str


@dataclass
class Formula:
    """A formula cell. value=None writes it without a saved value."""

    formula: str
    value: Any = None


@dataclass
class Error:
    """An Excel error cell, such as #N/A, saved as a formula's value."""

    code: str = "#N/A"


def xlsx(sheets: dict[str, list[list[Any]]], *, hidden: tuple[str, ...] = ()) -> bytes:
    """An .xlsx with the given sheets, each a list of rows of cell values.

    Plain Python values are written as Excel writes them: str as text, int and
    float as General numbers, bool as TRUE/FALSE, datetime with a date format.
    None leaves the cell empty.
    """
    out = io.BytesIO()
    book = xlsxwriter.Workbook(out, {"in_memory": True, "strings_to_numbers": False})
    formats: dict[str, Any] = {}

    def fmt(code: str):
        if code not in formats:
            formats[code] = book.add_format({"num_format": code})
        return formats[code]

    no_value_formulas: list[tuple[str, int, int, str]] = []
    for name, rows in sheets.items():
        sheet = book.add_worksheet(name)
        if name in hidden:
            sheet.hide()
        for r, row in enumerate(rows):
            for c, value in enumerate(row):
                if value is None:
                    continue
                if isinstance(value, Fmt):
                    if isinstance(value.value, (dt.datetime, dt.date)):
                        sheet.write_datetime(r, c, value.value, fmt(value.format))
                    elif isinstance(value.value, str):
                        sheet.write_string(r, c, value.value, fmt(value.format))
                    else:
                        sheet.write_number(r, c, value.value, fmt(value.format))
                elif isinstance(value, Formula):
                    if value.value is None:
                        no_value_formulas.append((name, r, c, value.formula))
                        sheet.write_formula(r, c, value.formula, None, "")
                    else:
                        sheet.write_formula(r, c, value.formula, None, value.value)
                elif isinstance(value, Error):
                    sheet.write_formula(r, c, "=NA()", None, value.code)
                elif isinstance(value, bool):
                    sheet.write_boolean(r, c, value)
                elif isinstance(value, (int, float)):
                    sheet.write_number(r, c, value)
                elif isinstance(value, dt.datetime):
                    sheet.write_datetime(r, c, value, fmt("dd/mm/yyyy hh:mm"))
                elif isinstance(value, dt.date):
                    sheet.write_datetime(r, c, dt.datetime.combine(value, dt.time()), fmt("dd/mm/yyyy"))
                else:
                    sheet.write_string(r, c, str(value))
    book.close()
    data = out.getvalue()
    if no_value_formulas:
        data = _strip_formula_values(data)
    return data


def _strip_formula_values(data: bytes) -> bytes:
    """XlsxWriter always saves a value with a formula; remove empty saved
    values so the file holds formulas saved without a value, as Excel does
    when calculation is off."""
    import re
    import zipfile

    src = zipfile.ZipFile(io.BytesIO(data))
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as dst:
        for item in src.infolist():
            content = src.read(item.filename)
            if item.filename.startswith("xl/worksheets/sheet"):
                text = content.decode()
                # <c r="B2" t="str"><f>…</f><v></v></c>  ->  <c r="B2"><f>…</f></c>
                text = re.sub(r'<c r="([A-Z]+\d+)"( s="\d+")? t="str"><f>([^<]*)</f><v></v></c>',
                              r'<c r="\1"\2><f>\3</f></c>', text)
                content = text.encode()
            dst.writestr(item, content)
    return out.getvalue()


def csv_bytes(rows: list[list[Any]], *, encoding="utf-8", delimiter=",", bom=False) -> bytes:
    text = io.StringIO()
    writer = csv.writer(text, delimiter=delimiter, lineterminator="\r\n")
    for row in rows:
        writer.writerow(["" if v is None else v for v in row])
    data = text.getvalue().encode(encoding)
    if bom and encoding == "utf-8":
        data = b"\xef\xbb\xbf" + data
    return data


SUPPLIER_HEADER = ["Name", "Code", "Rating", "Active", "Since"]


def suppliers(n: int = 40) -> list[list[Any]]:
    """The clean suppliers sheet of slice 1's Try it: Name, Code, Rating, Active, Since."""
    rows: list[list[Any]] = [list(SUPPLIER_HEADER)]
    for i in range(1, n + 1):
        rows.append([
            f"Supplier {i}",
            f"SUP-{i:03}",
            (i % 5) + 1,
            "Yes" if i % 3 else "No",
            dt.date(2020, 1, 1) + dt.timedelta(days=17 * i),
        ])
    return rows


def xls(rows: list[list[Any]], sheet: str = "Suppliers") -> bytes:
    """A real old-format .xls (BIFF8), written by xlwt."""
    import xlwt

    book = xlwt.Workbook()
    ws = book.add_sheet(sheet)
    date_style = xlwt.easyxf(num_format_str="dd/mm/yyyy")
    for r, row in enumerate(rows):
        for c, value in enumerate(row):
            if isinstance(value, dt.date):
                ws.write(r, c, dt.datetime.combine(value, dt.time()), date_style)
            elif value is not None:
                ws.write(r, c, value)
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


def encrypted(xlsx_bytes: bytes, password: str = "secret") -> bytes:
    """An .xlsx protected by a password, as Excel saves one."""
    from msoffcrypto.format.ooxml import OOXMLFile

    out = io.BytesIO()
    OOXMLFile(io.BytesIO(xlsx_bytes)).encrypt(password, out)
    return out.getvalue()


# The first bytes of a JPEG photo.
JPEG = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00" + b"\x00" * 64
