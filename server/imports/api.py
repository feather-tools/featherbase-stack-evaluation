"""Uploads and the import wizard's calls."""

from __future__ import annotations

import uuid
from typing import Annotated

from annotated_types import Ge, Lt
from django.conf import settings
from django.db import transaction
from ninja import File, Form, Router, Schema, Status
from ninja.files import UploadedFile

from accounts.viewer import viewer
from featherbase.errors import ERRORS, Message, NotFound, Refused
from imports import history, pipeline, spreadsheet
from imports.models import Import, Upload
from imports.pipeline.review import DestinationTable
from imports.pipeline.start import run_again, start
from tables import rights
from tables.models import Module

router = Router(tags=["imports"])

TOO_LARGE = f"This file is larger than {settings.UPLOAD_LIMIT_BYTES // (1024 * 1024)} MB."


@router.post("/uploads", response={200: pipeline.Review, 413: Message, **ERRORS})
def upload_file(request, file: UploadedFile | None = File(None), started_from: int | None = Form(None)):
    if getattr(request, "upload_too_large", False):
        raise Refused(TOO_LARGE, status=413)
    if file is None:
        raise Refused("Choose a file to upload.", status=422)
    if file.size > settings.UPLOAD_LIMIT_BYTES:
        raise Refused(TOO_LARGE, status=413)
    if file.size == 0:
        raise Refused(spreadsheet.empty(file.name), status=422)
    module = Module.objects.filter(pk=started_from).first() if started_from else None
    workbook = spreadsheet.open_workbook(file, file.name)  # refuses before anything is stored
    file.seek(0)
    with transaction.atomic():
        upload = Upload(created_by=request.user, name=file.name, size=file.size, started_from=module)
        upload.file.save(file.name, file, save=False)
        upload.save()
    spreadsheet.store(upload, workbook)
    return pipeline.review(upload, pipeline.Choices(), request.user, viewer(request))


def _own_upload(request, upload_id: uuid.UUID) -> Upload:
    upload = Upload.objects.filter(pk=upload_id, created_by=request.user).first()
    if upload is None:
        raise NotFound()
    return upload


@router.post("/uploads/{upload_id}/review", response={200: pipeline.Review, **ERRORS})
def review_upload(request, upload_id: uuid.UUID, choices: pipeline.Choices):
    upload = _own_upload(request, upload_id)
    return pipeline.review(upload, choices, request.user, viewer(request))


Id = Annotated[int, Ge(1), Lt(2**63)]


@router.get("/destinations", response={200: list[DestinationTable], **ERRORS})
def search_destinations(request, q: str = ""):
    """Every table whose name contains q that I can import into."""
    from imports.pipeline import destination
    from imports.pipeline.review import table_ref

    return [table_ref(t) for t in destination.search(request.user, q)]


class StartIn(Schema):
    choices: pipeline.Choices
    snapshot: str
    typed_count: int | None = None


class Started(Schema):
    id: int
    status: str


class TableLink(Schema):
    id: int
    name: str


class RowsToFixLink(Schema):
    table_id: int
    import_id: int
    count: int  # still open


class ImportOut(Schema):
    id: int
    status: str
    status_label: str
    progress: str | None
    summary: str
    stopped_because: str
    file_name: str
    table_name: str
    table: TableLink | None
    can_run_again: bool
    rows_to_fix: RowsToFixLink | None  # the rows this import sent to Rows to fix
    changed_since_preview: str | None  # "2 more rows went to Rows to fix because the table changed after the preview"
    import_into: TableLink | None  # the table that took the name first: "Import into Suppliers"


@router.post("/uploads/{upload_id}/import", response={202: Started, **ERRORS})
def start_import(request, upload_id: uuid.UUID, payload: StartIn):
    upload = _own_upload(request, upload_id)
    imp = start(upload, payload.choices, payload.snapshot, request.user, viewer(request), payload.typed_count)
    return Status(202, Started(id=imp.id, status=imp.status))


def _import_out(imp: Import, user) -> ImportOut:
    imp = history.state(imp)
    return ImportOut(
        id=imp.id,
        status=imp.status,
        status_label=imp.get_status_display(),
        progress=history.progress_text(imp),
        summary=imp.summary,
        stopped_because=imp.stopped_because,
        file_name=imp.file_name,
        table_name=imp.table_name,
        table=TableLink(id=imp.table.id, name=imp.table.name) if imp.table else None,
        can_run_again=history.can_run_again(imp, user),
        rows_to_fix=RowsToFixLink(table_id=imp.table_id, import_id=imp.id, count=open_rows)
        if imp.table_id and imp.sent_to_fix and (open_rows := imp.rows_to_fix.filter(status="open").count())
        else None,
        changed_since_preview=history.changed_since_preview(imp),
        import_into=TableLink(id=t.id, name=t.name)
        if imp.status == "interrupted" and (t := imp.taken_by_table) and t.trashed_at is None
        and rights.can(user, "view", t) else None,
    )


def _visible_import(request, import_id: int) -> Import:
    imp = Import.objects.select_related("table", "module", "created_by").filter(pk=import_id).first()
    if imp is None:
        raise NotFound()
    user = request.user
    if not (imp.created_by_id == user.id or user.is_superuser
            or (imp.table and (rights.can(user, "view", imp.table) or rights.can(user, "own", imp.table)))):
        raise NotFound()
    return imp


@router.get("/imports/{import_id}", response={200: ImportOut, **ERRORS})
def get_import(request, import_id: Id):
    return _import_out(_visible_import(request, import_id), request.user)


@router.post("/imports/{import_id}/run-again", response={202: ImportOut, **ERRORS})
def run_import_again(request, import_id: Id):
    imp = run_again(_visible_import(request, import_id), request.user)
    return Status(202, _import_out(imp, request.user))


# --- history (spreadsheet-import, "See past imports", "Undo an import") ------

class HistoryLine(Schema):
    id: int
    file_name: str
    by: str
    when: str
    counts: str
    status: str  # "Done", or "Undone by Siraj, 1 Oct 10:42"
    state: str  # the status's code
    stopped_because: str  # why an interrupted import stopped
    progress: str | None
    left_to_fix: str | None  # "4 of 18 left to fix"
    table_id: int | None
    table_name: str
    table_removed: bool  # the table is in the trash
    can_download: bool
    can_undo: bool


class HistoryPage(Schema):
    lines: list[HistoryLine]


def _line(imp: Import, user, time_zone: str) -> HistoryLine:
    from imports.undo import can_undo

    imp = history.state(imp)
    return HistoryLine(
        id=imp.id, file_name=imp.file_name, by=imp.created_by.display_name,
        when=history.when(imp.created_at, time_zone), counts=imp.summary, status=history.status_text(imp, time_zone),
        state=imp.status, stopped_because=imp.stopped_because, progress=history.progress_text(imp), left_to_fix=history.left_to_fix(imp),
        table_id=imp.table_id, table_name=imp.table.name if imp.table else imp.table_name,
        table_removed=bool(imp.table is None or imp.table.trashed_at is not None),
        can_download=history.can_download(imp, user), can_undo=can_undo(imp, user),
    )


def _lines(request, imports) -> HistoryPage:
    tz = viewer(request).time_zone
    imports = imports.select_related("table", "created_by", "undone_by").order_by("-created_at", "-id")
    return HistoryPage(lines=[_line(i, request.user, tz) for i in imports])


@router.get("/tables/{table_id}/imports", response={200: HistoryPage, **ERRORS})
def table_imports(request, table_id: Id):
    from tables.models import Table

    table = Table.objects.filter(pk=table_id).first()
    if table is None:
        raise NotFound()
    rights.require(request.user, "view", table)
    return _lines(request, Import.objects.filter(table=table))


@router.get("/imports", response={200: HistoryPage, **ERRORS})
def all_imports(request):
    """The app's Imports page: admins only."""
    if not request.user.is_superuser:
        from featherbase.errors import Denied

        raise Denied("Only an admin can see every import.")
    return _lines(request, Import.objects.all())


@router.get("/imports/{import_id}/file", response={**ERRORS})
def download_file(request, import_id: Id):
    from django.http import FileResponse

    from featherbase.errors import Denied

    imp = _visible_import(request, import_id)
    if not history.can_download(imp, request.user):
        raise Denied("Only people who can edit the table can download its imported files.")
    return FileResponse(imp.original_file.open("rb"), as_attachment=True, filename=imp.file_name)


class UndoWarning(Schema):
    text: str
    others: str | None
    updated: str | None
    refused: str | None


@router.get("/imports/{import_id}/undo", response={200: UndoWarning, **ERRORS})
def undo_warning(request, import_id: Id):
    from imports import undo

    w = undo.warning(_visible_import(request, import_id), request.user)
    return UndoWarning(text=w.text, others=w.others, updated=w.updated, refused=w.refused)


@router.post("/imports/{import_id}/undo", response={200: HistoryLine, **ERRORS})
def undo_import(request, import_id: Id):
    from imports import undo

    imp = _visible_import(request, import_id)
    done = undo.undo(imp.id, request.user)
    return _line(Import.objects.select_related("table", "created_by", "undone_by").get(pk=done.pk), request.user,
                 viewer(request).time_zone)


@router.post("/imports/{import_id}/import-into", response={200: pipeline.Review, **ERRORS})
def import_into(request, import_id: Id):
    """"Import into Suppliers" after someone took the name first: the same
    file, uploaded again for me, with the table that has the name as its
    destination (design review item 27, Adonis H14)."""
    from django.core.files.base import ContentFile

    imp = _visible_import(request, import_id)
    table = imp.taken_by_table
    if imp.status != "interrupted" or table is None or table.trashed_at is not None \
            or not rights.can(request.user, "view", table):
        raise Refused("There's no table to import this file into.")
    with imp.original_file.open("rb") as f:
        data = f.read()
    with transaction.atomic():
        upload = Upload(created_by=request.user, name=imp.file_name, size=len(data), started_from=imp.module)
        upload.file.save(imp.file_name, ContentFile(data), save=False)
        upload.save()
    with upload.file.open("rb") as f:
        workbook = spreadsheet.open_workbook(f, imp.file_name)
    spreadsheet.store(upload, workbook)
    return pipeline.review(upload, pipeline.Choices(destination="existing", table_id=table.id), request.user,
                           viewer(request))
