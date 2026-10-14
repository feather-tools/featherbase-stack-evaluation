"""The import job (design §6–7).

    queue(import_)      defer the job, inside start's transaction
    run(import_id)      the job body; safe to call twice (the attempt guard)

One import is one transaction: if anything fails, nothing is left — no
records, no table, no column. Progress and status are written through the
`progress` connection, outside that transaction; its session also holds the
import's run lock from the claim until after the final status write.
"""

from __future__ import annotations

import logging
import os

from django.conf import settings
from django.db import OperationalError, connections, transaction
from psycopg import errors as psycopg_errors
from django.utils import timezone
from procrastinate import Blueprint

from accounts.viewer import Viewer
from featherbase.errors import Refused
from imports import spreadsheet
from imports.history import SERVER_STOPPED
from imports.models import AddedRecord, Import, ImportColumn, Status
from imports.pipeline import _plan
from imports.pipeline._check import ADD, UNCHANGED, UPDATE
from imports.pipeline.choices import Choices
from imports.models import Destination
from imports.pipeline import _target
from imports.pipeline import destination as _destination
from tables.models import Table
from imports.pipeline.start import require_rights
from tables import locks, records, schema
from tables.keys import normalise_key

log = logging.getLogger("featherbase.imports")

BATCH = 500


class ProgressLost(Exception):
    """A progress or status write matched no row: the attempt is stale."""


# Tasks live on a blueprint that imports.jobs adds to Procrastinate's Django
# app when it is ready (PROCRASTINATE_ON_APP_READY).
tasks = Blueprint()


@tasks.task(name="imports.run_import", queue="imports", retry=False)
def run_import(import_id: int) -> None:
    run(import_id)


@tasks.periodic(cron="* * * * *")
@tasks.task(name="imports.sweep", queue="maintenance", queueing_lock="imports.sweep", retry=False)
def sweep(timestamp: int) -> None:
    """The liveness sweep (design §7.3), on its own queue and worker so a
    long import never delays it."""
    from imports import history

    history.sweep()


@tasks.periodic(cron="17 * * * *")
@tasks.task(name="imports.remove_old_uploads", queue="maintenance", queueing_lock="imports.remove_old_uploads",
            retry=False)
def remove_old_uploads(timestamp: int) -> None:
    from imports import history

    history.remove_old_uploads()


def queue(import_: Import) -> None:
    """Defer the job in the caller's transaction (Procrastinate's Django
    connector uses Django's connection). Imports into one table, or creating
    one name in one module, run one at a time, in order; the queueing lock
    makes a second press of Run again defer nothing."""
    if import_.table_id:
        lock = f"table-{import_.table_id}"
    else:
        lock = f"newtable-{import_.module_id}-{normalise_key(import_.table_name)}"
    job_id = run_import.configure(lock=lock, queueing_lock=f"import-{import_.id}").defer(import_id=import_.id)
    Import.objects.filter(pk=import_.pk).update(job_id=job_id)


def after_row(n: int, file_name: str = "", attempt: int = 1) -> None:
    """Called after each saved row. Tests replace it to force a failure; in
    development FEATHERBASE_FAIL_IMPORT_AFTER_ROW does the same (DEBUG only),
    on a first attempt, and only for the file FEATHERBASE_FAIL_IMPORT_FILE
    names when it is set, so Run again can succeed."""
    fail_at = os.environ.get("FEATHERBASE_FAIL_IMPORT_AFTER_ROW")
    only = os.environ.get("FEATHERBASE_FAIL_IMPORT_FILE")
    if settings.DEBUG and fail_at and n == int(fail_at) and attempt == 1 and (not only or file_name == only):
        raise RuntimeError(f"forced failure after row {n}")


# --- the progress connection -------------------------------------------------

def _progress_cursor():
    return connections["progress"].cursor()


def _claim(import_id: int) -> int | None:
    """queued → importing, with a new attempt number; None if not queued."""
    with connections["default"].cursor() as c:
        c.execute("SELECT pg_backend_pid()")
        pid = c.fetchone()[0]
    with _progress_cursor() as c:
        c.execute(
            "UPDATE imports_import SET status = %s, attempt = attempt + 1, claimed_at = now(), "
            "last_progress_at = now(), worker_pid = %s, done_rows = 0 "
            "WHERE id = %s AND status = %s RETURNING attempt",
            [Status.IMPORTING, pid, import_id, Status.QUEUED],
        )
        row = c.fetchone()
    return row[0] if row else None


def _progress(import_id: int, attempt: int, done: int) -> None:
    with _progress_cursor() as c:
        c.execute(
            "UPDATE imports_import SET done_rows = %s, last_progress_at = now() "
            "WHERE id = %s AND attempt = %s AND status = %s",
            [done, import_id, attempt, Status.IMPORTING],
        )
        if c.rowcount != 1:
            raise ProgressLost(f"import {import_id} attempt {attempt} is no longer importing")


def _finish(import_id: int, attempt: int, status: str, message: str, taken_by: int | None = None) -> None:
    """The interrupted write, after the main transaction rolled back."""
    with _progress_cursor() as c:
        c.execute(
            "UPDATE imports_import SET status = %s, stopped_because = %s, taken_by_table_id = %s "
            "WHERE id = %s AND attempt = %s AND status = %s",
            [status, message, taken_by, import_id, attempt, Status.IMPORTING],
        )


# --- the job ---------------------------------------------------------------

def _add_column(table, column, user):
    """ALTER TABLE … ADD COLUMN, in a savepoint, retried once on a lock timeout."""
    for tries in (1, 2):
        try:
            with transaction.atomic():
                return schema.add_column(table, column, user)
        except OperationalError as exc:
            if tries == 2 or not isinstance(exc.__cause__, psycopg_errors.LockNotAvailable):
                raise
    raise AssertionError("unreachable")

def _create_table(module, name, columns, user):
    """The DDL, in a savepoint, retried once if it waited too long for a lock
    (design §7.2 step 6)."""
    for tries in (1, 2):
        try:
            with transaction.atomic():
                return schema.create_table(module, name, columns, user)
        except OperationalError as exc:
            if tries == 2 or not isinstance(exc.__cause__, psycopg_errors.LockNotAvailable):
                raise
            log.warning("creating table %r timed out on a lock; trying once more", name)
    raise AssertionError("unreachable")


def run(import_id: int) -> None:
    if not locks.try_run_lock(import_id):
        return  # another worker runs it
    try:
        attempt = _claim(import_id)
        if attempt is None:
            return  # late or duplicate job: the line isn't queued
        try:
            _work(import_id, attempt)
        except schema.TableNameTaken as taken:
            _finish(import_id, attempt, Status.INTERRUPTED, taken.message,
                    taken.existing.id if taken.existing else None)
        except Refused as refused:
            _finish(import_id, attempt, Status.INTERRUPTED, refused.message)
        except ProgressLost:
            log.warning("import %s: attempt %s lost its line; rolled back", import_id, attempt)
        except Exception:
            log.exception("import %s failed", import_id)
            _finish(import_id, attempt, Status.INTERRUPTED, SERVER_STOPPED)
    finally:
        locks.release_run_lock(import_id)


def _work(import_id: int, attempt: int) -> None:
    imp = Import.objects.select_related("module", "created_by", "table").get(pk=import_id)
    choices = Choices(**imp.choices)
    viewer = Viewer(**imp.viewer)
    user = imp.created_by

    with transaction.atomic():
        with connections["default"].cursor() as c:
            c.execute("SET LOCAL idle_in_transaction_session_timeout = '10min'")
            c.execute("SET LOCAL statement_timeout = '5min'")
            c.execute("SET LOCAL lock_timeout = '60s'")
        # 2. Locks, then the re-checks. The destination's import lock is
        # exclusive and each linked table's shared, in id order (design §8.1),
        # so its column changes, undo and fixes wait or are refused.
        links = _plan.link_lookups(choices, user)
        target = None
        if imp.destination == Destination.EXISTING_TABLE:
            table = Table.objects.filter(pk=imp.table_id, trashed_at__isnull=True).first()
            if table is None:
                raise Refused(f"{imp.table_name} has been removed; start a new import.")
            # Link targets: those the file's new link columns name, and those
            # the table's own link columns point at (rows may link to them).
            targets = {lookup.table.id for lookup in links.values()} | set(
                table.columns.filter(link_to__isnull=False).exclude(link_to=table).values_list("link_to_id", flat=True))
            locks.lock_import_exclusive([table.id], sorted(targets))
            target = _target.target_for(table, choices, user)
            problem = _target.rights_problem(target, any(c.add and not c.skip for c in choices.columns))
            if problem:
                raise Refused(problem)
        else:
            require_rights(_destination.Destination("new", imp.table_name, imp.module, None), user)
            locks.lock_import_exclusive([], sorted(lookup.table.id for lookup in links.values()))
        # 3. Parse the stored original only now, holding the table: from the
        # claim, the table's columns and its undo are refused (VERIFY-3 D30).
        with imp.original_file.open("rb") as f:
            workbook = spreadsheet.open_workbook(f, imp.file_name)
        # 4. Plan: reads only, against the table as it is now.
        planned = _plan.plan(workbook, f"import-{imp.id}-{attempt}", choices, viewer, memo=False, links=links,
                             target=target)
        if planned.over_limit:
            raise Refused(planned.over_limit)
        _progress(imp.id, attempt, 0)
        kept = [c for c in planned.columns if not c.skip]
        # 5. DDL, late, so its locks are held only for the batches.
        with connections["default"].cursor() as c:
            c.execute("SET LOCAL lock_timeout = '30s'")
        if target is None:
            table, columns = _create_table(imp.module, imp.table_name, [_new_column(c, planned) for c in kept], user)
            column_of = {plan.position: col.id for plan, col in zip(kept, columns)}
        else:
            column_of = {c.position: c.maps_to for c in kept if c.maps_to}
            for c in kept:
                if c.adds:
                    column_of[c.position] = _add_column(table, _new_column(c, planned), user).id
        for position, column_id in column_of.items():  # what each file column became
            ImportColumn.objects.filter(source=imp, position=position).update(column_id=column_id)
        match_id = target.match_column.id if target and target.match_column else None
        # 6. Batches through the one row-save path.
        counted = {ADD: 0, UPDATE: 0, UNCHANGED: 0}
        added: list[int] = []
        done = 0
        for start_at in range(0, len(planned.rows), BATCH):
            batch = planned.rows[start_at:start_at + BATCH]
            drafts = []
            for r in batch:
                values = {column_of[p]: v for p, v in r.values.items() if p in column_of}
                if r.action == ADD:
                    drafts.append(records.Add(values))
                elif r.action == UPDATE:
                    drafts.append(records.Update(r.record_id, {c: v for c, v in values.items()
                                                               if v is not None and c != match_id}))
                if r.action in counted:
                    counted[r.action] += 1
            saved = records.save_rows(table, drafts, user, source=records.Source(import_id=imp.id)) if drafts else []
            added += [s.record_id for s in saved if s.action == "added"]
            for _ in batch:
                done += 1
                after_row(done, imp.file_name, attempt)
            _progress(imp.id, attempt, done)
        AddedRecord.objects.bulk_create([AddedRecord(source=imp, record_id=r) for r in added], batch_size=1000)
        from rows_to_fix import waiting

        sent_to_fix = waiting.keep(imp, table, column_of, planned)
        _progress(imp.id, attempt, len(planned.rows))
        # 7. The final Import update, the last statement, for this attempt only.
        updated = Import.objects.filter(pk=imp.id, attempt=attempt, status=Status.IMPORTING).update(
            status=Status.DONE, table=table, added=len(added), updated=counted[UPDATE],
            unchanged=counted[UNCHANGED], sent_to_fix=sent_to_fix, done_rows=len(planned.rows),
            last_progress_at=timezone.now(),
        )
        if updated != 1:
            raise ProgressLost(f"import {imp.id} attempt {attempt} is no longer importing")


def _new_column(c, planned) -> schema.NewColumn:
    return schema.NewColumn(name=c.name, type=c.spec.type, decimal_places=c.spec.decimal_places,
                            currency=c.spec.currency, date_pattern=c.spec.date_pattern,
                            time_shown_to=c.spec.time_shown_to, options=c.spec.options, required=c.required,
                            unique=c.unique, key=c.key, display=c.position == planned.display_column,
                            link_to=c.spec.link_to)
