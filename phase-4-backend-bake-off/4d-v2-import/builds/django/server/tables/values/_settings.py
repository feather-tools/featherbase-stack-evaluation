"""A new column's format settings, taken from its cells (the most common
format), or from my country; shown and changeable on the review."""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass

from babel.numbers import get_currency_precision, get_currency_symbol, get_territory_currencies

from accounts.viewer import MONTH_DAY, Viewer
from tables.values import _text_dates
from tables.values import cells as C
from tables.values._show import default_date_pattern
from tables.values.cells import Cell
from tables.values.excel_format import CURRENCY_SYMBOLS, ExcelFormat
from tables.values.shown import shown_text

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
    date_order: str = ""  # how text dates are read
    date_order_from: str = DEFAULT  # CELLS when the values decided it
    has_text_dates: bool = False
    pattern_from_text: bool = False  # no cell format gave the pattern: it follows the text dates' order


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
        if type_ == "percent" and any(f.is_percent for f in numeric):
            numeric = [f for f in numeric if f.is_percent]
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
        texts = [c.value for c in cells if c.kind == C.TEXT and _text_dates.looks_like_text_date(c.value)]
        order, decided = _text_dates.order_of(texts, viewer.date_order)
        orders = dict(date_order=order, date_order_from=CELLS if decided else DEFAULT, has_text_dates=bool(texts))
        pattern = _most_common([f.date_pattern for f in dated if f.date_pattern])
        if not pattern and texts:
            pattern, orders["pattern_from_text"] = text_date_pattern(order), True
        pattern = pattern or default_date_pattern(viewer)
        if type_ == "date":
            return Settings(date_pattern=pattern, **orders)
        shown = _most_common([f.time_shown_to for f in dated if f.time_shown_to])
        return Settings(date_pattern=pattern, time_shown_to=shown or "minute", time_from=CELLS if shown else DEFAULT,
                        **orders)
    return Settings(date_order=viewer.date_order)


def text_date_pattern(order: str) -> str:
    """Dates written as text are shown in the order they are read."""
    return "mm/dd/yyyy" if order == MONTH_DAY else "dd/mm/yyyy"


def choice_options(type_: str, cells: list[Cell], keep_apart: bool) -> tuple[tuple[str, ...], list[tuple[str, list[str]]]]:
    """A new choice column's options, from its values: spellings that differ
    only in letter case become one option, with the most common spelling,
    unless kept apart. Returns the options, in the order they first appear,
    and each merge as (option, [the other spellings])."""
    from tables.values._readers import choice_parts

    values: list[str] = []
    for c in cells:
        if c.is_blank or c.kind in (C.ERROR, C.FORMULA_WITHOUT_VALUE):
            continue
        text = (c.value if c.kind == C.TEXT else shown_text(c)).strip()
        values += choice_parts(text) if type_ == "multiple_choice" else ([text] if text else [])
    if keep_apart:
        return tuple(dict.fromkeys(values)), []
    groups: dict[str, list[str]] = {}
    for v in values:
        groups.setdefault(v.casefold(), []).append(v)
    options, merges = [], []
    for spellings in groups.values():
        option = _most_common(spellings)
        options.append(option)
        others = [s for s in dict.fromkeys(spellings) if s != option]
        if others:
            merges.append((option, others))
    return tuple(options), merges
