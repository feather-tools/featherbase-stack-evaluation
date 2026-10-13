"""A new column's format settings, taken from its cells (the most common
format), or from my country; shown and changeable on the review."""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass

from babel.numbers import get_currency_precision, get_currency_symbol, get_territory_currencies

from accounts.viewer import Viewer
from tables.values import cells as C
from tables.values._show import default_date_pattern
from tables.values.cells import Cell
from tables.values.excel_format import CURRENCY_SYMBOLS, ExcelFormat

CELLS, COUNTRY, YOU, DEFAULT = "cells", "country", "you", "default"


@dataclass(frozen=True)
class Settings:
    decimal_places: int | None = None
    decimals_from: str = DEFAULT
    currency: str = ""
    currency_from: str = DEFAULT
    date_pattern: str = ""
    time_shown_to: str = ""
    time_from: str = DEFAULT


def country_currency(country: str) -> tuple[str, int] | None:
    """The symbol and usual decimal places of a country's currency, when it
    is one of the recognised currencies."""
    if not country:
        return None
    codes = get_territory_currencies(country)
    if not codes:
        return None
    symbol = get_currency_symbol(codes[0], locale="en_IN" if codes[0] == "INR" else "en")
    if symbol not in CURRENCY_SYMBOLS:
        return None
    return symbol, get_currency_precision(codes[0])


def _most_common(values: list) -> object | None:
    if not values:
        return None
    counts = Counter(values)
    best = max(counts.values())
    return next(v for v in values if counts[v] == best)  # ties: the first seen


def settings_for(type_: str, cells: list[Cell], viewer: Viewer) -> Settings:
    formats = [ExcelFormat.of(c.format) for c in cells if c.kind in (C.NUMBER, C.DATETIME)]
    if type_ in ("number", "percent", "currency"):
        numeric = [f for f in formats if not f.is_date]
        decimals = _most_common([None if f.kind == "general" else f.decimals for f in numeric])
        from_ = CELLS if numeric else DEFAULT
        if type_ == "currency":
            symbol = _most_common([f.currency for f in numeric if f.currency])
            if symbol:
                with_symbol = [f.decimals for f in numeric if f.currency == symbol]
                return Settings(_most_common(with_symbol), CELLS, symbol, CELLS)
            mine = country_currency(viewer.country)
            if mine:
                return Settings(mine[1], COUNTRY, mine[0], COUNTRY)
            return Settings(2, DEFAULT, "", DEFAULT)
        return Settings(decimal_places=decimals, decimals_from=from_)
    if type_ in ("date", "date_time"):
        dated = [f for f in formats if f.is_date]
        pattern = _most_common([f.date_pattern for f in dated if f.date_pattern]) or default_date_pattern(viewer)
        if type_ == "date":
            return Settings(date_pattern=pattern)
        shown = _most_common([f.time_shown_to for f in dated if f.time_shown_to])
        return Settings(date_pattern=pattern, time_shown_to=shown or "minute", time_from=CELLS if shown else DEFAULT)
    return Settings()
