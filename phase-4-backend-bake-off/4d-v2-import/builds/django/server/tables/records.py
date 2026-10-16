"""The one row-save path (design §2.6): imports and Rows to fix save rows
here, and nothing else writes records.

    TableRules.for_new(rules).check(rows)   the table's own rules on drafted rows
    TableRules.for_table(table)             the same, also against the table's records
    match(table, column_id, values)         {key: record id}: records matched by the one key rule
    save_rows(table, drafts, by, source=)   write added and updated rows, and their history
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
    is_key: bool = False  # the table's key column: required in every mode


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
                                unique=c.has_key_column, is_key=c.id == table.key_column_id)
                           for c in table.columns.all()], table)

    def _existing(self, rows) -> dict[object, dict[str, int]]:
        """Of the keys the rows hold, those the table's records already have,
        with the record that has each."""
        if self.table is None:
            return {}
        out = {}
        for rule in self.rules:
            if rule.unique:
                keys = {normalise_key(v) for row in rows if (v := row[1].get(rule.key)) not in (None, "", [])}
                out[rule.key] = _runtime_sql.key_ids(self.table.id, rule.key, sorted(keys)) if keys else {}
        return out

    def check(self, rows: list[tuple]) -> list[list[RuleProblem]]:
        """rows: (row number, values by rule key, keys with a value problem
        already[, action, matched record id]); the action is "add" (the
        default) or "update". An update's blank keeps the stored value, so
        only the key must be filled; a unique value clashes with records
        other than the one being updated. Returns each row's problems, in
        the rules' order."""
        active = [r for r in self.rules if r.required or r.unique]
        if not active:
            return [[] for _ in rows]
        seen: dict[object, dict[str, int]] = {r.key: {} for r in active if r.unique}
        existing = self._existing(rows)
        out = []
        for row in rows:
            number, values, bad = row[:3]
            action, record_id = (row[3], row[4]) if len(row) > 3 else ("add", None)
            problems = []
            for rule in active:
                if rule.key in bad:
                    continue
                value = values.get(rule.key)
                if value is None or value == "" or value == []:
                    if rule.required and (action != "update" or rule.is_key):
                        problems.append(RuleProblem(rule.key, rule.name, reasons.IS_BLANK))
                    continue
                if rule.unique:
                    k = normalise_key(value)
                    holder = existing.get(rule.key, {}).get(k)
                    if holder is not None and holder != record_id:
                        problems.append(RuleProblem(rule.key, rule.name, reasons.ALREADY_EXISTS, value))
                        continue
                    first = seen[rule.key].setdefault(k, number)
                    if first != number:
                        problems.append(RuleProblem(rule.key, rule.name, reasons.also_in_row(first), value))
            out.append(problems)
        return out


def match(table, column_id: int, values) -> dict[str, int]:
    """Records matched on a key or unique column by the one key rule:
    {normalised key: record id}, for the values that match one."""
    keys = sorted({normalise_key(v) for v in values if v not in (None, "")})
    return _runtime_sql.key_ids(table.id, column_id, keys) if keys else {}


@dataclass(frozen=True)
class Source:
    """Who or what is saving: shown in history."""

    import_id: int | None = None


@dataclass(frozen=True)
class Add:
    values: dict[int, object]  # by column id
    note: str = ""  # shown in the record's history, such as "rounded 3.5 to 4"


@dataclass(frozen=True)
class Update:
    record_id: int
    values: dict[int, object]  # by column id: only the columns to write (a blank keeps the stored value)
    note: str = ""


@dataclass(frozen=True)
class Saved:
    record_id: int
    action: str  # "added" or "updated"
    changed: bool = True


def save_rows(table: Table, drafts: list, by, *, source: Source = Source()) -> list[Saved]:
    """Save drafts (Add or Update) as records, with a history entry each,
    in the order given. Call inside a transaction that holds the table's
    save lock. An update writes only the values that differ from the stored
    ones, and one that changes nothing writes nothing (Saved.changed)."""
    all_columns = list(table.columns.all())
    columns = [c.id for c in all_columns]
    keyed = [c.id for c in all_columns if c.has_key_column]
    adds = [d for d in drafts if isinstance(d, Add)]
    ids = iter(_runtime_sql.next_ids(table.id, len(adds)))
    added = {id(d): next(ids) for d in adds}
    rows = [(added[id(d)], *(d.values.get(cid) for cid in columns), *(_key(d.values.get(cid)) for cid in keyed))
            for d in adds]
    _runtime_sql.insert_rows(table.id, columns, rows, by.id, keyed)
    history = [
        RecordChange(table=table, record_id=added[id(d)], version=1, kind=RecordChange.Kind.ADDED, by=by,
                     changes={str(cid): [None, v] for cid, v in d.values.items() if v is not None},
                     note=d.note, source_import_id=source.import_id)
        for d in adds
    ]
    changed = _save_updates(table, [d for d in drafts if isinstance(d, Update)], keyed, by, source, history)
    RecordChange.objects.bulk_create(history, batch_size=500)
    # The key and unique values written, and the display column's (a link
    # from another table may match it), for rechecks after commit.
    touched: dict[int, set[str]] = {}
    shown_as = table.display_column_id
    written = adds + [d for d in drafts if isinstance(d, Update) and changed.get(d.record_id)]
    for cid in [*keyed, *([shown_as] if shown_as and shown_as not in keyed else [])]:
        touched[cid] = {k for d in written if (k := _key(d.values.get(cid))) is not None}
    if any(touched.values()):
        transaction.on_commit(lambda: [callback(table.id, touched) for callback in _ON_SAVED])
    return [Saved(added[id(d)], "added") if isinstance(d, Add) else Saved(d.record_id, "updated",
                                                                          bool(changed.get(d.record_id)))
            for d in drafts]


def stored(table, ids: list[int], column_ids: list[int]) -> dict[int, dict]:
    """{record id: {column id: value}}: what records hold now."""
    return _runtime_sql.select_values(table.id, ids, column_ids)


def same(old, new) -> bool:
    """Is a stored value the same as the one an update would write?"""
    return _same(old, new)


def _same(old, new) -> bool:
    if old is None or new is None:
        return old is new
    try:
        return old == new
    except TypeError:
        return False


def _save_updates(table, updates: list[Update], keyed: list[int], by, source: Source, history: list) -> dict[int, bool]:
    """Write each update's changed values; {record id: changed?}."""
    if not updates:
        return {}
    wanted = sorted({cid for u in updates for cid in u.values})
    # Locked before reading: a concurrent save waits, and the "before" in
    # history is what was committed (VERIFY-3 D31).
    stored = _runtime_sql.select_values(table.id, [u.record_id for u in updates], wanted, for_update=True)
    rows, out = [], {}
    for u in updates:
        before = stored.get(u.record_id, {})
        diff = {cid: v for cid, v in u.values.items() if not _same(before.get(cid), v)}
        out[u.record_id] = bool(diff)
        if not diff:
            continue
        rows.append((u.record_id, diff, {cid: _key(v) for cid, v in diff.items() if cid in keyed}, before["version"]))
        history.append(RecordChange(
            table=table, record_id=u.record_id, version=before.get("version", 0) + 1, kind=RecordChange.Kind.UPDATED,
            by=by, changes={str(cid): [before.get(cid), v] for cid, v in diff.items()}, note=u.note,
            source_import_id=source.import_id))
    _runtime_sql.update_rows(table.id, rows, by.id)
    return out


def remove_rows(table: Table, ids: list[int], by, *, source: Source = Source()) -> int:
    """Remove records, with a history entry each holding what they held
    (design review item 26). Call inside a transaction that has locked them
    (lock_rows) and counted the rows linking to them (linking): a link the
    database still finds raises IntegrityError (23503). Returns how many."""
    if not ids:
        return 0
    columns = [c.id for c in table.columns.all()]
    before = _runtime_sql.select_values(table.id, ids, columns)
    _runtime_sql.delete_rows(table.id, list(before))
    RecordChange.objects.bulk_create([
        RecordChange(table=table, record_id=rid, version=held["version"] + 1, kind=RecordChange.Kind.REMOVED, by=by,
                     changes={str(cid): [held.get(cid), None] for cid in columns if held.get(cid) is not None},
                     source_import_id=source.import_id)
        for rid, held in before.items()], batch_size=500)
    return len(before)


def lock_rows(table: Table, ids: list[int] | None = None) -> int:
    """Lock records (all of them when ids is None) until the transaction
    ends, so no new link to them can be saved meanwhile; how many there are."""
    return _runtime_sql.lock_rows(table.id, ids)


def linking(table: Table, ids: list[int] | None = None) -> list[tuple[Table, int]]:
    """[(table, n)]: rows of other tables, trashed ones included, that link to
    these records of `table` (to any of its records when ids is None). Rows
    of `table` itself count only when they aren't among the records named."""
    from tables.models import Column

    out = []
    for col in Column.objects.filter(link_to=table).select_related("table").order_by("table__name", "id"):
        same = col.table_id == table.id
        if same and ids is None:
            continue
        n = _runtime_sql.count_linking(col.table_id, col.id, ids, excluding=ids if same else None)
        if n:
            out.append((col.table, n))
    merged: dict[int, list] = {}
    for t, n in out:
        merged.setdefault(t.id, [t, 0])[1] += n
    return [(t, n) for t, n in merged.values()]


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
