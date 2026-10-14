"""check: every data row, with every cell read, becomes an outcome — what
will happen to it, and why not when it doesn't fit."""

from __future__ import annotations

from dataclasses import dataclass, field

from imports.pipeline._columns import ColumnPlan, Outcome
from tables import records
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
