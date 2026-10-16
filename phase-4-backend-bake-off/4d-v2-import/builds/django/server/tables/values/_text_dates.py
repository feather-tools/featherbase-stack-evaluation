"""Dates written as text (reading-cell-values, "Dates written as text").

A column of text dates is read in one order, day/month or month/day, worked
out from its values: a value whose first number can only be a day (25/12)
votes day/month, one whose second can only be a day (12/25) votes month/day,
and the majority wins; when every value could be either, my own order is
used. A value is never read the other way.

    read(text, order) -> datetime | OTHER_ORDER | None
    order_of(texts, mine) -> (order, decided by the values?)
"""

from __future__ import annotations

import datetime as dt
import re
from collections import Counter

DAY_MONTH, MONTH_DAY = "day/month", "month/day"
OTHER_ORDER = "other order"  # the value is a date only in the other order

_TIME = r"(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?\s*([AaPp]\.?[Mm]\.?)?)?"
_NUMERIC = re.compile(r"^(\d{1,2})([/.\-])(\d{1,2})\2(\d{4}|\d{2})" + _TIME + r"$")
_ISO = re.compile(r"^(\d{4})-(\d{1,2})-(\d{1,2})" + _TIME + r"$")
_FULL = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october",
         "november", "december"]
_MONTH_NAMES = {**{m: i for i, m in enumerate(_FULL, start=1)},
                **{m[:3]: i for i, m in enumerate(_FULL, start=1)}, "sept": 9}
_DAY_NAME_MONTH = re.compile(r"^(\d{1,2})[ \-]([A-Za-z]{3,9})\.?,?[ \-](\d{4})" + _TIME + r"$")
_MONTH_NAME_DAY = re.compile(r"^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})" + _TIME + r"$")


def _year(text: str) -> int:
    """A two-digit year as Excel reads one: 00–29 are 2000–2029, 30–99 1930–1999."""
    y = int(text)
    if len(text) == 2:
        y += 2000 if y < 30 else 1900
    return y


def _month(name: str) -> int | None:
    return _MONTH_NAMES.get(name.lower().rstrip("."))


def _make(year: int, month: int, day: int, time_groups) -> dt.datetime | None:
    hh, mm, ss, frac, ampm = time_groups
    try:
        hour = int(hh) if hh else 0
        if ampm:
            if not 1 <= hour <= 12:
                return None
            hour = hour % 12 + (12 if ampm[0] in "Pp" else 0)
        micro = int((frac or "0").ljust(6, "0")[:6])
        return dt.datetime(year, month, day, hour, int(mm or 0), int(ss or 0), micro)
    except ValueError:
        return None


def _numeric(text: str):
    """(first, second, year, time groups) of a d/m/y or m/d/y value."""
    m = _NUMERIC.match(text)
    if not m:
        return None
    return int(m.group(1)), int(m.group(3)), _year(m.group(4)), m.groups()[4:]


def read(text: str, order: str) -> dt.datetime | str | None:
    s = text.strip()
    if parts := _numeric(s):
        first, second, year, time = parts
        day, month = (first, second) if order == DAY_MONTH else (second, first)
        value = _make(year, month, day, time)
        if value is not None:
            return value
        other_day, other_month = month, day
        return OTHER_ORDER if _make(year, other_month, other_day, time) is not None else None
    if m := _ISO.match(s):
        return _make(int(m.group(1)), int(m.group(2)), int(m.group(3)), m.groups()[3:])
    if m := _DAY_NAME_MONTH.match(s):
        month = _month(m.group(2))
        return _make(int(m.group(3)), month, int(m.group(1)), m.groups()[3:]) if month else None
    if m := _MONTH_NAME_DAY.match(s):
        month = _month(m.group(1))
        return _make(int(m.group(3)), month, int(m.group(2)), m.groups()[3:]) if month else None
    return None


def looks_like_text_date(text: str) -> bool:
    return any(read(text, order) not in (None, OTHER_ORDER) for order in (DAY_MONTH, MONTH_DAY))


def order_of(texts: list[str], mine: str) -> tuple[str, bool]:
    """The column's order, and whether its values decided it (else it is mine)."""
    votes: Counter = Counter()
    for text in texts:
        parts = _numeric(text.strip())
        if not parts:
            continue
        first, second, year, time = parts
        day_first = _make(year, second, first, time) is not None
        month_first = _make(year, first, second, time) is not None
        if day_first and not month_first:
            votes[DAY_MONTH] += 1
        elif month_first and not day_first:
            votes[MONTH_DAY] += 1
    if votes[DAY_MONTH] > votes[MONTH_DAY]:
        return DAY_MONTH, True
    if votes[MONTH_DAY] > votes[DAY_MONTH]:
        return MONTH_DAY, True
    return mine, False
