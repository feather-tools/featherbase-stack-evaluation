"""map + check + preview for one workbook and one set of choices: the same
code for the review and for the job (design §2.4)."""

from __future__ import annotations

from dataclasses import dataclass

from accounts.viewer import Viewer
from imports.pipeline import _check, _columns, _frame, _preview
from imports.pipeline.choices import Choices
from imports.spreadsheet import LIMIT_ROWS, Workbook
from tables.values.cells import BLANK_CELL
from tables.values.shown import shown_text


@dataclass
class Plan:
    sheet: str
    frame: _frame.Frame
    columns: list[_columns.ColumnPlan]
    outcomes: dict[int, _columns.Outcome]
    rows: list[_check.RowOutcome]
    preview: _preview.Preview
    rows_below_header: int  # every filled row below the header, kept in memory or not

    @property
    def over_limit(self) -> str | None:
        """Why these rows can't be imported, if they can't: too many below the
        header, or a header so far down that its data wasn't all kept."""
        if self.rows_below_header > LIMIT_ROWS:
            return f"This sheet has {self.rows_below_header:,} rows; the limit is {LIMIT_ROWS:,} per import."
        if len(self.frame.data) < self.rows_below_header:
            above = sum(1 for r in self.frame.rows if self.frame.header_row and r.number < self.frame.header_row)
            return (f"This sheet has {above:,} rows above its header; with them, it is too long to import. "
                    "Delete the rows above the header in Excel and upload it again.")
        return None


def plan(workbook: Workbook, upload_key: str, choices: Choices, viewer: Viewer, *, memo: bool = True) -> Plan:
    """memo: reuse reads across reviews of one upload; the job plans once and
    keeps nothing."""
    sheet = choices.sheet or workbook.default_sheet
    rows = workbook.rows(sheet)  # refuses an unknown sheet
    frame = _frame.frame(rows, choices.header_row, choices.no_header, shown_text)
    plans, outcomes = [], {}
    for i, header in enumerate(frame.headers):
        position = i + 1
        numbered = [(r.number, r.cells[i] if i < len(r.cells) else BLANK_CELL) for r in frame.data]
        key = (upload_key, sheet, frame.header_row, position)
        p = _columns.plan_column(key, position, header, [c for _, c in numbered], choices.column(position), viewer,
                                 memo=memo)
        plans.append(p)
        outcomes[position] = _columns.read_column(key, numbered, p, memo=memo)
    checked = _check.check([r.number for r in frame.data], plans, outcomes)
    return Plan(sheet, frame, plans, outcomes, checked, _preview.preview(checked),
                workbook.rows_below(sheet, frame.header_row))
