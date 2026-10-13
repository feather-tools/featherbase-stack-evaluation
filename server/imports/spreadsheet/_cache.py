from __future__ import annotations

import gzip
import json

from django.core.files.base import ContentFile
from django.core.files.storage import default_storage

from imports.spreadsheet._workbook import Workbook, from_json, open_workbook, to_json


def _cache_path(upload) -> str:
    return f"uploads/{upload.id}/parsed.json.gz"


def store(upload, workbook: Workbook) -> None:
    data = gzip.compress(json.dumps(to_json(workbook), separators=(",", ":")).encode())
    default_storage.save(_cache_path(upload), ContentFile(data))


def open_upload(upload) -> Workbook:
    """The upload's workbook, from its cache, parsing the file if the cache is gone."""
    path = _cache_path(upload)
    if default_storage.exists(path):
        with default_storage.open(path, "rb") as f:
            return from_json(json.loads(gzip.decompress(f.read())))
    with upload.file.open("rb") as f:
        workbook = open_workbook(f, upload.name)
    store(upload, workbook)
    return workbook
