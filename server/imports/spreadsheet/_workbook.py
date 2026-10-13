from __future__ import annotations

import zipfile
from dataclasses import dataclass, field
from typing import BinaryIO

from featherbase.errors import Refused
from tables.values.cells import Cell

LIMIT_ROWS = 50_000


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
    sheet_rows: dict[str, list[SheetRow]]
    hidden: set[str] = field(default_factory=set)

    @property
    def sheets(self) -> list[SheetInfo]:
        return [SheetInfo(n, n in self.hidden, len(r)) for n, r in self.sheet_rows.items()]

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


def open_workbook(file: BinaryIO, name: str) -> Workbook:
    head = file.read(8)
    file.seek(0)
    if head.startswith(b"PK"):
        if not _is_xlsx(file):
            raise Refused(_not_a_spreadsheet(), status=422)
        from imports.spreadsheet._xlsx import read_xlsx

        return read_xlsx(file)
    raise Refused(_not_a_spreadsheet(), status=422)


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
    return {
        "kind": workbook.kind,
        "hidden": sorted(workbook.hidden),
        "sheets": {
            name: [[r.number, [c.to_json() for c in r.cells]] for r in rows]
            for name, rows in workbook.sheet_rows.items()
        },
    }


def from_json(data: dict) -> Workbook:
    return Workbook(
        data["kind"],
        {
            name: [SheetRow(n, [Cell.from_json(c) for c in cells]) for n, cells in rows]
            for name, rows in data["sheets"].items()
        },
        set(data["hidden"]),
    )
