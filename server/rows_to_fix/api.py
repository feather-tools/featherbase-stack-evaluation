"""Rows to fix: the list, fixes, discard and export."""

from __future__ import annotations

from typing import Annotated, Any

from annotated_types import Ge, Lt
from django.http import HttpResponse
from ninja import Router, Schema

from accounts.viewer import viewer
from featherbase.errors import ERRORS
from rows_to_fix import export as exporting
from rows_to_fix import service

router = Router(tags=["rows to fix"])
Id = Annotated[int, Ge(1), Lt(2**63)]


class CellOut(Schema):
    column_id: int
    column: str
    shown: str  # the current value, as written
    original: str  # the file's value
    held: str | None  # a held number's own value, when its format shows another (3.5 shown as 4)
    problem: str | None


class ProblemOut(Schema):
    column_id: int | None
    column: str
    reason: str
    value: str


class Person(Schema):
    id: int
    name: str


class CommentOut(Schema):
    by: str
    when: str  # "14 Oct 16:05"
    text: str


class WaitingRow(Schema):
    id: int
    row_number: int
    import_id: int
    file_name: str
    action: str
    action_label: str  # "to be added"
    status: str
    version: int
    fits_now: bool
    can_save: bool  # Save is offered: the row fits, and I hold the right for its action
    record_id: int | None
    discard_reason: str
    reason: str  # "Rating: “n/a” isn't a whole number; Supplier name: is blank"
    problems: list[ProblemOut]
    cells: list[CellOut]
    assignee: Person | None
    comments: list[CommentOut]


class ColumnRef(Schema):
    id: int
    name: str


class ImportRef(Schema):
    id: int
    file_name: str


class Fix(Schema):
    id: str
    kind: str  # round | fill | add_option | long_text
    label: str  # "Round all 3"
    column_id: int
    rows: int
    value: str | None


class RowsToFixPage(Schema):
    columns: list[ColumnRef]
    rows: list[WaitingRow]
    total: int  # rows matching the filters
    page: int
    page_size: int
    open_count: int
    imports: list[ImportRef]
    problems: list[str]
    fixes: list[Fix]
    people: list[Person]  # who open rows are assigned to: the person filter's choices
    can_fix: bool
    can_change_columns: bool


class EditIn(Schema):
    cells: dict[int, str]  # by column id: the text typed
    version: int


class VersionIn(Schema):
    version: int


class DiscardIn(Schema):
    reason: str
    version: int


class GroupFixIn(Schema):
    fix: str
    value: str | None = None
    rows: list[int] | None = None  # only these rows; all with the problem otherwise


class GroupFixOut(Schema):
    saved: int
    still_open: int


@router.get("/tables/{table_id}/rows-to-fix", response={200: RowsToFixPage, **ERRORS})
def list_rows(request, table_id: Id, source: int | None = None, problem: str | None = None, status: str = "open",
              assignee: str | None = None, page: int = 1):
    """assignee: a person's id, or "me" for the rows assigned to me."""
    return service.listing(table_id, request.user, viewer(request), source=source, problem=problem, status=status,
                           assignee=assignee, page=page)


@router.get("/tables/{table_id}/rows-to-fix/assignees", response={200: list[Person], **ERRORS})
def list_assignees(request, table_id: Id, rows: str | None = None):
    """rows: comma-separated row ids; all open rows when left out."""
    ids = [int(i) for i in rows.split(",") if i.strip().isdigit()] if rows else None
    return service.people_who_can_fix(table_id, request.user, ids)


class AssignIn(Schema):
    assignee: int | None  # None: no one
    rows: list[int] | None = None
    source: int | None = None  # every open row from this import


class Assigned(Schema):
    assigned: int


@router.post("/tables/{table_id}/rows-to-fix/assign", response={200: Assigned, **ERRORS})
def assign_rows(request, table_id: Id, payload: AssignIn):
    return Assigned(assigned=service.assign(table_id, request.user, assignee=payload.assignee, row_ids=payload.rows,
                                            source=payload.source))


class CommentIn(Schema):
    text: str


@router.post("/rows-to-fix/{row_id}/comments", response={200: WaitingRow, **ERRORS})
def comment_on_row(request, row_id: Id, payload: CommentIn):
    return service.comment(row_id, payload.text, request.user, viewer(request))


@router.post("/rows-to-fix/{row_id}/edit", response={200: WaitingRow, **ERRORS})
def edit_row(request, row_id: Id, payload: EditIn):
    return service.edit(row_id, payload.cells, payload.version, request.user, viewer(request))


@router.post("/rows-to-fix/{row_id}/save", response={200: WaitingRow, **ERRORS})
def save_row(request, row_id: Id, payload: VersionIn):
    return service.save(row_id, payload.version, request.user, viewer(request))


@router.post("/rows-to-fix/{row_id}/discard", response={200: WaitingRow, **ERRORS})
def discard_row(request, row_id: Id, payload: DiscardIn):
    return service.discard(row_id, payload.reason, payload.version, request.user, viewer(request))


@router.post("/tables/{table_id}/rows-to-fix/group-fix", response={200: GroupFixOut, **ERRORS})
def group_fix(request, table_id: Id, payload: GroupFixIn):
    return service.group_fix(table_id, payload.fix, request.user, viewer(request), value=payload.value,
                             row_ids=payload.rows)


@router.get("/tables/{table_id}/rows-to-fix/export", response={200: Any, **ERRORS})
def export_rows(request, table_id: Id, source: int | None = None, problem: str | None = None, status: str = "open"):
    data = exporting.export(table_id, request.user, viewer(request), source=source, problem=problem, status=status)
    response = HttpResponse(data, content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    response["Content-Disposition"] = 'attachment; filename="rows to fix.xlsx"'
    return response
