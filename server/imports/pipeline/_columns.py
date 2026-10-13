"""Each file column of a new table: its type, settings, reading, and what
reading every cell gives (Review the columns of a new table)."""

from __future__ import annotations

from dataclasses import dataclass, replace
from functools import lru_cache

from accounts.viewer import Viewer, zone_name
from imports.pipeline.choices import ColumnChoice
from tables.models import ColumnType
from tables.values import ColumnSpec, DoesntFit, Fits, Reading, read, settings_for, show_value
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


@dataclass(frozen=True)
class Outcome:
    """Every cell of one column read: fits (with notes) or doesn't, by row."""

    results: tuple  # (row number, Cell, Fits | DoesntFit)

    @property
    def bad(self) -> list[tuple[int, Cell, DoesntFit]]:
        return [(n, c, r) for n, c, r in self.results if isinstance(r, DoesntFit)]

    def noted(self, note: str) -> int:
        return sum(1 for _, _, r in self.results if isinstance(r, Fits) and note in r.notes)


def plan_column(position: int, header: str, cells: list[Cell], choice: ColumnChoice, viewer: Viewer) -> ColumnPlan:
    type_ = choice.type or "text"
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
    return ColumnPlan(position, header, choice.name or header, bool(choice.skip), spec, reading, settings)


@lru_cache(maxsize=256)
def _read_all(key, cells: tuple, spec: ColumnSpec, reading: Reading) -> Outcome:
    return Outcome(tuple((n, c, read(c, spec, reading)) for n, c in cells))


def read_column(key, numbered_cells: list[tuple[int, Cell]], plan: ColumnPlan) -> Outcome:
    """Read every cell of the column. Memoised by (key, spec, reading), where
    key names the upload, sheet, header and column, so changing one column
    re-reads only that column (design §2.4)."""
    return _read_all(key, tuple(numbered_cells), plan.spec, plan.reading)


def _plural(n: int, one: str, many: str) -> str:
    return one if n == 1 else many


def notes(plan: ColumnPlan, outcome: Outcome) -> list[dict]:
    """What reading chose or did for this column, each with its override."""
    out: list[dict] = []
    spec, s = plan.spec, plan.settings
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
