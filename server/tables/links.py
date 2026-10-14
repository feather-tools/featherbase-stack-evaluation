"""Links between tables (reading-cell-values, "Links"; design §2.1, R19).

    LinkLookup(table)          finds the record a value names, for values.read
      .prime(values)           loads the keys named, in one query
      .find(value)             record id, or the reason it doesn't fit
      .label(record_id)        the record as its display column shows it
    labels(table, ids)         {id: label}, one query, for showing a page

A value matches the linked table's key column by the one key rule
(tables.keys, on the stored k_<id>), then its display column ignoring
letter case and the spaces around it (Q9). It never matches a record's
internal number.
"""

from __future__ import annotations

from psycopg import sql

from django.db import connection

from tables.keys import display_key, normalise_key
from tables.values import reasons

MANY = object()  # two records match


def _display_column(table):
    """The column a record shows as: the display column, else the key,
    else the first column."""
    columns = list(table.columns.all())
    for wanted in (table.display_column_id, table.key_column_id):
        for c in columns:
            if c.id == wanted:
                return c
    return columns[0] if columns else None


def labels(table, ids) -> dict[int, str]:
    from accounts.viewer import Viewer
    from tables.values import ColumnSpec, show_value

    ids = sorted({i for i in ids if i is not None})
    shown_as = _display_column(table)
    if not ids or shown_as is None:
        return {}
    with connection.cursor() as cur:
        cur.execute(
            sql.SQL("SELECT id, {} FROM {} WHERE id = ANY(%s)").format(
                sql.Identifier(f"c_{int(shown_as.id)}"), sql.Identifier(f"t_{int(table.id)}")),
            [ids],
        )
        spec = ColumnSpec.of_column(shown_as)
        return {rid: show_value(v, spec, Viewer()) for rid, v in cur.fetchall()}


class LinkLookup:
    def __init__(self, table):
        self.table = table
        self.key = next((c for c in table.columns.all() if c.id == table.key_column_id), None)
        self.shown_as = _display_column(table)
        self._by_key: dict[str, int] = {}
        self._primed: set[str] = set()
        self._by_display: dict[str, object] | None = None
        self._labels: dict[int, str] = {}

    def prime(self, values) -> None:
        """Load the records whose key a value names (only those), in one query."""
        if self.key is None:
            return
        wanted = {normalise_key(v) for v in values if str(v).strip()} - self._primed
        if not wanted:
            return
        self._primed |= wanted
        with connection.cursor() as cur:
            cur.execute(
                sql.SQL("SELECT {}, id FROM {} WHERE {} = ANY(%s)").format(
                    sql.Identifier(f"k_{int(self.key.id)}"), sql.Identifier(f"t_{int(self.table.id)}"),
                    sql.Identifier(f"k_{int(self.key.id)}")),
                [sorted(wanted)],
            )
            self._by_key.update(dict(cur.fetchall()))

    def _display_index(self) -> dict[str, object]:
        if self._by_display is None:
            self._by_display = {}
            for rid, label in labels(self.table, self._all_ids()).items():
                k = display_key(label)
                self._by_display[k] = MANY if k in self._by_display else rid
                self._labels[rid] = label
        return self._by_display

    def _all_ids(self) -> list[int]:
        with connection.cursor() as cur:
            cur.execute(sql.SQL("SELECT id FROM {}").format(sql.Identifier(f"t_{int(self.table.id)}")))
            return [i for (i,) in cur.fetchall()]

    def find(self, value: str) -> int | str:
        """The record id, or the reason the value doesn't fit."""
        if self.key is not None:
            self.prime([value])
            rid = self._by_key.get(normalise_key(value))
            if rid is not None:
                return rid
        match = self._display_index().get(display_key(value)) if self.shown_as is not None else None
        if match is MANY:
            return reasons.matches_more_than_one_row_in(self.table.name)
        if match is None:
            return reasons.matches_no_row_in(self.table.name)
        return match

    def label(self, record_id: int) -> str:
        if record_id not in self._labels:
            self._labels.update(labels(self.table, [record_id]))
        return self._labels.get(record_id, "")
