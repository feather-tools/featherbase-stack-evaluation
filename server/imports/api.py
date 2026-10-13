"""Uploads and the import wizard's calls."""

from __future__ import annotations

import uuid

from django.db import transaction
from ninja import File, Form, Router
from ninja.files import UploadedFile

from accounts.viewer import viewer
from featherbase.errors import ERRORS, Message, NotFound, Refused
from imports import pipeline, spreadsheet
from imports.models import Upload
from tables.models import Module

router = Router(tags=["imports"])

TOO_LARGE = "This file is larger than 50 MB."


@router.post("/uploads", response={200: pipeline.Review, 413: Message, **ERRORS})
def upload_file(request, file: UploadedFile | None = File(None), started_from: int | None = Form(None)):
    if getattr(request, "upload_too_large", False):
        raise Refused(TOO_LARGE, status=413)
    if file is None:
        raise Refused("Choose a file to upload.", status=422)
    if file.size > 50 * 1024 * 1024:
        raise Refused(TOO_LARGE, status=413)
    if file.size == 0:
        raise Refused(f"{file.name} is empty. Upload an .xlsx or .csv file with rows in it.", status=422)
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
