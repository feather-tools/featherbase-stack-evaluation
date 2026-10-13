from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass(frozen=True)
class ColumnSpec:
    """A column's type and settings: everything reading and showing need.

    Built from a stored Column, or from a planned column of a new table, so
    the same rules check both.
    """

    type: str
    decimal_places: int | None = None  # None: as stored, shown as General
    currency: str = ""  # a symbol, such as "₹"
    options: tuple[str, ...] = ()
    date_pattern: str = ""  # such as dd/mm/yyyy, from the cells' format
    time_shown_to: str = ""  # minute | second | millisecond
    link_to: int | None = None  # the linked table's id
    name: str = ""

    @staticmethod
    def of_column(column) -> "ColumnSpec":
        return ColumnSpec(
            type=column.type,
            decimal_places=column.decimal_places,
            currency=column.currency,
            options=tuple(column.options or ()),
            date_pattern=column.date_pattern,
            time_shown_to=column.time_shown_to,
            link_to=column.link_to_id,
            name=column.name,
        )


@dataclass(frozen=True)
class Reading:
    """The per-column choices that decide how a cell is read (stored on
    ImportColumn, so Rows to fix reads typed text the same way)."""

    time_zone: str = "UTC"
    date_order: str = "day/month"
    phone_country: str = ""
    percent_reading: str = "percentages"  # or "fractions"
    keep_spaces: bool = False
    keep_links: bool = False
    keep_phones: bool = False
    keep_spellings_apart: bool = False
    links: Any = field(default=None, compare=False, hash=False)  # a LinkLookup port


@dataclass(frozen=True)
class Fits:
    value: Any
    notes: tuple[str, ...] = ()  # what was done: "trimmed", "https added", ...


@dataclass(frozen=True)
class DoesntFit:
    reason: str  # the spec's reason text, such as "isn't a whole number"
