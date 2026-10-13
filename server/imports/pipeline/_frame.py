"""The chosen sheet cut into a header and data rows (Find the header row)."""

from __future__ import annotations

import re
from dataclasses import dataclass

from imports.spreadsheet import SheetRow


@dataclass(frozen=True)
class Frame:
    header_row: int | None  # None when the file has no header
    headers: list[str]  # one per file column, already made unique
    rows: list[SheetRow]  # every filled row of the sheet
    data: list[SheetRow]  # the rows to import

    @property
    def width(self) -> int:
        return len(self.headers)


def _filled(row: SheetRow) -> int:
    return sum(1 for c in row.cells if not c.is_blank)


def default_header_row(rows: list[SheetRow]) -> int | None:
    """The first row with at least two filled cells; the first filled row
    when the sheet has one column."""
    for row in rows:
        if _filled(row) >= 2:
            return row.number
    return rows[0].number if rows else None


def frame(rows: list[SheetRow], header_row: int | None, no_header: bool, header_text) -> Frame:
    if no_header:
        header_row = None
    elif header_row is None:
        header_row = default_header_row(rows)
    width = max((len(r.cells) for r in rows), default=0)
    header = next((r for r in rows if r.number == header_row), None) if header_row else None
    names = []
    for i in range(width):
        cell = header.cells[i] if header and i < len(header.cells) else None
        text = header_text(cell).strip() if cell is not None and not cell.is_blank else ""
        names.append(_storable(text) or f"Column {i + 1}")
    data = [r for r in rows if header_row is None or r.number > header_row]
    return Frame(header_row, unique_names(names), rows, data)


_UNSTORABLE = re.compile("[\x00\ud800-\udfff]")


def _storable(name: str) -> str:
    """A header is a name, not a value: a character Postgres can't hold (NUL,
    a lone surrogate) is shown as \ufffd, visibly, so it can be renamed."""
    return _UNSTORABLE.sub("\ufffd", name)


def unique_names(names: list[str]) -> list[str]:
    """A name another column already has (letter case and spaces ignored, as
    table columns compare) gets " (2)", " (3)", ..."""
    from tables.keys import normalise_key

    taken: set[str] = set()
    out = []
    for name in names:
        candidate, n = name, 1
        while normalise_key(candidate) in taken:
            n += 1
            candidate = f"{name} ({n})"
        taken.add(normalise_key(candidate))
        out.append(candidate)
    return out
