from __future__ import annotations

import zipfile
from dataclasses import dataclass, field
from typing import BinaryIO

from featherbase.errors import Refused
from tables.values.cells import Cell

LIMIT_ROWS = 50_000
# Rows kept in memory per sheet: the limit, plus room for rows above a header.
KEEP_ROWS = LIMIT_ROWS + 1_000
# Cells read per sheet, so a small compressed file can't fill memory.
LIMIT_CELLS = 5_000_000
# Characters of text across all cells of one workbook, counting a shared
# string once per cell that uses it.
LIMIT_TEXT_CHARACTERS = 200_000_000
# Cells read across all sheets of one workbook.
LIMIT_WORKBOOK_CELLS = 10_000_000
# All parts together, uncompressed, checked before anything is read.
LIMIT_UNCOMPRESSED_BYTES = 1_000_000_000


@dataclass(frozen=True)
class SheetRow:
    number: int  # the spreadsheet's row number, 1-based
    cells: list[Cell]


@dataclass(frozen=True)
class SheetInfo:
    name: str
    hidden: bool
    rows: int  # filled rows


@dataclass
class Workbook:
    kind: str  # "xlsx" or "csv"
    sheet_rows: dict[str, list[SheetRow]]  # at most KEEP_ROWS filled rows per sheet
    hidden: set[str] = field(default_factory=set)
    filled: dict[str, int] = field(default_factory=dict)  # every filled row, kept or not

    @property
    def sheets(self) -> list[SheetInfo]:
        return [SheetInfo(n, n in self.hidden, self.filled_rows(n)) for n in self.sheet_rows]

    def filled_rows(self, sheet: str) -> int:
        return self.filled.get(sheet, len(self.sheet_rows[sheet]))

    def rows_below(self, sheet: str, header_row: int | None) -> int:
        """Filled rows below the header (all of them when there is none)."""
        if header_row is None:
            return self.filled_rows(sheet)
        above = sum(1 for r in self.sheet_rows[sheet] if r.number <= header_row)
        return self.filled_rows(sheet) - above

    @property
    def default_sheet(self) -> str:
        """The first visible sheet whose header row has at least two filled
        cells and at least one row below it; else the first visible sheet
        with any data; else the first sheet."""
        visible = [n for n in self.sheet_rows if n not in self.hidden]
        for name in visible:
            rows = self.sheet_rows[name]
            header = next((i for i, r in enumerate(rows) if _filled(r) >= 2), None)
            if header is not None and header + 1 < len(rows):
                return name
        for name in visible:
            if self.sheet_rows[name]:
                return name
        return next(iter(self.sheet_rows))

    def rows(self, sheet: str) -> list[SheetRow]:
        if sheet not in self.sheet_rows:
            raise Refused(f"This file has no sheet called {sheet}.", status=422)
        return self.sheet_rows[sheet]


def _filled(row: SheetRow) -> int:
    return sum(1 for c in row.cells if not c.is_blank)


OLE_SIGNATURE = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"  # Microsoft's compound file (old .xls, encrypted .xlsx)
PASSWORD_PROTECTED = "This workbook is password-protected. Remove the password in Excel and upload it again."


def open_workbook(file: BinaryIO, name: str) -> Workbook:
    """The file's rows, by its content (never its name), or Refused with the
    spec's sentence."""
    head = file.read(8)
    file.seek(0)
    if head.startswith(b"PK"):
        if not _is_xlsx(file):
            raise Refused(_not_a_spreadsheet(), status=422)
        from imports.spreadsheet._xlsx import read_xlsx

        return read_xlsx(file)
    if head == OLE_SIGNATURE:
        raise Refused(_old_container(file, name), status=422)
    from imports.spreadsheet._csv import decode, read_csv

    data = file.read()
    file.seek(0)
    text = decode(data)
    if text is None:
        raise Refused(_not_a_spreadsheet(), status=422)
    workbook = read_csv(name, text)
    if not any(workbook.sheet_rows.values()):
        raise Refused(empty(name), status=422)
    return workbook


def empty(name: str) -> str:
    return f"{name} is empty. Upload an .xlsx or .csv file with rows in it."


def sheet_has_too_many_cells(sheet: str) -> str:
    return f"The sheet {sheet} has more than {LIMIT_CELLS:,} cells; the limit is {LIMIT_CELLS:,} per import."


def refuse_over(kind: str):
    """A workbook over a per-file budget (Q16)."""
    if kind == "text":
        raise Refused(
            f"This workbook holds more than {LIMIT_TEXT_CHARACTERS:,} characters of text; "
            f"the limit is {LIMIT_TEXT_CHARACTERS:,} per file.", status=422)
    raise Refused(
        f"This workbook has more than {LIMIT_WORKBOOK_CELLS:,} cells; "
        f"the limit is {LIMIT_WORKBOOK_CELLS:,} per file.", status=422)


def _old_container(file: BinaryIO, name: str) -> str:
    """Why an OLE compound file can't be read: Excel saves a password-protected
    workbook as one with an EncryptedPackage stream, and an old .xls (BIFF) as
    one with a Workbook (or, before Excel 97, Book) stream (V9, V17)."""
    import olefile

    try:
        with olefile.OleFileIO(file) as ole:
            streams = {"/".join(path) for path in ole.listdir()}
    except OSError:
        return _not_a_spreadsheet()
    finally:
        file.seek(0)
    if "EncryptedPackage" in streams:
        return PASSWORD_PROTECTED
    if streams & {"Workbook", "Book"}:
        return f"{name} is in the old Excel format. Open it in Excel, save it as .xlsx, and upload that."
    return _not_a_spreadsheet()


def _is_xlsx(file: BinaryIO) -> bool:
    try:
        with zipfile.ZipFile(file) as z:
            ok = "xl/workbook.xml" in z.namelist()
    except zipfile.BadZipFile:
        ok = False
    file.seek(0)
    return ok


def _not_a_spreadsheet() -> str:
    return "This file isn't a spreadsheet. Upload an .xlsx or .csv file."


# The parsed-sheet cache beside an upload (review only; design §2.3).

def to_json(workbook: Workbook) -> dict:
    """The parsed-sheet cache. Each distinct text is stored once and cells
    refer to it by number, as the workbook's shared strings do."""
    strings: dict[str, int] = {}

    def cell(c: Cell) -> list:
        if c.kind == "text":
            index = strings.setdefault(c.value, len(strings))
            return ["text#", index] if c.format is None else ["text#", index, c.format]
        return c.to_json()

    sheets = {
        name: [[r.number, [cell(c) for c in r.cells]] for r in rows]
        for name, rows in workbook.sheet_rows.items()
    }
    return {
        "kind": workbook.kind,
        "hidden": sorted(workbook.hidden),
        "filled": workbook.filled,
        "strings": list(strings),
        "sheets": sheets,
    }


def from_json(data: dict) -> Workbook:
    strings = data.get("strings", [])

    def cell(c: list) -> Cell:
        if c[0] == "text#":
            return Cell("text", strings[c[1]], c[2] if len(c) > 2 else None)
        return Cell.from_json(c)

    return Workbook(
        data["kind"],
        {name: [SheetRow(n, [cell(c) for c in cells]) for n, cells in rows] for name, rows in data["sheets"].items()},
        set(data["hidden"]),
        data.get("filled", {}),
    )
