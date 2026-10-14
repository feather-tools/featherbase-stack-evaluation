"""How a type is suggested for a new table's column (spreadsheet-import,
"How a type is suggested").

The first type in the spec's order that at least 90% of the column's
non-blank values fit. Whether a value fits a type is asked of that type's
reader (its own `read`), so a suggestion and a reading can't disagree; the
suggestion's own rules sit on top:

- digits with a leading zero are a code, never a number or a phone;
- Yes/No, Percent, Currency and Phone have their own "looks like" tests,
  narrower than what their readers accept (a 0 is a number, not a "no");
- formulas without saved values and Excel errors don't count;
- when no type above Multiple choice reaches 90% but more than half of the
  values are numbers: "Mostly whole numbers" or "Mostly numbers";
- a long or multi-line value makes Text or a choice Long text.
"""

from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass

from accounts.viewer import Viewer
from tables.values import _text_dates
from tables.values import cells as C
from tables.values._readers import READERS, TEXT_LIMIT, choice_parts
from tables.values._spec import ColumnSpec, Fits, Reading
from tables.values.cells import Cell
from tables.values.excel_format import ExcelFormat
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


def _text(cell: Cell) -> str:
    return (cell.value if cell.kind == C.TEXT else shown_text(cell)).strip()


def _yes_no(cell: Cell, reading: Reading) -> bool:
    if cell.kind == C.NUMBER and ExcelFormat.of(cell.format).kind != "general":
        return False  # 0% or ₹0.00 is a number, not a "no"
    return _fits("yes_no", cell, reading)


def _percent(cell: Cell, reading: Reading) -> bool:
    return cell.kind == C.NUMBER and ExcelFormat.of(cell.format).is_percent


def _currency(cell: Cell, reading: Reading) -> bool:
    return cell.kind == C.NUMBER and bool(ExcelFormat.of(cell.format).currency)


_PHONE_CHARACTERS = re.compile(r"^\+?[\d\s\-()]+$")


def _phone(cell: Cell, reading: Reading) -> bool:
    """7 to 15 digits with a +, space, dash or bracket, or 10 to 15 digits alone."""
    if cell.kind not in (C.TEXT, C.NUMBER) or leading_zero(cell):
        return False
    text = _text(cell)
    digits = sum(ch.isdigit() for ch in text)
    if text.isdigit():
        return 10 <= digits <= 15
    if cell.kind == C.TEXT and _text_dates.looks_like_text_date(text):
        return False  # 2021-02-11 is a date
    return bool(_PHONE_CHARACTERS.match(text)) and 7 <= digits <= 15


def _number_like(type_: str):
    return lambda c, r: not leading_zero(c) and _fits(type_, c, r)


def _is_date_time(cell: Cell, reading: Reading) -> bool:
    return _fits("date_time", cell, reading) and not _fits("date", cell, reading)


def _is_date(cell: Cell, reading: Reading) -> bool:
    return _fits("date", cell, reading)


# (type, does a value look like it, reason shown), in the spec's order, up to URL.
_ORDER = [
    ("yes_no", _yes_no, "Only yes and no values"),
    ("percent", _percent, "Percent cells"),
    ("currency", _currency, "Currency cells"),
    ("phone", _phone, "Phone numbers"),
    ("whole_number", _number_like("whole_number"), "Whole numbers"),
    ("number", _number_like("number"), "Numbers"),
    ("date_time", _is_date_time, "Dates with times"),
    ("date", _is_date, "Dates"),
    ("email", lambda c, r: _fits("email", c, r), "Email addresses"),
    ("url", lambda c, r: _fits("url", c, r), "Web addresses"),
]
_TEXTUAL = ("text", "single_choice", "multiple_choice")


def suggest(cells: list[Cell], viewer: Viewer) -> Suggestion:
    reading = Reading(time_zone=viewer.time_zone, date_order=viewer.date_order, phone_country=viewer.country)
    non_blank = [c for c in cells if not c.is_blank and not (c.kind == C.TEXT and not c.value.strip())]
    values = [c for c in non_blank if c.kind not in (C.ERROR, C.FORMULA_WITHOUT_VALUE)]
    if not values:
        return Suggestion("text", "No saved values" if non_blank else "Text")
    if any(c.kind == C.TEXT and c.value.strip() for c in values):
        texts = [c for c in values if c.kind == C.TEXT]
        dates = _text_dates.order_of([c.value for c in texts], viewer.date_order)[0]
        reading = Reading(time_zone=viewer.time_zone, date_order=dates, phone_country=viewer.country)
    need = THRESHOLD * len(values)
    for type_, looks_like, reason in _ORDER:
        if sum(1 for c in values if looks_like(c, reading)) >= need:
            return Suggestion(type_, reason)
    numbers = [c for c in values if _number_like("number")(c, reading)]
    if len(numbers) > len(values) / 2:
        whole = sum(1 for c in numbers if _fits("whole_number", c, reading))
        if whole >= THRESHOLD * len(numbers):
            return Suggestion("whole_number", "Mostly whole numbers")
        return Suggestion("number", "Mostly numbers")
    suggestion = _choice(values) or Suggestion("text", "Text")
    if suggestion.type in _TEXTUAL and any(_long(c) for c in values):
        return Suggestion("long_text", "Long or multi-line values")
    return suggestion


def _long(cell: Cell) -> bool:
    text = cell.value if cell.kind == C.TEXT else shown_text(cell)
    return len(text.strip()) > TEXT_LIMIT or "\n" in text or "\r" in text


def _different(n: int) -> str:
    return "1 different value" if n == 1 else f"{n:,} different values"


def _choice(values: list[Cell]) -> Suggestion | None:
    """Multiple choice, then Single choice: fewer distinct values (spellings
    differing only in letter case are one) than a quarter of the rows."""
    quarter = len(values) / 4
    parts = [choice_parts(_text(c)) for c in values]
    distinct_parts = {p.casefold() for ps in parts for p in ps}
    if any(len(ps) >= 2 for ps in parts) and len(distinct_parts) < quarter:
        return Suggestion("multiple_choice", _different(len(distinct_parts)))
    distinct = Counter(_text(c).casefold() for c in values)
    if len(distinct) < quarter:
        return Suggestion("single_choice", _different(len(distinct)))
    return None
