from __future__ import annotations

import gzip
import json
from collections import OrderedDict

from django.core.files.base import ContentFile
from django.core.files.storage import default_storage

from imports.spreadsheet._workbook import Workbook, from_json, open_workbook, to_json


def _cache_path(upload) -> str:
    return f"uploads/{upload.id}/parsed.json.gz"


def store(upload, workbook: Workbook) -> None:
    data = gzip.compress(json.dumps(to_json(workbook), separators=(",", ":")).encode())
    default_storage.save(_cache_path(upload), ContentFile(data))


_MEMORY: "OrderedDict[str, Workbook]" = OrderedDict()
_MEMORY_SIZE = 4


def open_upload(upload) -> Workbook:
    """The upload's workbook: from memory, else its stored cache, else
    parsing the file. Uploads never change, so a parsed one can be reused."""
    key = str(upload.id)
    if key in _MEMORY:
        _MEMORY.move_to_end(key)
        return _MEMORY[key]
    workbook = _open_upload(upload)
    _MEMORY[key] = workbook
    while len(_MEMORY) > _MEMORY_SIZE:
        _MEMORY.popitem(last=False)
    return workbook


def _open_upload(upload) -> Workbook:
    path = _cache_path(upload)
    if default_storage.exists(path):
        with default_storage.open(path, "rb") as f:
            return from_json(json.loads(gzip.decompress(f.read())))
    with upload.file.open("rb") as f:
        workbook = open_workbook(f, upload.name)
    store(upload, workbook)
    return workbook
