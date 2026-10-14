"""check: every data row, with every cell read, becomes an outcome — what
will happen to it, and why not when it doesn't fit."""

from __future__ import annotations

from dataclasses import dataclass, field

from imports.pipeline._columns import ColumnPlan, Outcome
from tables import records
from tables.keys import normalise_key
from tables.values import DoesntFit
from tables.values.shown import written  # worked out only for the cells with a problem

ADD, UPDATE, UNCHANGED, FIX = "add", "update", "unchanged", "fix"


@dataclass(frozen=True)
class Problem:
    column: str  # the column's name in the table
    reason: str
    value: str  # as written in the file; "" when blank
    position: int = 0  # the file column
    rule: bool = False  # a table-rule problem (required, key, unique), listed after value problems

    @property
    def text(self) -> str:
        if self.value == "":
            return f"{self.column}: {self.reason}"
        return f"{self.column}: “{self.value}” {self.reason}"


@dataclass
class RowOutcome:
    number: int  # the spreadsheet row number
    action: str  # add | update | unchanged | fix
    values: dict[int, object] = field(default_factory=dict)  # by file column position
    intent: str = ADD  # what the row is to do: add, or update (also when it goes to fix)
    record_id: int | None = None  # the record it updates
    problems: list[Problem] = field(default_factory=list)
    rule_problems: list = field(default_factory=list)  # (file position, reason) of the table-rule problems


def check(row_numbers: list[int], plans: list[ColumnPlan], outcomes: dict[int, Outcome]) -> list[RowOutcome]:
    """Each value read, then the table's own rules; a row's value problems
    come before its table-rule problems, each in column order (V5)."""
    rows = [RowOutcome(n, ADD) for n in row_numbers]
    kept = [p for p in plans if not p.skip]
    for plan in kept:
        for row, (_, cell, result) in zip(rows, outcomes[plan.position].results):
            if isinstance(result, DoesntFit):
                row.problems.append(Problem(plan.name, result.reason, written(cell), plan.position))
            else:
                row.values[plan.position] = result.value
    rules = records.TableRules.for_new([
        records.Rule(p.position, p.name, required=p.required or p.key, unique=p.unique or p.key) for p in kept
    ])
    if not any(p.required or p.key or p.unique for p in kept):  # no table rule to apply
        for row in rows:
            if row.problems:
                row.action = FIX
        return rows
    bad = [{p.position for p in kept if p.position not in r.values} for r in rows]
    checked = rules.check([(r.number, r.values, b) for r, b in zip(rows, bad)])
    for i, (row, problems) in enumerate(zip(rows, checked)):
        row.problems += [Problem(p.name, p.reason, written(outcomes[p.key].results[i][1]) if p.value is not None
                                 else "", p.key, rule=True) for p in problems]
        row.rule_problems = [(p.key, p.reason) for p in problems]
        if row.problems:
            row.action = FIX
    return rows


def check_into(target, row_numbers: list[int], plans: list[ColumnPlan], outcomes: dict[int, Outcome]) -> list[RowOutcome]:
    """The rows of an import into an existing table: each value read into
    its column, each row matched on the match column when the mode updates,
    then the table's own rules against the live table. An update writes only
    what it changes: a blank keeps the stored value, and the match column
    is never rewritten (V7), so a row differing only in its key's spelling
    is unchanged."""
    from imports.pipeline._target import ADD as ADD_MODE, UPDATE as UPDATE_MODE
    from tables.values import reasons

    rows = [RowOutcome(n, ADD) for n in row_numbers]
    kept = [p for p in plans if not p.skip and not p.gone]
    column_of = {p.position: (p.maps_to if p.maps_to else ("new", p.position)) for p in kept}
    by_column = {column_of[p.position]: p for p in kept}
    for plan in kept:
        for row, (_, cell, result) in zip(rows, outcomes[plan.position].results):
            if isinstance(result, DoesntFit):
                row.problems.append(Problem(plan.name, result.reason, written(cell), plan.position))
            else:
                row.values[plan.position] = result.value
    table, match = target.table, target.match_column
    by_id = {c.id: c for c in target.columns}
    values_of = [{column_of[pos]: v for pos, v in r.values.items()} for r in rows]
    matched = {}
    if target.updates and match is not None and match.id in by_column:
        matched = records.match(table, match.id, [v.get(match.id) for v in values_of])
    for i, (row, values) in enumerate(zip(rows, values_of)):
        if not target.updates:
            continue
        key = values.get(match.id) if match is not None else None
        rid = matched.get(normalise_key(key)) if key not in (None, "") else None
        if rid is not None:
            row.intent, row.record_id = UPDATE, rid
        elif key in (None, ""):
            row.intent = UPDATE if target.mode == UPDATE_MODE else ADD
        elif target.mode == UPDATE_MODE:
            row.intent = UPDATE
            plan = by_column.get(match.id)
            row.problems.append(Problem(match.name, reasons.matches_no_row_in(table.name),
                                        written(outcomes[plan.position].results[i][1]) if plan else "",
                                        plan.position if plan else 0, rule=True))
    rules = records.TableRules([*records.TableRules.for_table(table).rules,
                                *[records.Rule(("new", p.position), p.name, required=p.required, unique=p.unique)
                                  for p in kept if p.adds]], table)
    bad = [{column_of[pos] for pos in column_of if pos not in r.values} for r in rows]
    checked = rules.check([(r.number, v, b, r.intent, r.record_id) for r, v, b in zip(rows, values_of, bad)])
    for i, (row, problems) in enumerate(zip(rows, checked)):
        for p in problems:
            plan = by_column.get(p.key)
            if row.intent == UPDATE and p.key == (match.id if match else None) and any(
                    q.rule and q.column == p.name for q in row.problems):
                continue  # "matches no row" already says it
            shown = written(outcomes[plan.position].results[i][1]) if plan is not None and p.value is not None else ""
            row.problems.append(Problem(p.name, p.reason, shown, plan.position if plan else 10_000, rule=True))
        row.rule_problems = [(by_column[p.key].position if p.key in by_column else 0, p.reason) for p in problems]
    _unchanged(target, rows, values_of)
    for row in rows:
        if row.problems:
            row.action = FIX
        elif row.intent == UPDATE and row.action != UNCHANGED:
            row.action = UPDATE
    return rows


def _unchanged(target, rows: list[RowOutcome], values_of: list[dict]) -> None:
    """An update whose every written value equals the stored one is unchanged."""
    match = target.match_column
    updates = [(r, v) for r, v in zip(rows, values_of) if r.intent == UPDATE and r.record_id and not r.problems]
    if not updates:
        return
    columns = sorted({c for _, v in updates for c in v if isinstance(c, int) and c != (match.id if match else None)})
    stored = records.stored(target.table, [r.record_id for r, _ in updates], columns)
    for row, values in updates:
        written_values = {c: v for c, v in values.items() if v is not None and c != (match.id if match else None)}
        if any(not isinstance(c, int) for c in written_values):
            continue  # a value for an added column always changes the record
        if all(records.same(stored.get(row.record_id, {}).get(c), v) for c, v in written_values.items()):
            row.action = UNCHANGED
