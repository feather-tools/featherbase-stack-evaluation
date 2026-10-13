"""The chosen sheet cut into a header and data rows (Find the header row)."""

from __future__ import annotations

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
        names.append(header_text(cell) if cell is not None and not cell.is_blank else "")
    data = [r for r in rows if header_row is None or r.number > header_row]
    return Frame(header_row, names, rows, data)
