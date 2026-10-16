"""An existing table to import into: its columns, the modes I may use, and
the column rows match on (spreadsheet-import, "Map the columns of an
existing table", "Add or update rows", "Who can import").

    target_for(table, choices, user) -> Target
"""

from __future__ import annotations

from dataclasses import dataclass

from tables import rights
from tables.models import Column, Table

ADD, UPDATE, UPDATE_AND_ADD = "add", "update", "update_and_add"
MODE_LABELS = {ADD: "Add every row", UPDATE: "Update matching rows",
               UPDATE_AND_ADD: "Update matching rows and add the rest"}


@dataclass(frozen=True)
class Target:
    table: Table
    columns: tuple[Column, ...]
    modes: tuple[str, ...]  # the modes offered: only what I could do by hand
    mode: str  # the chosen mode, or the default
    match_options: tuple[Column, ...]  # the key and unique columns
    match_column: Column | None  # rows match on it, when the mode updates
    can_add_columns: bool

    @property
    def updates(self) -> bool:
        return self.mode in (UPDATE, UPDATE_AND_ADD)

    def column(self, column_id: int) -> Column | None:
        return next((c for c in self.columns if c.id == column_id), None)


def target_for(table: Table, choices, user) -> Target:
    columns = tuple(table.columns.order_by("position"))
    key = next((c for c in columns if c.id == table.key_column_id), None)
    match_options = tuple([key] if key else []) + tuple(c for c in columns if c.unique and c is not key)
    can_add, can_edit = rights.can(user, "add", table), rights.can(user, "edit", table)
    modes = tuple(m for m, ok in ((ADD, can_add), (UPDATE, can_edit and bool(match_options)),
                                  (UPDATE_AND_ADD, can_add and can_edit and bool(match_options))) if ok)
    default = UPDATE if key is not None and UPDATE in modes else (ADD if ADD in modes else (modes[0] if modes else ADD))
    mode = choices.mode or default
    match = None
    if mode in (UPDATE, UPDATE_AND_ADD):
        match = next((c for c in match_options if c.id == choices.match_column), None) or key
    return Target(table, columns, modes, mode, match_options, match, rights.can(user, "change_columns", table))


def rights_problem(target: Target, adds_columns: bool) -> str | None:
    """What the choices would do that I can't do by hand; refused, never
    turned into a mode I could use (design review item 27)."""
    name = target.table.name
    needs = {ADD: ("add",), UPDATE: ("edit",), UPDATE_AND_ADD: ("add", "edit")}[target.mode]
    if target.mode not in target.modes:
        if "add" in needs and not any(m in target.modes for m in (ADD, UPDATE_AND_ADD)):
            return f"You can't add records to {name}."
        if target.mode != ADD and not target.match_options:
            return f"{name} has no key or unique column to match on."
        return f"You can't edit records of {name}."
    if adds_columns and not target.can_add_columns:
        return f"You can't change the columns of {name}."
    if target.updates and target.match_column is None:
        return "Choose the column to match on."
    return None
