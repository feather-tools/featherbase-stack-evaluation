"""The one row-save path (design §2.6): imports and Rows to fix save rows
here, and nothing else writes records.

    TableRules.for_new(rules).check(rows)   the table's own rules on drafted rows
    TableRules.for_table(table)             the same, also against the table's records
    save_rows(table, drafts, by, source=)   write rows and their history
    on_saved(callback)                      called after commit with the key values a save touched
"""

from __future__ import annotations

from dataclasses import dataclass, field

from tables.keys import normalise_key

from django.db import transaction

from tables import _runtime_sql
from tables.models import RecordChange, Table
from tables.values import reasons


@dataclass(frozen=True)
class Rule:
    """One column's table rules."""

    key: object  # how the caller names the column (a file position, a column id)
    name: str
    required: bool = False
    unique: bool = False  # a key or unique column


@dataclass(frozen=True)
class RuleProblem:
    key: object
    name: str
    reason: str  # "is blank", "is also in row <n>", "already exists"
    value: object = None


class TableRules:
    """The table's own rules, checked on drafted rows: required columns and
    key or unique values (compared by the one key rule), within the rows
    and, for a live table, against its records (slice 4 adds that). The
    same rules check an import's preview, the import and every fix."""

    def __init__(self, rules: list[Rule], table=None):
        self.rules = rules
        self.table = table  # a live table: keys are also checked against its records

    @staticmethod
    def for_new(rules: list[Rule]) -> "TableRules":
        return TableRules(rules)

    @staticmethod
    def for_table(table) -> "TableRules":
        """Rules keyed by column id, checked against the table's records too."""
        return TableRules([Rule(c.id, c.name, required=c.required or c.id == table.key_column_id,
                                unique=c.has_key_column) for c in table.columns.all()], table)

    def _existing(self, rows) -> dict[object, set[str]]:
        """Of the keys the rows hold, those the table's records already have."""
        if self.table is None:
            return {}
        out = {}
        for rule in self.rules:
            if rule.unique:
                keys = {normalise_key(v) for _, values, _ in rows if (v := values.get(rule.key)) not in (None, "", [])}
                out[rule.key] = _runtime_sql.existing_keys(self.table.id, rule.key, sorted(keys)) if keys else set()
        return out

    def check(self, rows: list[tuple[int, dict, set]]) -> list[list[RuleProblem]]:
        """rows: (row number, values by rule key, keys with a value problem
        already). Returns each row's problems, in the rules' order."""
        active = [r for r in self.rules if r.required or r.unique]
        if not active:
            return [[] for _ in rows]
        seen: dict[object, dict[str, int]] = {r.key: {} for r in active if r.unique}
        existing = self._existing(rows)
        out = []
        for number, values, bad in rows:
            problems = []
            for rule in active:
                if rule.key in bad:
                    continue
                value = values.get(rule.key)
                if value is None or value == "" or value == []:
                    if rule.required:
                        problems.append(RuleProblem(rule.key, rule.name, reasons.IS_BLANK))
                    continue
                if rule.unique:
                    k = normalise_key(value)
                    if k in existing.get(rule.key, ()):
                        problems.append(RuleProblem(rule.key, rule.name, reasons.ALREADY_EXISTS, value))
                        continue
                    first = seen[rule.key].setdefault(k, number)
                    if first != number:
                        problems.append(RuleProblem(rule.key, rule.name, reasons.also_in_row(first), value))
            out.append(problems)
        return out


@dataclass(frozen=True)
class Source:
    """Who or what is saving: shown in history."""

    import_id: int | None = None


@dataclass(frozen=True)
class Add:
    values: dict[int, object]  # by column id
    note: str = ""  # shown in the record's history, such as "rounded 3.5 to 4"


@dataclass(frozen=True)
class Saved:
    record_id: int
    action: str  # "added" or "updated"
    changed: bool = True


def save_rows(table: Table, drafts: list[Add], by, *, source: Source = Source()) -> list[Saved]:
    """Save drafts as records, with a history entry each. Call inside a
    transaction that holds the table's save lock."""
    all_columns = list(table.columns.all())
    columns = [c.id for c in all_columns]
    keyed = [c.id for c in all_columns if c.has_key_column]
    ids = _runtime_sql.next_ids(table.id, len(drafts))
    rows = [(rid, *(d.values.get(cid) for cid in columns), *(_key(d.values.get(cid)) for cid in keyed))
            for rid, d in zip(ids, drafts)]
    _runtime_sql.insert_rows(table.id, columns, rows, by.id, keyed)
    RecordChange.objects.bulk_create(
        [
            RecordChange(
                table=table, record_id=rid, version=1, kind=RecordChange.Kind.ADDED, by=by,
                changes={str(cid): [None, v] for cid, v in d.values.items() if v is not None},
                note=d.note, source_import_id=source.import_id,
            )
            for rid, d in zip(ids, drafts)
        ],
        batch_size=500,
    )
    # The key and unique values written, and the display column's (a link
    # from another table may match it), for rechecks after commit.
    touched: dict[int, set[str]] = {}
    shown_as = table.display_column_id
    for cid in [*keyed, *([shown_as] if shown_as and shown_as not in keyed else [])]:
        touched[cid] = {k for d in drafts if (k := _key(d.values.get(cid))) is not None}
    if any(touched.values()):
        transaction.on_commit(lambda: [callback(table.id, touched) for callback in _ON_SAVED])
    return [Saved(rid, "added") for rid in ids]


_ON_SAVED: list = []


def on_saved(callback) -> None:
    """Register callback(table_id, {column id: keys}), called after a saving
    transaction commits, with the key and unique values it wrote (design
    §2.6). Rows to fix registers here at start-up; nothing about waiting
    rows runs inside a saving transaction."""
    if callback not in _ON_SAVED:
        _ON_SAVED.append(callback)


def _key(value) -> str | None:
    return None if value is None or value == "" else normalise_key(value)
