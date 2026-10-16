"""The normalised cell every file adapter produces (design §2.1)."""

from __future__ import annotations

import datetime as dt
import re
from dataclasses import dataclass
from typing import Any

# NUL, and lone UTF-16 surrogates: Postgres text can hold neither.
UNSTORABLE = re.compile("[\x00\ud800-\udfff]")

BLANK = "blank"
TEXT = "text"
NUMBER = "number"
BOOLEAN = "boolean"
DATETIME = "datetime"  # a date, or a date with a time; value is a naive datetime
TIME = "time"  # a time of day with no date
DURATION = "duration"  # [h]:mm; value is a timedelta
ERROR = "error"  # value is the error code, such as "#N/A"
FORMULA_WITHOUT_VALUE = "formula_without_value"
INVALID_DATE = "invalid_date"  # Excel's 29 February 1900 (serial 60), which never existed; value is the text shown


@dataclass(frozen=True, slots=True)
class Cell:
    kind: str
    value: Any = None
    format: str | None = None  # the Excel number-format code; None for CSV and text

    @property
    def is_blank(self) -> bool:
        return self.kind == BLANK or (self.kind == TEXT and self.value == "")

    @staticmethod
    def text(value: str) -> "Cell":
        return Cell(TEXT, value) if value != "" else BLANK_CELL

    # JSON form, for the parsed-sheet cache and for waiting rows' held cells.
    def to_json(self) -> list:
        value = self.value
        if self.kind == DATETIME:
            value = value.isoformat()
        elif self.kind == TIME:
            value = value.isoformat()
        elif self.kind == DURATION:
            value = value.total_seconds()
        if self.format is None:
            return [self.kind, value]
        return [self.kind, value, self.format]

    @staticmethod
    def from_json(data: list) -> "Cell":
        kind, value = data[0], data[1]
        fmt = data[2] if len(data) > 2 else None
        if kind == DATETIME:
            value = dt.datetime.fromisoformat(value)
        elif kind == TIME:
            value = dt.time.fromisoformat(value)
        elif kind == DURATION:
            value = dt.timedelta(seconds=value)
        return Cell(kind, value, fmt)


BLANK_CELL = Cell(BLANK)
