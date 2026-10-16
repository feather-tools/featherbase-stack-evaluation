"""Excel number-format codes: what a cell shows (design §2.1).

Hand-rolled: no maintained Python library renders Excel formats (see
FRAMEWORK-USAGE.md). A format decides only how a value is shown, and the
text a number cell gives a Text column; it never decides a stored number.
An unsupported code is treated as General.

    ExcelFormat.of(code)            parsed once per code, cached
      .kind                         general | number | percent | currency | date | text
      .decimals                     None for General
      .currency                     "₹", "$", "€", "£", "¥" or ""
      .is_date, .has_time, .time_shown_to, .date_pattern
      .render(value, kind)          the text Excel shows
"""

from __future__ import annotations

import datetime as dt
import logging
import re
from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal, localcontext
from functools import lru_cache

log = logging.getLogger("featherbase.values")

# General shows scientific notation outside this range (pinned by tests;
# the spec says only "when very small or very large").
GENERAL_MAX = Decimal("1E15")
GENERAL_MIN = Decimal("1E-9")

CURRENCY_SYMBOLS = ("₹", "$", "€", "£", "¥")
_RUPEE_WORDS = ("Rs.", "Rs", "INR")

_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August",
           "September", "October", "November", "December"]
_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


def round15(value: float | int | Decimal) -> Decimal:
    """The number a cell holds, rounded as Excel rounds: 15 significant digits."""
    if isinstance(value, Decimal):
        d = value
    elif isinstance(value, int):
        d = Decimal(value)
    else:
        d = Decimal(repr(float(value)))
    if d == 0:
        return Decimal(0)
    return Decimal(f"{d:.15g}")


def _plain(d: Decimal) -> str:
    text = format(d, "f")
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text or "0"


def _group(int_digits: str) -> str:
    out = []
    for i, ch in enumerate(reversed(int_digits)):
        if i and i % 3 == 0:
            out.append(",")
        out.append(ch)
    return "".join(reversed(out))


def general(value: float | int | Decimal, *, thousands: bool = False) -> str:
    """Excel's General format: up to 15 significant digits, scientific
    notation when very small or very large."""
    d = round15(value)
    if d == 0:
        return "0"
    sign = "-" if d < 0 else ""
    a = abs(d)
    if a >= GENERAL_MAX or a < GENERAL_MIN:
        return sign + _scientific(a)
    text = _plain(a)
    if thousands:
        whole, _, frac = text.partition(".")
        text = _group(whole) + ("." + frac if frac else "")
    return sign + text


def _scientific(a: Decimal, decimals: int | None = None, plus: bool = True, width: int = 2) -> str:
    exp = a.adjusted()
    mantissa = a.scaleb(-exp)
    if decimals is None:
        m = _plain(round15(mantissa))
    else:
        m = format(mantissa.quantize(Decimal(1).scaleb(-decimals), rounding=ROUND_HALF_UP), "f")
        if Decimal(m) >= 10:  # 9.99 rounded up
            exp += 1
            m = format((mantissa / 10).quantize(Decimal(1).scaleb(-decimals), rounding=ROUND_HALF_UP), "f")
    sign = "-" if exp < 0 else ("+" if plus else "")
    return f"{m}E{sign}{abs(exp):0{width}d}"


# --- parsing ---------------------------------------------------------------

_TOKEN = re.compile(
    r'"[^"]*"'          # quoted literal
    r"|\\."              # escaped character
    r"|\[[^\]]*\]"       # [Red], [$₹-4009], [$-409], [h]
    r"|_."               # padding the width of a character
    r"|\*."              # repeat a character to fill
    r"|.",
    re.S,
)


def _split_sections(code: str) -> list[str]:
    sections, current = [], []
    for tok in _TOKEN.findall(code):
        if tok == ";":
            sections.append("".join(current))
            current = []
        else:
            current.append(tok)
    sections.append("".join(current))
    return sections


def _literal(tok: str) -> str | None:
    """The literal text a token adds, or None when it is a placeholder."""
    if tok.startswith('"'):
        return tok[1:-1]
    if tok.startswith("\\"):
        return tok[1]
    if tok.startswith("_"):
        return " "
    if tok.startswith("*"):
        return ""
    if tok.startswith("["):
        inner = tok[1:-1]
        if inner.startswith("$"):
            symbol = inner[1:].split("-", 1)[0]
            return symbol
        return ""  # colours, conditions, locales
    if tok in "$-+/():!^&'~{}<>= ,₹€£¥":
        return tok
    return None


_DATE_LETTERS = set("yYmMdDhHsS")


def _is_date_section(section: str) -> bool:
    for tok in _TOKEN.findall(section):
        if tok.startswith("[") and tok.lower() in ("[h]", "[hh]", "[m]", "[mm]", "[s]", "[ss]"):
            return True
        if len(tok) == 1 and tok in _DATE_LETTERS:
            return True
    return False


@dataclass(frozen=True)
class _NumberSection:
    prefix: str
    suffix: str
    min_int: int
    thousands: bool
    scale: int  # thousands scaling commas
    decimals: int
    optional_decimals: int  # trailing '#' decimals
    percent: int
    scientific: bool
    sci_plus: bool
    text_only: bool  # "@"
    mask: tuple = ()  # integer placeholders with literals between them, as in 000-000
    exponent_digits: int = 2  # E+000 shows three
    has_digits: bool = True  # False for a section of text only, such as "-"


_DIGITS = ("0", "#", "?")


def _digits_follow(toks: list[str], i: int) -> bool:
    """A point is the decimal point when digit placeholders come right after
    it (.00) or came before it (0.00)."""
    before = any(tok in _DIGITS for tok in toks[:i])
    after = i + 1 < len(toks) and toks[i + 1] in _DIGITS
    return before or after


def _engineering(section: str) -> bool:
    """Scientific notation with more than one integer placeholder (##0.0E+0)
    is engineering notation, which isn't supported."""
    toks = _TOKEN.findall(section)
    for i, tok in enumerate(toks):
        if tok in ("E", "e") and i + 1 < len(toks) and toks[i + 1] in ("+", "-"):
            point = next((j for j in range(i) if toks[j] == "."), i)
            return sum(1 for t_ in toks[:point] if t_ in _DIGITS) > 1
    return False


def _integer_mask(toks: list[str]) -> tuple[tuple, int, int]:
    """Literals between the integer placeholders (000-000): the mask and the
    token range it covers; empty when the integer part is plain."""
    end = len(toks)
    for i, tok in enumerate(toks):
        if tok == "." or tok in ("E", "e"):
            end = i
            break
    places = [i for i, tok in enumerate(toks[:end]) if tok in _DIGITS]
    if not places:
        return (), -1, -1
    first, last = places[0], places[-1]
    middle = toks[first:last + 1]
    if all(tok in _DIGITS or tok == "," for tok in middle):
        return (), -1, -1
    # Each item keeps whether it is a placeholder, so a quoted "0" is text.
    mask = tuple(("digit", tok) if tok in _DIGITS else ("text", _literal(tok) if _literal(tok) is not None else tok)
                 for tok in middle if tok != ",")
    return mask, first, last


def _parse_number_section(section: str) -> _NumberSection:
    toks = _TOKEN.findall(section)
    mask, mask_first, mask_last = _integer_mask(toks)
    prefix, suffix = [], []
    min_int = 0
    thousands = False
    scale = 0
    decimals = 0
    optional = 0
    percent = 0
    sci = False
    sci_plus = True
    seen_digit = False
    after_point = False
    in_exponent = False
    done_digits = False
    pending_commas = 0  # commas after a digit placeholder, not yet known to group or scale
    text_only = False
    exponent_digits = 2
    i = 0
    while i < len(toks):
        tok = toks[i]
        if mask and mask_first <= i <= mask_last:
            if tok == "0":
                min_int += 1
            seen_digit = seen_digit or tok in _DIGITS
            i += 1
            continue  # the mask renders this part
        if tok == "@":
            text_only = True
        elif tok in ("0", "#", "?") and not done_digits:
            if pending_commas:
                thousands = True  # a comma between digit placeholders groups thousands
                pending_commas = 0
            seen_digit = True
            if in_exponent:
                pass
            elif after_point:
                decimals += 1
                optional = optional + 1 if tok == "#" else 0
            elif tok == "0":
                min_int += 1
        elif tok == "." and not after_point and not done_digits and _digits_follow(toks, i):
            scale += pending_commas  # commas right before the point scale
            pending_commas = 0
            after_point = True
        elif tok == "," and seen_digit and not done_digits:
            pending_commas += 1
        elif tok in ("E", "e") and seen_digit and i + 1 < len(toks) and toks[i + 1] in ("+", "-"):
            sci = True
            sci_plus = toks[i + 1] == "+"
            in_exponent = True
            exponent_digits = 0
            j = i + 2
            while j < len(toks) and toks[j] in _DIGITS:
                exponent_digits += 1
                j += 1
            i += 1
        elif tok == "%":
            percent += 1
            (suffix if seen_digit else prefix).append("%")
        else:
            lit = _literal(tok)
            if lit is None:
                lit = tok  # an unknown character: shown as written
            if seen_digit:
                scale += pending_commas  # each trailing comma scales by a thousand
                pending_commas = 0
                done_digits = True
                suffix.append(lit)
            else:
                prefix.append(lit)
        i += 1
    scale += pending_commas
    return _NumberSection("".join(prefix), "".join(suffix), min_int, thousands and not mask, scale, decimals,
                          optional, percent, sci, sci_plus, text_only, mask=mask, has_digits=seen_digit,
                          exponent_digits=max(1, exponent_digits))


@dataclass(frozen=True)
class ExcelFormat:
    code: str
    kind: str = "general"
    decimals: int | None = None
    currency: str = ""
    thousands: bool = False
    is_date: bool = False
    has_time: bool = False
    time_shown_to: str = ""  # minute | second | millisecond, when has_time
    date_pattern: str = ""  # the date part of the code, such as dd/mm/yyyy
    _sections: tuple = field(default=(), repr=False, compare=False)

    @staticmethod
    @lru_cache(maxsize=2048)
    def of(code: str | None) -> "ExcelFormat":
        code = (code or "General").strip() or "General"
        try:
            return _parse(code)
        except Exception:  # noqa: BLE001
            # Every code this module doesn't support is turned into General by
            # _parse itself; an exception here is a bug. The cell still shows
            # (as General), and the bug is logged as one.
            log.exception("couldn't parse the number format %r; shown as General", code)
            return ExcelFormat(code)

    @property
    def has_elapsed(self) -> bool:
        """An elapsed-time format such as [h]:mm: the value is a duration."""
        return self.is_date and bool(re.search(r"\[(h+|m+|s+)\]", self.code_for_dates, re.I))

    @property
    def is_percent(self) -> bool:
        return self.kind == "percent"

    def render(self, value, kind: str = "number") -> str:
        if isinstance(value, dt.datetime) or isinstance(value, dt.date) or isinstance(value, dt.time):
            if self.is_date:
                return render_date(self.code_for_dates, value)
            if isinstance(value, dt.datetime):
                return render_date("dd/mm/yyyy hh:mm" if value.time() != dt.time() else "dd/mm/yyyy", value)
            return str(value)
        if isinstance(value, dt.timedelta):
            return render_duration(self.code if self.is_date else "[h]:mm", value)
        if isinstance(value, bool):
            return "TRUE" if value else "FALSE"
        if isinstance(value, str):
            return value
        if self.kind == "general" or not self._sections:
            return general(value)
        if self.is_date:
            return general(value)
        return self._render_number(round15(value))

    @property
    def code_for_dates(self) -> str:
        return _split_sections(self.code)[0]

    def _render_number(self, d: Decimal) -> str:
        # Room for any Excel number (up to 1E308) at any shown precision.
        with localcontext() as ctx:
            ctx.prec = 400
            return self._render_number_in_context(d)

    def _render_number_in_context(self, d: Decimal) -> str:
        sections = self._sections
        neg = d < 0
        if len(sections) == 1:
            section, sign = sections[0], "-" if neg else ""
        elif len(sections) == 2:
            section, sign = (sections[1], "") if neg else (sections[0], "")
        else:
            if d == 0:
                section, sign = sections[2], ""
            else:
                section, sign = (sections[1], "") if neg else (sections[0], "")
        s: _NumberSection = section
        if not s.has_digits and not s.text_only:
            return f"{s.prefix}{s.suffix}"  # a section of text only shows just its text
        if s.text_only and not (s.min_int or s.decimals):
            return general(d)
        a = abs(d) * (Decimal(100) ** s.percent) / (Decimal(1000) ** s.scale)
        if s.scientific:
            body = (_scientific(a, s.decimals, s.sci_plus, s.exponent_digits) if a
                    else "0" + ("." + "0" * s.decimals if s.decimals else "") + "E+" + "0" * s.exponent_digits)
        else:
            q = a.quantize(Decimal(1).scaleb(-s.decimals), rounding=ROUND_HALF_UP)
            text = format(q, "f")
            whole, _, frac = text.partition(".")
            if s.optional_decimals and frac:
                keep = len(frac) - s.optional_decimals
                frac = frac[:keep] + frac[keep:].rstrip("0")
            whole = whole.lstrip("0")
            if s.mask:
                whole = _fill_mask(whole, s.mask)
            elif len(whole) < s.min_int:
                whole = "0" * (s.min_int - len(whole)) + whole
            if s.thousands and whole:
                whole = _group(whole)
            body = whole + ("." + frac if frac else "")
        if neg and q_is_zero(body):
            sign = ""
        return f"{sign}{s.prefix}{body}{s.suffix}"


def _fill_mask(digits: str, mask: tuple) -> str:
    """Digits fill a mask's placeholders from the right; literals stay; a
    placeholder with no digit left shows 0, nothing (#) or a space (?);
    digits left over go in front."""
    left = list(digits)
    out = []
    for kind, item in reversed(mask):
        if kind == "digit":
            if left:
                out.append(left.pop())
            else:
                out.append({"0": "0", "#": "", "?": " "}[item])
        else:
            out.append(item)
    return "".join(left) + "".join(reversed(out))


def q_is_zero(body: str) -> bool:
    return not any(ch.isdigit() and ch != "0" for ch in body)


def _is_fraction(section: str) -> bool:
    """A fraction such as # ?/? or 0/100: a slash between digit placeholders."""
    bare = "".join(tok for tok in _TOKEN.findall(section) if _literal(tok) is None or tok == "/")
    return re.search(r"[0#?]\s*/\s*[0-9#?]", bare) is not None


def _has_general(section: str) -> bool:
    """General inside a section, as in General;[Red]General."""
    bare = "".join(tok for tok in _TOKEN.findall(section) if not tok.startswith(('"', "\\", "[")))
    return "general" in bare.lower()


def _has_condition(section: str) -> bool:
    """A conditional section such as [>=100]."""
    return any(tok.startswith("[") and tok[1:2] in "<>=" for tok in _TOKEN.findall(section))


def _parse(code: str) -> ExcelFormat:
    if code.lower() == "general":
        return ExcelFormat("General")
    if code == "@":
        return ExcelFormat(code, kind="text")
    raw_sections = _split_sections(code)
    first = raw_sections[0]
    if _is_date_section(first):
        return _parse_date(code, first)
    if any(_is_fraction(s) or _has_condition(s) or _has_general(s) or _engineering(s) for s in raw_sections):
        return ExcelFormat(code)  # fractions and conditions aren't supported: shown as General
    sections = tuple(_parse_number_section(s) for s in raw_sections[:3])
    main = sections[0]
    currency = _currency_in(main.prefix + main.suffix)
    if main.percent:
        kind = "percent"
    elif currency:
        kind = "currency"
    elif main.text_only:
        kind = "text"
    else:
        kind = "number"
    return ExcelFormat(code, kind=kind, decimals=main.decimals, currency=currency,
                       thousands=main.thousands, _sections=sections)


def _currency_in(text: str) -> str:
    for word in _RUPEE_WORDS:
        if word in text:
            return "₹"
    for symbol in CURRENCY_SYMBOLS:
        if symbol in text:
            return symbol
    return ""


# --- dates -----------------------------------------------------------------

_DATE_TOKEN = re.compile(
    r'"[^"]*"|\\.|\[[^\]]*\]|AM/PM|am/pm|A/P|a/p|yyyy|yy|mmmmm|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|h|ss|s|\.0{1,3}|.',
    re.I | re.S,
)


_PART_LETTERS = ("y", "m", "d", "h", "s")


_ELAPSED = ("[h]", "[hh]", "[m]", "[mm]", "[s]", "[ss]")


def _is_part(tok: str) -> bool:
    low = tok.lower()
    return (low[:1] in _PART_LETTERS and low.isalpha()) or low in _ELAPSED


def _date_tokens(code: str) -> list[str]:
    """Tokens of a date code, with minutes told apart from months: m or mm
    right after an hour, or right before a second, is minutes (MI / MIMI)."""
    toks = _DATE_TOKEN.findall(code)
    parts = [i for i, tok in enumerate(toks) if _is_part(tok)]
    out = list(toks)
    for n, i in enumerate(parts):
        low = toks[i].lower()
        if low not in ("m", "mm"):
            continue
        before = toks[parts[n - 1]].lower() if n > 0 else ""
        after = toks[parts[n + 1]].lower() if n + 1 < len(parts) else ""
        if before in ("h", "hh", "[h]", "[hh]") or after in ("s", "ss", "[s]", "[ss]"):
            out[i] = "MI" if low == "m" else "MIMI"
    return out


def _parse_date(code: str, section: str) -> ExcelFormat:
    toks = _date_tokens(section)
    lows = [t.lower() for t in toks]
    has_time = any(t in ("h", "hh", "mi", "mimi", "s", "ss", "[h]", "[hh]", "[m]", "[mm]", "[s]") for t in lows)
    has_date = any(t[:1] in "ymd" and t not in ("mi", "mimi") for t in lows if not t.startswith(("[", '"', "\\")))
    if any(t.startswith(".0") for t in lows):
        shown = "millisecond"
    elif any(t in ("s", "ss") for t in lows):
        shown = "second"
    elif has_time:
        shown = "minute"
    else:
        shown = ""
    pattern = ""
    if has_date:
        # The date part: from the first date token to the last one.
        idx = [i for i, t in enumerate(lows) if t[:1] in "ymd" and t not in ("mi", "mimi")]
        part = toks[idx[0]: idx[-1] + 1]
        # Quoted and escaped literals stay quoted, so the pattern renders
        # them as text, never as date letters.
        pattern = "".join(t if t.startswith(('"', "\\")) else _pattern_text(t) for t in part).strip()
    return ExcelFormat(code, kind="date", is_date=True, has_time=has_time, time_shown_to=shown,
                       date_pattern=pattern)


def _pattern_text(tok: str) -> str:
    low = tok.lower()
    if low[:1] in "ymd" and low not in ("mi", "mimi"):
        return low
    if tok.startswith('"'):
        return tok[1:-1]
    if tok.startswith("\\"):
        return tok[1]
    if tok.startswith("["):
        return ""
    return tok


def render_date(code: str, value) -> str:
    """Render a date, datetime or time with an Excel date code."""
    if isinstance(value, dt.date) and not isinstance(value, dt.datetime):
        value = dt.datetime.combine(value, dt.time())
    if isinstance(value, dt.time):
        value = dt.datetime.combine(dt.date(1899, 12, 31), value)
    toks = _date_tokens(_split_sections(code)[0])
    ampm = any(t.lower() in ("am/pm", "a/p") for t in toks)
    out = []
    for tok in toks:
        low = tok.lower()
        if low == "yyyy":
            out.append(f"{value.year:04d}")
        elif low == "yy":
            out.append(f"{value.year % 100:02d}")
        elif low == "mmmmm":
            out.append(_MONTHS[value.month - 1][0])
        elif low == "mmmm":
            out.append(_MONTHS[value.month - 1])
        elif low == "mmm":
            out.append(_MONTHS[value.month - 1][:3])
        elif low == "mm":
            out.append(f"{value.month:02d}")
        elif low == "m":
            out.append(str(value.month))
        elif low == "dddd":
            out.append(_DAYS[value.weekday()])
        elif low == "ddd":
            out.append(_DAYS[value.weekday()][:3])
        elif low == "dd":
            out.append(f"{value.day:02d}")
        elif low == "d":
            out.append(str(value.day))
        elif low in ("hh", "h"):
            hour = value.hour
            if ampm:
                hour = hour % 12 or 12
            out.append(f"{hour:02d}" if low == "hh" else str(hour))
        elif low == "mimi":
            out.append(f"{value.minute:02d}")
        elif low == "mi":
            out.append(str(value.minute))
        elif low == "ss":
            out.append(f"{value.second:02d}")
        elif low == "s":
            out.append(str(value.second))
        elif low.startswith(".0"):
            digits = len(low) - 1
            frac = f"{value.microsecond:06d}"[:digits]
            out.append("." + frac)
        elif low in ("am/pm", "a/p"):
            pm = value.hour >= 12
            out.append(("PM" if pm else "AM") if low == "am/pm" else ("P" if pm else "A"))
        else:
            lit = _pattern_text(tok)
            out.append(lit)
    return "".join(out)


def render_duration(code: str, value: dt.timedelta) -> str:
    """Elapsed time: [h], [m] or [s] is the total in that unit; later mm, ss
    and .0 are what remains."""
    total_ms = round(value.total_seconds() * 1000)
    sign = "-" if total_ms < 0 else ""
    total_ms = abs(total_ms)
    toks = _date_tokens(_split_sections(code)[0])
    out = []
    elapsed = None  # the unit of the leading [h]/[m]/[s]
    for tok in toks:
        low = tok.lower()
        if low in ("[h]", "[hh]", "[m]", "[mm]", "[s]", "[ss]"):
            elapsed = low[1]
            width = len(low) - 2
            n = total_ms // {"h": 3_600_000, "m": 60_000, "s": 1000}[elapsed]
            out.append(f"{n:0{width}d}")
        elif low in ("mimi", "mi", "mm", "m"):
            n = (total_ms // 60_000) % 60 if elapsed == "h" else (total_ms // 60_000)
            out.append(f"{n:02d}" if low in ("mimi", "mm") else str(n))
        elif low in ("ss", "s"):
            n = (total_ms // 1000) % 60 if elapsed in ("h", "m") else total_ms // 1000
            out.append(f"{n:02d}" if low == "ss" else str(n))
        elif low in ("hh", "h"):
            n = total_ms // 3_600_000
            out.append(f"{n:02d}" if low == "hh" else str(n))
        elif low.startswith(".0"):
            digits = len(low) - 1
            out.append("." + f"{total_ms % 1000:03d}"[:digits])
        else:
            out.append(_pattern_text(tok))
    return sign + "".join(out)
