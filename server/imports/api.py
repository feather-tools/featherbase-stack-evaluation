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
    )


def _visible_import(request, import_id: int) -> Import:
    imp = Import.objects.select_related("table", "module", "created_by").filter(pk=import_id).first()
    if imp is None:
        raise NotFound()
    if imp.created_by_id != request.user.id and not (imp.table and rights.can(request.user, "view", imp.table)):
        raise NotFound()
    return imp


@router.get("/imports/{import_id}", response={200: ImportOut, **ERRORS})
def get_import(request, import_id: Id):
    return _import_out(_visible_import(request, import_id), request.user)


@router.post("/imports/{import_id}/run-again", response={202: ImportOut, **ERRORS})
def run_import_again(request, import_id: Id):
    imp = run_again(_visible_import(request, import_id), request.user)
    return Status(202, _import_out(imp, request.user))
