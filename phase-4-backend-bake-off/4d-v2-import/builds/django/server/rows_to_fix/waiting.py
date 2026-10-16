"""Rows that don't fit join their table's Rows to fix (spreadsheet-import,
"Rows that don't fit wait"; design §9.1).

    keep(import_, table, column_of, planned) -> int   inside the import's transaction

Each waiting row holds every file cell as it was read (original), and,
for each table column, the cell it is to go into (current, "held") until
someone types, so 12.345 shown as 12.35 stays 12.345 and #N/A stays an
error (design review item 21).
"""

from __future__ import annotations

from rows_to_fix import cells
from rows_to_fix.models import Problem, RowToFix
from tables.values.reasons import code_of


def problem_of(row: RowToFix, p: dict) -> Problem:
    """The index entry for one of a waiting row's problems."""
    return Problem(row=row, table_id=row.table_id, column_id=p["column_id"], reason=p["reason"],
                   code=code_of(p["reason"]), value=p["value"], value_key=cells.problem_key(p["value"]))


def keep(imp, table, column_of: dict[int, int], planned) -> int:
    """Save the plan's rows that don't fit as waiting rows; returns how many."""
    from imports.pipeline._check import FIX

    by_number = {r.number: r for r in planned.frame.data}
    waiting, problems = [], []
    for outcome in planned.rows:
        if outcome.action != FIX:
            continue
        sheet_row = by_number[outcome.number]
        file_cells = {str(i + 1): cells.to_json(c) for i, c in enumerate(sheet_row.cells) if not c.is_blank}
        current = {str(cid): {"held": file_cells[str(pos)]} for pos, cid in column_of.items()
                   if str(pos) in file_cells}
        row = RowToFix(
            table=table, source=imp, row_number=outcome.number, original=file_cells, current=current,
            action=RowToFix.Action.UPDATE if outcome.intent == "update" else RowToFix.Action.ADD,
            matched_record_id=outcome.record_id,
            problems=[{"column_id": column_of.get(p.position), "column": p.column, "reason": p.reason,
                       "value": cells.escape(p.value)} for p in outcome.problems],
        )
        waiting.append(row)
    RowToFix.objects.bulk_create(waiting, batch_size=1000)
    for row in waiting:
        problems += [problem_of(row, p) for p in row.problems]
    Problem.objects.bulk_create(problems, batch_size=1000)
    return len(waiting)
