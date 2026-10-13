"""check: every data row, with every cell read, becomes an outcome — what
will happen to it, and why not when it doesn't fit."""

from __future__ import annotations

from dataclasses import dataclass, field

from imports.pipeline._columns import ColumnPlan, Outcome
from tables.values import DoesntFit
from tables.values.shown import shown_text

ADD, UPDATE, UNCHANGED, FIX = "add", "update", "unchanged", "fix"


@dataclass(frozen=True)
class Problem:
    column: str  # the column's name in the table
    reason: str
    value: str  # as written in the file; "" when blank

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


def check(row_numbers: list[int], plans: list[ColumnPlan], outcomes: dict[int, Outcome]) -> list[RowOutcome]:
    rows = [RowOutcome(n, ADD) for n in row_numbers]
    for plan in plans:
        if plan.skip:
            continue
        for row, (_, cell, result) in zip(rows, outcomes[plan.position].results):
            if isinstance(result, DoesntFit):
                row.problems.append(Problem(plan.name, result.reason, "" if cell.is_blank else shown_text(cell)))
            else:
                row.values[plan.position] = result.value
    for row in rows:
        if row.problems:
            row.action = FIX
    return rows
