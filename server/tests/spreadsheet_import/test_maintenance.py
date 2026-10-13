"""Maintenance jobs (design §5, §7.2)."""

import datetime as dt

import pytest
from django.core.files.storage import default_storage
from django.db import OperationalError
from django.utils import timezone

from imports.models import Import, Upload
from tests import files
from tests.spreadsheet_import.test_import_the_rows import COMMITTED, start


@pytest.mark.technical("uploads that never became an import are removed after 24 hours, with their files")
@COMMITTED
def test_old_uploads_are_removed(upload, client_for, siraj):
    from imports import history

    old = upload("old.xlsx", files.xlsx({"S": files.suppliers(3)}))
    fresh = upload("fresh.xlsx", files.xlsx({"S": files.suppliers(3)}))
    imported = upload("imported.xlsx", files.xlsx({"S": files.suppliers(3)}))
    started = start(client_for(siraj), imported)
    day_ago = timezone.now() - dt.timedelta(hours=25)
    Upload.objects.filter(pk__in=[old["upload_id"], imported["upload_id"]]).update(created_at=day_ago)
    old_files = default_storage.listdir(f"uploads/{old['upload_id']}")[1]
    assert old_files  # the file and its parsed cache

    history.remove_old_uploads()

    remaining = {str(pk) for pk in Upload.objects.values_list("pk", flat=True)}
    assert remaining == {fresh["upload_id"]}
    assert not default_storage.exists(f"uploads/{old['upload_id']}/old.xlsx")
    assert not default_storage.exists(f"uploads/{old['upload_id']}/parsed.json.gz")
    imp = Import.objects.get(pk=started["id"])  # an import keeps its own copy
    assert default_storage.exists(imp.original_file.name)


@pytest.mark.technical("creating the table is retried once when it waits too long for a lock")
@COMMITTED
def test_ddl_is_retried_once_on_a_lock_timeout(upload, client_for, siraj, monkeypatch):
    from psycopg import errors

    from imports import import_job
    from tables import schema

    review = upload("suppliers.xlsx", files.xlsx({"Suppliers": files.suppliers(5)}))
    started = start(client_for(siraj), review)
    original = schema.create_table
    tries = []

    def times_out_once(*args, **kwargs):
        tries.append(1)
        if len(tries) == 1:
            raise OperationalError("lock timeout") from errors.LockNotAvailable("canceling statement due to lock timeout")
        return original(*args, **kwargs)

    monkeypatch.setattr(schema, "create_table", times_out_once)
    import_job.run(started["id"])
    imp = Import.objects.get(pk=started["id"])
    assert (len(tries), imp.status, imp.added) == (2, "done", 5)
