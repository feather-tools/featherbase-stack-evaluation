"""One reader per column type, behind values.read (an internal seam).

Each reader turns a Cell into a stored value (Fits) or a reason
(DoesntFit), as tables/reading-cell-values says, one small table per type.
"""

from __future__ import annotations

import datetime as dt
import re
from decimal import Decimal, InvalidOperation, localcontext
from zoneinfo import ZoneInfo

from django.core.exceptions import ValidationError
from django.core.validators import EmailValidator, URLValidator

from tables.values import _phones, _text_dates
from tables.values import cells as C
from tables.values._spec import ColumnSpec, DoesntFit, Fits, Reading
from tables.values.cells import Cell
from tables.values.excel_format import CURRENCY_SYMBOLS, ExcelFormat, round15
from tables.values import reasons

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
            return DoesntFit(reasons.longer_than(TEXT_LIMIT))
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
            return DoesntFit(reasons.HAS_DECIMALS)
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
                return DoesntFit(reasons.more_decimals_than(column.currency or "the currency"))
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


def _when(cell: Cell, reading: Reading) -> dt.datetime | DoesntFit:
    """The date and time a date cell, or a date written as text, holds."""
    if cell.kind == C.DATETIME:
        return _to_ms(cell.value)
    if cell.kind == C.TEXT:
        value = _text_dates.read(cell.value, reading.date_order)
        if value == _text_dates.OTHER_ORDER:
            return DoesntFit(f"isn't a date in {reading.date_order} order")
        if isinstance(value, dt.datetime):
            return _to_ms(value)
    return DoesntFit("isn't a date")


class DateReader(Reader):
    def read(self, cell, column, reading):
        if bad := _common(cell):
            return bad
        value = _when(cell, reading)
        if isinstance(value, DoesntFit):
            return value
        if value.tzinfo is not None:
            value = value.astimezone(ZoneInfo(reading.time_zone)).replace(tzinfo=None)
        if value.time() != dt.time():
            return DoesntFit("isn't a date")
        return Fits(value.date())


class DateTimeReader(Reader):
    def read(self, cell, column, reading):
        if bad := _common(cell):
            return bad
        value = _when(cell, reading)
        if isinstance(value, DoesntFit):
            return value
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


class PercentReader(_NumberReader):
    """A percent cell holding 0.125 is 12.5; a plain number or a text number
    is the percentage itself, unless read as fractions; "12.5%" is 12.5."""

    not_a_number = "isn't a percentage"

    def read(self, cell, column, reading):
        if bad := _common(cell):
            return bad
        fraction = reading.percent_reading == "fractions"
        if cell.kind == C.NUMBER:
            n = round15(cell.value)
            fraction = fraction or ExcelFormat.of(cell.format).is_percent
        elif cell.kind == C.TEXT:
            text = cell.value.strip()
            if text.endswith("%"):
                text, fraction = text[:-1], False
            n = number_from_text(text)
        else:
            n = None
        if n is None:
            return DoesntFit(self.not_a_number)
        return Fits(_plain_decimal(round15(n * 100)) if fraction else n)


def _plain_decimal(d: Decimal) -> Decimal:
    """Without trailing zeros, never in exponent form: 12.500 → 12.5, 10.0 → 10."""
    d = d.normalize()
    return d.quantize(Decimal(1)) if d.as_tuple().exponent > 0 else d


def _choice_text(cell: Cell) -> str:
    return (cell.value if cell.kind == C.TEXT else _shown(cell)).strip()


def _option(text: str, options: tuple[str, ...]) -> str | None:
    """The option a value names: its own spelling first, else ignoring letter case."""
    if text in options:
        return text
    folded = text.casefold()
    return next((o for o in options if o.casefold() == folded), None)


class SingleChoiceReader(Reader):
    def read(self, cell, column, reading):
        if bad := _common(cell):
            return bad
        text = _choice_text(cell)
        option = _option(text, column.options)
        if option is None:
            return DoesntFit(reasons.NOT_AN_OPTION)
        return Fits(option, ("spelling merged",) if option != text else ())


def choice_parts(text: str) -> list[str]:
    return [p.strip() for p in text.split(",") if p.strip()]


class MultipleChoiceReader(Reader):
    def read(self, cell, column, reading):
        if bad := _common(cell):
            return bad
        chosen: list[str] = []
        merged = False
        for part in choice_parts(_choice_text(cell)):
            option = _option(part, column.options)
            if option is None:
                return DoesntFit(reasons.NOT_AN_OPTION)
            merged = merged or option != part
            if option not in chosen:
                chosen.append(option)
        return Fits(chosen, ("spelling merged",) if merged else ())


_EMAIL = EmailValidator()
_URL = URLValidator(schemes=["http", "https"])


class EmailReader(Reader):
    def read(self, cell, column, reading):
        if bad := _common(cell):
            return bad
        text = _choice_text(cell)
        try:
            _EMAIL(text)
        except ValidationError:
            return DoesntFit("isn't an email address")
        return Fits(text)


class UrlReader(Reader):
    """A web address missing https:// gets it, unless kept as written."""

    def read(self, cell, column, reading):
        if bad := _common(cell):
            return bad
        text = _choice_text(cell)
        full = text if "://" in text else f"https://{text}"
        try:
            _URL(full)
        except ValidationError:
            return DoesntFit("isn't a web address")
        if full == text or reading.keep_links:
            return Fits(text)
        return Fits(full, ("https added",))


class PhoneReader(Reader):
    def read(self, cell, column, reading):
        if bad := _common(cell):
            return bad
        text = _choice_text(cell)
        if not _phones.is_phone(text):
            return DoesntFit("isn't a phone number")
        if reading.keep_phones:
            return Fits(text)
        tidied = _phones.tidy(text, reading.phone_country)
        return Fits(tidied, ("phone tidied",) if tidied != text else ())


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


class LinkReader(Reader):
    """A value names a record of the linked table (tables.links): by its key,
    then its display column; never by its internal number."""

    def read(self, cell, column, reading):
        if bad := _common(cell):
            return bad
        if reading.links is None:
            raise ValueError("a link column is read with the linked table's lookup")
        found = reading.links.find(_choice_text(cell))
        return DoesntFit(found) if isinstance(found, str) else Fits(found)


READERS: dict[str, Reader] = {
    "text": TextReader(),
    "long_text": LongTextReader(),
    "whole_number": WholeNumberReader(),
    "number": NumberReader(),
    "currency": CurrencyReader(),
    "percent": PercentReader(),
    "yes_no": YesNoReader(),
    "date": DateReader(),
    "date_time": DateTimeReader(),
    "single_choice": SingleChoiceReader(),
    "multiple_choice": MultipleChoiceReader(),
    "email": EmailReader(),
    "url": UrlReader(),
    "phone": PhoneReader(),
    "link": LinkReader(),
}
