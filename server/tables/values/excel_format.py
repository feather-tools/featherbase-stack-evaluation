"""Excel number-format codes: what a cell shows (design §2.1).

Hand-rolled: no maintained Python library renders Excel formats (see
FRAMEWORK-USAGE.md). The format decides only how a value is shown, never a
stored number.
"""

from __future__ import annotations

import datetime as dt
from dataclasses import dataclass
from decimal import Decimal
from functools import lru_cache


def general(value: float | int) -> str:
    """Excel's General format: up to 15 significant digits."""
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    d = Decimal(repr(value)) if isinstance(value, float) else Decimal(value)
    rounded = Decimal(f"{d:.15g}")
    text = format(rounded.normalize(), "f")
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text


@dataclass(frozen=True)
class ExcelFormat:
    code: str

    @staticmethod
    @lru_cache(maxsize=1024)
    def of(code: str | None) -> "ExcelFormat":
        return ExcelFormat(code or "General")

    def render(self, value, kind: str) -> str:
        if isinstance(value, dt.datetime):
            return value.isoformat(sep=" ")
        if isinstance(value, (int, float)):
            return general(value)
        return str(value)
