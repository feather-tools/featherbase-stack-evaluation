"""How a type is suggested for a new table's column (spreadsheet-import,
"How a type is suggested"): the first type in the spec's order that at
least 90% of the column's non-blank values fit."""

from __future__ import annotations

import re
from dataclasses import dataclass

from accounts.viewer import Viewer
from tables.values import cells as C
from tables.values._readers import READERS
from tables.values._spec import ColumnSpec, Fits, Reading
from tables.values.cells import Cell
from tables.values.shown import shown_text

THRESHOLD = 0.9


@dataclass(frozen=True)
class Suggestion:
    type: str
    reason: str


def _fits(type_: str, cell: Cell, reading: Reading) -> bool:
    return isinstance(READERS[type_].read(cell, ColumnSpec(type_), reading), Fits)


_LEADING_ZERO = re.compile(r"0\d+")


def leading_zero(cell: Cell) -> bool:
    """Digits with a leading zero, as written or as the cell's format shows
    them (00042, or 42 formatted 00000): a code, never a number or a phone."""
    if cell.kind == C.TEXT:
        return _LEADING_ZERO.fullmatch(cell.value.strip()) is not None
    if cell.kind == C.NUMBER:
        return _LEADING_ZERO.fullmatch(shown_text(cell)) is not None
    return False


def _number_like(type_: str):
    return lambda c, r: not leading_zero(c) and _fits(type_, c, r)


def _is_date_time(cell: Cell, reading: Reading) -> bool:
    return cell.kind == C.DATETIME and _fits("date_time", cell, reading) and not _fits("date", cell, reading)


def _is_date(cell: Cell, reading: Reading) -> bool:
    return cell.kind == C.DATETIME and _fits("date", cell, reading)


# (type, does a value look like it, reason shown), in the spec's order.
_ORDER = [
    ("yes_no", lambda c, r: _fits("yes_no", c, r), "Only yes and no values"),
    ("whole_number", _number_like("whole_number"), "Whole numbers"),
    ("number", _number_like("number"), "Numbers"),
    ("date_time", _is_date_time, "Dates with times"),
    ("date", _is_date, "Dates"),
]


def suggest(cells: list[Cell], viewer: Viewer) -> Suggestion:
    reading = Reading(time_zone=viewer.time_zone, date_order=viewer.date_order, phone_country=viewer.country)
    values = [c for c in cells if not c.is_blank]
    if not values:
        return Suggestion("text", "Text")
    need = THRESHOLD * len(values)
    for type_, looks_like, reason in _ORDER:
        if sum(1 for c in values if looks_like(c, reading)) >= need:
            return Suggestion(type_, reason)
    return Suggestion("text", "Text")
