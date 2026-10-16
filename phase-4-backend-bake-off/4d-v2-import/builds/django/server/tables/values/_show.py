"""How a stored value is shown (design §2.1)."""

from __future__ import annotations

import datetime as dt
from decimal import ROUND_HALF_UP, Decimal, localcontext

from accounts.viewer import MONTH_DAY, Viewer
from tables.values._spec import ColumnSpec
from tables.values.excel_format import _group, general, render_date

_TIME = {"minute": "hh:mm", "second": "hh:mm:ss", "millisecond": "hh:mm:ss.000"}


def fixed(value: Decimal, places: int, *, thousands: bool = True) -> str:
    with localcontext() as ctx:
        ctx.prec = 400  # room for any Excel number at any shown precision
        q = Decimal(value).quantize(Decimal(1).scaleb(-places), rounding=ROUND_HALF_UP)
        sign = "-" if q < 0 else ""
        whole, _, frac = format(q.copy_abs(), "f").partition(".")
    return sign + (_group(whole) if thousands else whole) + ("." + frac if frac else "")


def number_text(value: Decimal, places: int | None) -> str:
    return general(value, thousands=True) if places is None else fixed(value, places)


def default_date_pattern(viewer: Viewer) -> str:
    return "mm/dd/yyyy" if viewer.date_order == MONTH_DAY else "dd/mm/yyyy"


def show_value(value, column: ColumnSpec, viewer: Viewer) -> str:
    if value is None:
        return ""
    kind = column.type
    if kind in ("whole_number", "number"):
        return number_text(Decimal(value), column.decimal_places)
    if kind == "percent":
        return number_text(Decimal(value), column.decimal_places) + "%"
    if kind == "multiple_choice":
        return ", ".join(value)
    if kind == "currency":
        text = number_text(Decimal(value), column.decimal_places)
        if text.startswith("-"):
            return "-" + column.currency + text[1:]
        return column.currency + text
    if kind == "date":
        return render_date(column.date_pattern or default_date_pattern(viewer), value)
    if kind == "date_time":
        local = value.astimezone(viewer.zone) if isinstance(value, dt.datetime) and value.tzinfo else value
        pattern = (column.date_pattern or default_date_pattern(viewer)) + " " + _TIME.get(
            column.time_shown_to or "minute"
        )
        return render_date(pattern, local)
    if kind == "yes_no":
        return "Yes" if value else "No"
    return str(value)
