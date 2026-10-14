"""Each file column of a new table: its type, settings, reading, and what
reading every cell gives (Review the columns of a new table)."""

from __future__ import annotations

from dataclasses import dataclass, replace
import threading
from collections import OrderedDict

from accounts.viewer import Viewer, zone_name
from imports.pipeline.choices import ColumnChoice
from tables.models import ColumnType
from tables.values import ColumnSpec, DoesntFit, Fits, Reading, read, settings_for, show_value, suggest
from tables.values import _phones, _text_dates
from tables.values._settings import CELLS, COUNTRY, YOU, Settings, choice_options, text_date_pattern
from tables.values.cells import Cell
from tables.values.shown import shown_text


@dataclass(frozen=True)
class ColumnPlan:
    position: int
    header: str
    name: str
    skip: bool
    spec: ColumnSpec
    reading: Reading
    settings: Settings  # where each format setting came from
    type_reason: str  # why the type was suggested, or "Chosen by you"
    name_note: str = ""  # "Saved as “Code (2)”: another column is called Code."
    merges: tuple = ()  # (option, (other spellings)) for each spelling merged into an option
    required: bool = False
    unique: bool = False
    key: bool = False  # the new table's key column: required and unique
    maps_to: int | None = None  # into an existing table: the column the values go into
    adds: bool = False  # into an existing table: a column the import adds
    gone: bool = False  # mapped to a column that no longer exists
    date_order_from: str = ""  # who decided how text dates are read: cells, you or default


@dataclass(frozen=True)
class Outcome:
    """Every cell of one column read: fits (with notes) or doesn't, by row."""

    results: tuple  # (row number, Cell, Fits | DoesntFit)

    @property
    def bad(self) -> list[tuple[int, Cell, DoesntFit]]:
        return [(n, c, r) for n, c, r in self.results if isinstance(r, DoesntFit)]

    def noted(self, note: str) -> int:
        return sum(1 for _, _, r in self.results if isinstance(r, Fits) and note in r.notes)


def plan_column(key, position: int, header: str, cells: list[Cell], choice: ColumnChoice,
                viewer: Viewer, *, memo: bool = True, links=None) -> ColumnPlan:
    """links: the LinkLookup of the table a Link column links to."""
    """key names the upload, sheet, header and column; it memoises the
    suggestion, which depends only on the cells and the viewer."""
    suggestion = _suggestion(key, cells, viewer) if memo else suggest(cells, viewer)
    type_ = choice.type or suggestion.type
    type_reason = "Chosen by you" if choice.type and choice.type != suggestion.type else suggestion.reason
    defaults = _settings.get((key, type_, viewer), lambda: settings_for(type_, cells, viewer)) if memo else \
        settings_for(type_, cells, viewer)
    settings = defaults
    if choice.decimal_places is not None:
        places = None if choice.decimal_places == "general" else choice.decimal_places
        settings = replace(settings, decimal_places=places, decimals_from=YOU)
    if choice.currency is not None:
        settings = replace(settings, currency=choice.currency, currency_from=YOU)
    if choice.time_shown_to is not None:
        settings = replace(settings, time_shown_to=choice.time_shown_to, time_from=YOU)
    if choice.date_order and settings.pattern_from_text:
        settings = replace(settings, date_pattern=text_date_pattern(choice.date_order))
    keep_apart = bool(choice.keep_spellings_apart)
    if type_ not in CHOICE_TYPES:
        options, merges = (), []
    elif memo:
        options, merges = _options.get((key, type_, keep_apart), lambda: choice_options(type_, cells, keep_apart))
    else:
        options, merges = choice_options(type_, cells, keep_apart)
    spec = ColumnSpec(
        type=type_,
        decimal_places=settings.decimal_places,
        currency=settings.currency,
        options=options,
        link_to=choice.link_to if type_ == "link" else None,
        date_pattern=settings.date_pattern,
        time_shown_to=settings.time_shown_to,
        name=choice.name or header,
    )
    reading = Reading(
        time_zone=choice.time_zone or viewer.time_zone,
        date_order=choice.date_order or settings.date_order or viewer.date_order,
        phone_country=viewer.country if choice.phone_country is None else choice.phone_country,
        percent_reading=choice.percent_reading or "percentages",
        keep_spaces=bool(choice.keep_spaces),
        keep_links=bool(choice.keep_links),
        keep_phones=bool(choice.keep_phones),
        keep_spellings_apart=keep_apart,
        links=links if type_ == "link" else None,
    )
    return ColumnPlan(position, header, choice.name or header, bool(choice.skip), spec, reading, settings,
                      type_reason, merges=tuple((o, tuple(x)) for o, x in merges),
                      required=bool(choice.required), unique=bool(choice.unique),
                      date_order_from=YOU if choice.date_order else settings.date_order_from)


CHOICE_TYPES = ("single_choice", "multiple_choice")


def plan_mapped(key, position: int, header: str, cells: list[Cell], choice: ColumnChoice, viewer: Viewer,
                column, *, links=None) -> ColumnPlan:
    """A file column going into an existing table's column: read as that
    column is (its type and settings); only how the cells are read (date
    order, time zone, percent, phone country, kept as written) comes from
    the cells and my choices."""
    spec = ColumnSpec.of_column(column)
    found = settings_for(column.type, cells, viewer)
    settings = Settings(decimal_places=spec.decimal_places, currency=spec.currency, date_pattern=spec.date_pattern,
                        time_shown_to=spec.time_shown_to, date_order=found.date_order,
                        date_order_from=found.date_order_from, has_text_dates=found.has_text_dates)
    reading = Reading(
        time_zone=choice.time_zone or viewer.time_zone,
        date_order=choice.date_order or found.date_order or viewer.date_order,
        phone_country=viewer.country if choice.phone_country is None else choice.phone_country,
        percent_reading=choice.percent_reading or "percentages",
        keep_spaces=bool(choice.keep_spaces), keep_links=bool(choice.keep_links),
        keep_phones=bool(choice.keep_phones), keep_spellings_apart=bool(choice.keep_spellings_apart),
        links=links if column.type == "link" else None,
    )
    return ColumnPlan(position, header, column.name, False, spec, reading, settings, f"Maps to {column.name}",
                      date_order_from=YOU if choice.date_order else found.date_order_from, maps_to=column.id)


def _suggestion(key, cells: list[Cell], viewer: Viewer):
    """Suggestions are computed once per column of an upload (design §2.4)."""
    return _suggestions.get((key, viewer), lambda: suggest(cells, viewer))


class _Memo:
    """A least-recently-used memo with a budget: the total weight (cells
    read) it keeps, so large uploads can't pile up in memory. Safe for
    concurrent requests: bookkeeping happens under a lock, and a value two
    requests computed at once is counted once."""

    def __init__(self, budget: int, max_entries: int = 512):
        self.budget, self.max_entries = budget, max_entries
        self.items, self.weight = OrderedDict(), 0
        self._lock = threading.Lock()

    def get(self, key, make, *, weight: int = 1):
        with self._lock:
            if key in self.items:
                self.items.move_to_end(key)
                return self.items[key][0]
        value = make()  # outside the lock: reading a column takes a while
        weight = max(1, weight)
        if weight > self.budget:
            return value  # larger than the whole memo: not kept
        with self._lock:
            if key in self.items:
                self.items.move_to_end(key)
                return self.items[key][0]
            self.items[key] = (value, weight)
            self.weight += weight
            while self.items and (self.weight > self.budget or len(self.items) > self.max_entries):
                _, (_, w) = self.items.popitem(last=False)
                self.weight -= w
        return value


CELL_BYTES = 200  # roughly what one read cell keeps (Cell, result, tuple)


def weight_of(numbered_cells) -> int:
    """About how many bytes a column's outcome keeps: each cell, plus its text."""
    text = sum(len(c.value) for _, c in numbered_cells if c.kind == "text")
    return max(1, len(numbered_cells) * CELL_BYTES + text * 2)


# About 400 MB: two uploads of 50,000 rows × 10 columns, more of smaller ones.
_reads = _Memo(budget=400_000_000)
_suggestions = _Memo(budget=2_000)
_settings = _Memo(budget=5_000)
_options = _Memo(budget=2_000)
_cells = _Memo(budget=200_000_000)  # each column's cells, by upload, sheet, header and column


def column_cells(key, data, i: int, *, memo: bool = True):
    """(row number, cell) for the column, and its cells: an upload never
    changes, so they are worked out once per upload, sheet and header."""
    def make():
        from tables.values.cells import BLANK_CELL

        numbered = tuple((r.number, r.cells[i] if i < len(r.cells) else BLANK_CELL) for r in data)
        return numbered, [c for _, c in numbered]

    if not memo:
        return make()
    return _cells.get(key, make, weight=len(data) * 120)


def read_column(key, numbered_cells: list[tuple[int, Cell]], plan: ColumnPlan, *, memo: bool = True) -> Outcome:
    """Read every cell of the column. Memoised by (key, spec, reading), where
    key names the upload, sheet, header and column, so changing one column
    re-reads only that column (design §2.4). Uploads never change, so the
    key stands for the cells."""
    def make():
        return Outcome(tuple((n, c, read(c, plan.spec, plan.reading)) for n, c in numbered_cells))

    if not memo or plan.spec.type == "link":  # a linked table changes: read it afresh
        if plan.spec.type == "link" and plan.reading.links is None:
            return Outcome(tuple((n, c, DoesntFit("isn't linked to a table yet")) for n, c in numbered_cells))
        if plan.spec.type == "link":
            plan.reading.links.prime([shown_text(c) for _, c in numbered_cells if not c.is_blank])
        return make()
    return _reads.get((key, plan.spec, plan.reading), make, weight=weight_of(numbered_cells))


def _plural(n: int, one: str, many: str) -> str:
    return one if n == 1 else many


def notes(plan: ColumnPlan, outcome: Outcome) -> list[dict]:
    """What reading chose or did for this column, each with its override."""
    out: list[dict] = []
    spec, s = plan.spec, plan.settings
    if plan.name_note:
        out.append({"key": "name", "text": plan.name_note, "action": None})
    if spec.type == "text":
        trimmed = outcome.noted("trimmed")
        if plan.reading.keep_spaces:
            out.append({"key": "spaces", "text": "Spaces around values kept", "action": "Trim them"})
        elif trimmed:
            text = _plural(trimmed, "1 value had spaces around it; trimmed",
                           f"{trimmed} values had spaces around them; trimmed")
            out.append({"key": "spaces", "text": text, "action": "Keep them"})
    if spec.type in ("number", "percent", "currency"):
        if spec.decimal_places is None:
            text = "General format"
        else:
            text = f"{spec.decimal_places} {_plural(spec.decimal_places, 'decimal place', 'decimal places')}"
        if s.decimals_from == CELLS:
            text += ", as most cells show"
        out.append({"key": "decimals", "text": text, "action": "Change"})
    if spec.type == "currency":
        text = spec.currency or "No currency"
        if s.currency_from == CELLS:
            text += ", as most cells show"
        elif s.currency_from == COUNTRY:
            text += ", your country's currency"
        out.append({"key": "currency", "text": text, "action": "Change"})
    if spec.type == "percent" and _has_plain_numbers(outcome):
        if plan.reading.percent_reading == "fractions":
            out.append({"key": "percent_reading", "text": "Plain numbers read as fractions (0.125 = 12.5%)",
                        "action": "Read as percentages"})
        else:
            out.append({"key": "percent_reading", "text": "Plain numbers read as percentages (12.5 = 12.5%)",
                        "action": "Read as fractions"})
    if spec.type in ("date", "date_time") and _has_text_dates(outcome):
        out.append({"key": "date_order", "text": f"Text dates read as {plan.reading.date_order}", "action": "Change"})
    if spec.type in CHOICE_TYPES:
        if plan.reading.keep_spellings_apart:
            out.append({"key": "spellings", "text": "Spellings kept apart", "action": "Merge them"})
        elif plan.merges:
            text = "; ".join(f"{_and([*others, option])} merged as {option}" for option, others in plan.merges)
            out.append({"key": "spellings", "text": text, "action": "Keep them apart"})
    if spec.type == "url":
        if plan.reading.keep_links:
            out.append({"key": "links", "text": "Links kept as written", "action": "Add https://"})
        elif n := outcome.noted("https added"):
            out.append({"key": "links", "text": f"https:// added to {n:,} {_plural(n, 'link', 'links')}",
                        "action": "Keep as written"})
    if spec.type == "phone":
        if plan.reading.keep_phones:
            out.append({"key": "phones", "text": "Phone numbers kept as written", "action": "Tidy them"})
        elif n := outcome.noted("phone tidied"):
            out.append({"key": "phones", "text": f"{n:,} {_plural(n, 'phone number', 'phone numbers')} tidied",
                        "action": "Keep as written"})
        if not plan.reading.keep_phones and _has_phones_without_code(outcome):
            country = plan.reading.phone_country
            text = (f"Phones without a code read as {_phones.country_label(country)}" if country
                    else "Phones without a code kept as written; choose a country to tidy them")
            out.append({"key": "phone_country", "text": text, "action": "Change"})
    if spec.type == "date_time":
        text = f"Shown to the {spec.time_shown_to}"
        if s.time_from == CELLS:
            text += ", as most cells show"
        out.append({"key": "time_shown_to", "text": text, "action": "Change"})
        out.append({"key": "time_zone", "text": f"Times read as {zone_name(plan.reading.time_zone)}",
                    "action": "Change"})
    return out


def _and(items: list[str]) -> str:
    """"a", "a and b", "a, b and c"."""
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]


def _texts(outcome: Outcome):
    return (c.value.strip() for _, c, _ in outcome.results if c.kind == "text")


def _has_plain_numbers(outcome: Outcome) -> bool:
    from tables.values.excel_format import ExcelFormat

    for _, c, _ in outcome.results:
        if c.kind == "number" and not ExcelFormat.of(c.format).is_percent:
            return True
        if c.kind == "text" and c.value.strip() and not c.value.strip().endswith("%"):
            return True
    return False


def _has_text_dates(outcome: Outcome) -> bool:
    return any(_text_dates.looks_like_text_date(t) for t in _texts(outcome))


def _has_phones_without_code(outcome: Outcome) -> bool:
    for _, c, _ in outcome.results:
        if not c.is_blank and not (c.kind == "text" and c.value.strip().startswith("+")):
            return True
    return False


def samples(plan: ColumnPlan, outcome: Outcome, viewer: Viewer, limit: int = 3) -> tuple[list[str], list[str]]:
    """The first non-blank values as they will be shown (a value that doesn't
    fit, as written in the file), and as they will be stored."""
    shown, stored = [], []
    for _, cell, result in outcome.results:
        if cell.is_blank:
            continue
        if isinstance(result, Fits) and plan.spec.type == "link":
            shown.append(plan.reading.links.label(result.value))
            stored.append(str(result.value))
        elif isinstance(result, Fits):
            shown.append(show_value(result.value, plan.spec, viewer))
            stored.append(_stored_text(result.value))
        else:
            shown.append(shown_text(cell))
            stored.append(None)
        if len(shown) == limit:
            break
    return shown, stored


def _stored_text(value) -> str | None:
    if value is None:
        return None
    if isinstance(value, list):
        return ", ".join(value)
    if hasattr(value, "isoformat"):
        from zoneinfo import ZoneInfo

        if getattr(value, "tzinfo", None) is not None:
            value = value.astimezone(ZoneInfo("UTC"))
        return value.isoformat()
    return str(value)


def type_label(type_: str) -> str:
    return ColumnType(type_).label
