"""How a type is suggested for a new table's column (spreadsheet-import,
"How a type is suggested"): the first type in the spec's order that at
least 90% of the column's non-blank values fit."""

from __future__ import annotations

from dataclasses import dataclass

from accounts.viewer import Viewer
from tables.values import cells as C
from tables.values._readers import READERS
from tables.values._spec import ColumnSpec, Fits, Reading
from tables.values.cells import Cell

THRESHOLD = 0.9


@dataclass(frozen=True)
class Suggestion:
    type: str
    reason: str


def _fits(type_: str, cell: Cell, reading: Reading) -> bool:
    return isinstance(READERS[type_].read(cell, ColumnSpec(type_), reading), Fits)


def _is_date_time(cell: Cell, reading: Reading) -> bool:
    return cell.kind == C.DATETIME and _fits("date_time", cell, reading) and not _fits("date", cell, reading)


def _is_date(cell: Cell, reading: Reading) -> bool:
    return cell.kind == C.DATETIME and _fits("date", cell, reading)


# (type, does a value look like it, reason shown), in the spec's order.
_ORDER = [
    ("yes_no", lambda c, r: _fits("yes_no", c, r), "Only yes and no values"),
    ("whole_number", lambda c, r: _fits("whole_number", c, r), "Whole numbers"),
    ("number", lambda c, r: _fits("number", c, r), "Numbers"),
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
