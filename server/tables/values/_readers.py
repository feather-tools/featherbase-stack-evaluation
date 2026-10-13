"""One reader per column type, behind values.read (an internal seam).

Each reader turns a Cell into a stored value (Fits) or a reason
(DoesntFit), as tables/reading-cell-values says, one small table per type.
"""

from __future__ import annotations

import datetime as dt
import re
from decimal import Decimal, InvalidOperation, localcontext
from zoneinfo import ZoneInfo

from tables.values import cells as C
from tables.values._spec import ColumnSpec, DoesntFit, Fits, Reading
from tables.values.cells import Cell
from tables.values.excel_format import CURRENCY_SYMBOLS, ExcelFormat, round15

TEXT_LIMIT = 255
MAX_EXPONENT = 308  # Excel's numbers are doubles: about 1E-308 to 1E308
# NUL, and lone UTF-16 surrogates: Postgres text can hold neither.
_UNSTORABLE = re.compile("[\x00\ud800-\udfff]")

_NUMBER_TEXT = re.compile(r"^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?(?:[eE][+-]?\d+)?$")


def number_from_text(text: str) -> Decimal | None:
    """The number a text spells: 42, -3.5, 1,200, 1.2E3. None otherwise."""
    s = text.strip()
    if not s or not _NUMBER_TEXT.match(s) or not re.search(r"\d", s):
        return None
    try:
        n = Decimal(s.replace(",", ""))
    except InvalidOperation:
        return None
    if n and abs(n.adjusted()) > MAX_EXPONENT:
        return None  # beyond any number Excel can hold
    return round15(n)


def _shown(cell: Cell) -> str:
    from tables.values.shown import shown_text

    return shown_text(cell)


def _common(cell: Cell) -> DoesntFit | None:
    """Reasons that apply to every type."""
    if cell.kind == C.ERROR:
        return DoesntFit("is an Excel error")
    if cell.kind == C.FORMULA_WITHOUT_VALUE:
        return DoesntFit("has no saved value")
    if cell.kind == C.INVALID_DATE:
        return DoesntFit("isn't a date")
    if cell.kind == C.TEXT and _UNSTORABLE.search(cell.value):
        return DoesntFit("has a character that can't be stored")
    return None


class Reader:
    def read(self, cell: Cell, column: ColumnSpec, reading: Reading) -> Fits | DoesntFit:
        raise NotImplementedError


class TextReader(Reader):
    long = False

    def read(self, cell, column, reading):
        if bad := _common(cell):
            return bad
        text = cell.value if cell.kind == C.TEXT else _shown(cell)
        notes: tuple[str, ...] = ()
        if not self.long and not reading.keep_spaces:
            trimmed = text.strip()
            if trimmed != text:
                notes = ("trimmed",)
            text = trimmed
        if not self.long and len(text) > TEXT_LIMIT:
            return DoesntFit(f"is longer than {TEXT_LIMIT} characters")
        return Fits(text, notes)


class LongTextReader(TextReader):
    long = True


class _NumberReader(Reader):
    not_a_number = "isn't a number"

    def number(self, cell: Cell) -> Decimal | None:
        if cell.kind == C.NUMBER:
            return round15(cell.value)
        if cell.kind == C.TEXT:
            return number_from_text(cell.value)
        return None

    def read(self, cell, column, reading):
        if bad := _common(cell):
            return bad
        n = self.number(cell)
        if n is None:
            return DoesntFit(self.not_a_number)
        return self.check(n, cell, column)

    def check(self, n: Decimal, cell: Cell, column: ColumnSpec):
        return Fits(n)


class WholeNumberReader(_NumberReader):
    not_a_number = "isn't a whole number"

    def check(self, n, cell, column):
        if n != n.to_integral_value():
            return DoesntFit("has decimals")
        return Fits(Decimal(int(n)))


class NumberReader(_NumberReader):
    pass


def _decimals_of(n: Decimal) -> int:
    exp = n.normalize().as_tuple().exponent
    return max(0, -exp) if isinstance(exp, int) else 0


class CurrencyReader(_NumberReader):
    def read(self, cell, column, reading):
        if bad := _common(cell):
            return bad
        symbol = ""
        if cell.kind == C.NUMBER:
            n = round15(cell.value)
            symbol = ExcelFormat.of(cell.format).currency
        elif cell.kind == C.TEXT:
            symbol, rest = _split_currency(cell.value)
            n = number_from_text(rest)
        else:
            n = None
        if n is None:
            return DoesntFit(self.not_a_number)
        if symbol and column.currency and symbol != column.currency:
            return DoesntFit(f"is in {symbol}, not {column.currency}")
        places = column.decimal_places
        if places is not None:
            if _decimals_of(n) > places:
                return DoesntFit(f"has more decimals than {column.currency or 'the currency'} allows")
            with localcontext() as ctx:
                ctx.prec = 400  # room for any Excel number
                n = n.quantize(Decimal(1).scaleb(-places))
        return Fits(n)


_SYMBOLS = ("Rs.", "Rs", "INR", *CURRENCY_SYMBOLS)


def _split_currency(text: str) -> tuple[str, str]:
    """A currency symbol before or after the number, with an optional sign
    before the symbol (-₹1,200.00). Returns the symbol and the signed number text."""
    s = text.strip()
    sign = ""
    if s and s[0] in "+-":
        sign, s = s[0], s[1:].lstrip()
    for symbol in _SYMBOLS:
        found = "₹" if symbol in ("Rs.", "Rs", "INR") else symbol
        if s.startswith(symbol):
            return found, sign + s[len(symbol):].strip()
        if s.endswith(symbol):
            return found, sign + s[: -len(symbol)].strip()
    return "", sign + s


def _to_ms(value: dt.datetime) -> dt.datetime:
    """Kept to the millisecond, rounding float noise (09:14:59.9999 → 09:15:00.000)."""
    us = value.microsecond
    ms = (us + 500) // 1000
    base = value.replace(microsecond=0)
    return base + dt.timedelta(milliseconds=ms)


class DateReader(Reader):
    def read(self, cell, column, reading):
        if bad := _common(cell):
            return bad
        if cell.kind == C.DATETIME:
            value = _to_ms(cell.value)
            if value.tzinfo is not None:
                value = value.astimezone(ZoneInfo(reading.time_zone)).replace(tzinfo=None)
            if value.time() != dt.time():
                return DoesntFit("isn't a date")
            return Fits(value.date())
        return DoesntFit("isn't a date")


class DateTimeReader(Reader):
    def read(self, cell, column, reading):
        if bad := _common(cell):
            return bad
        if cell.kind == C.DATETIME:
            value = _to_ms(cell.value)
            if value.tzinfo is None:
                zone = ZoneInfo(reading.time_zone)
                local = value.replace(tzinfo=zone)  # fold=0: an ambiguous time is its first occurrence
                try:
                    back = local.astimezone(dt.timezone.utc).astimezone(zone).replace(tzinfo=None)
                except OverflowError:
                    return DoesntFit("isn't a date")  # past what can be stored (year 10000 in UTC)
                if back != value:
                    return DoesntFit("isn't a date")  # a time that doesn't exist there (a DST gap)
                value = local
            return Fits(value)
        return DoesntFit("isn't a date")


_YES = {"yes", "y", "1", "true"}
_NO = {"no", "n", "0", "false"}


class YesNoReader(Reader):
    def read(self, cell, column, reading):
        if bad := _common(cell):
            return bad
        if cell.kind == C.BOOLEAN:
            return Fits(bool(cell.value))
        if cell.kind == C.NUMBER and cell.value in (0, 1):
            return Fits(cell.value == 1)
        if cell.kind == C.TEXT:
            low = cell.value.strip().lower()
            if low in _YES:
                return Fits(True)
            if low in _NO:
                return Fits(False)
        return DoesntFit("isn't yes or no")


READERS: dict[str, Reader] = {
    "text": TextReader(),
    "long_text": LongTextReader(),
    "whole_number": WholeNumberReader(),
    "number": NumberReader(),
    "currency": CurrencyReader(),
    "date": DateReader(),
    "date_time": DateTimeReader(),
    "yes_no": YesNoReader(),
}
