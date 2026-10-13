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
from tables.values._settings import CELLS, COUNTRY, YOU, Settings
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
                viewer: Viewer, *, memo: bool = True) -> ColumnPlan:
    """key names the upload, sheet, header and column; it memoises the
    suggestion, which depends only on the cells and the viewer."""
    suggestion = _suggestion(key, cells, viewer) if memo else suggest(cells, viewer)
    type_ = choice.type or suggestion.type
    type_reason = "Chosen by you" if choice.type and choice.type != suggestion.type else suggestion.reason
    defaults = settings_for(type_, cells, viewer)
    settings = defaults
    if choice.decimal_places is not None:
        places = None if choice.decimal_places == "general" else choice.decimal_places
        settings = replace(settings, decimal_places=places, decimals_from=YOU)
    if choice.currency is not None:
        settings = replace(settings, currency=choice.currency, currency_from=YOU)
    if choice.time_shown_to is not None:
        settings = replace(settings, time_shown_to=choice.time_shown_to, time_from=YOU)
    spec = ColumnSpec(
        type=type_,
        decimal_places=settings.decimal_places,
        currency=settings.currency,
        date_pattern=settings.date_pattern,
        time_shown_to=settings.time_shown_to,
        name=choice.name or header,
    )
    reading = Reading(
        time_zone=choice.time_zone or viewer.time_zone,
        date_order=viewer.date_order,
        phone_country=viewer.country,
        keep_spaces=bool(choice.keep_spaces),
    )
    return ColumnPlan(position, header, choice.name or header, bool(choice.skip), spec, reading, settings,
                      type_reason)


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


def read_column(key, numbered_cells: list[tuple[int, Cell]], plan: ColumnPlan, *, memo: bool = True) -> Outcome:
    """Read every cell of the column. Memoised by (key, spec, reading), where
    key names the upload, sheet, header and column, so changing one column
    re-reads only that column (design §2.4). Uploads never change, so the
    key stands for the cells."""
    def make():
        return Outcome(tuple((n, c, read(c, plan.spec, plan.reading)) for n, c in numbered_cells))

    if not memo:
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
    if spec.type == "date_time":
        text = f"Shown to the {spec.time_shown_to}"
        if s.time_from == CELLS:
            text += ", as most cells show"
        out.append({"key": "time_shown_to", "text": text, "action": "Change"})
        out.append({"key": "time_zone", "text": f"Times read as {zone_name(plan.reading.time_zone)}",
                    "action": "Change"})
    return out


def samples(plan: ColumnPlan, outcome: Outcome, viewer: Viewer, limit: int = 3) -> tuple[list[str], list[str]]:
    """The first non-blank values as they will be shown (a value that doesn't
    fit, as written in the file), and as they will be stored."""
    shown, stored = [], []
    for _, cell, result in outcome.results:
        if cell.is_blank:
            continue
        if isinstance(result, Fits):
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
    if hasattr(value, "isoformat"):
        from zoneinfo import ZoneInfo

        if getattr(value, "tzinfo", None) is not None:
            value = value.astimezone(ZoneInfo("UTC"))
        return value.isoformat()
    return str(value)


def type_label(type_: str) -> str:
    return ColumnType(type_).label
