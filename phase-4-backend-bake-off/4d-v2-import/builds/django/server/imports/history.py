"""History lines and the one liveness rule (design §2.9, §7.3).

    state(import_)        the line as it really is
    sweep()               the maintenance sweep, every minute
    remove_old_uploads()  hourly: uploads that never became an import
    can_run_again(import_, user)
"""

from __future__ import annotations

import datetime as dt
import json
import logging

from asgiref.sync import async_to_sync
from django.conf import settings
from django.db import connections
from django.utils import timezone

from imports.models import Import, Status
from tables import locks

log = logging.getLogger("featherbase.imports")

SERVER_STOPPED = "The server stopped during the import. Nothing was saved."


def state(imp: Import) -> Import:
    """The line as it really is. An importing line whose run lock nobody
    holds has no process running it: it is interrupted (conditional on its
    attempt, so a line that moved on meanwhile is left alone)."""
    if imp.status == Status.IMPORTING and not locks.is_running(imp.id):
        moved = Import.objects.filter(pk=imp.pk, attempt=imp.attempt, status=Status.IMPORTING).update(
            status=Status.INTERRUPTED, stopped_because=SERVER_STOPPED
        )
        imp.refresh_from_db()
        if moved:
            finish_job(imp)
    return imp


def finish_job(imp: Import) -> None:
    """Finish an interrupted line's Procrastinate job as failed, if it is
    still "doing", so its lock is released at once and Run again, or the
    next import into the table, starts without waiting for the dead worker's
    heartbeat to go stale (Elysia F32). Called only once nothing runs the
    line: its run lock is free, or the stall rule has ended its sessions."""
    from procrastinate import exceptions, jobs
    from procrastinate.contrib.django import app

    if not imp.job_id:
        return
    with connections["progress"].cursor() as c:
        c.execute("SELECT status FROM procrastinate_jobs WHERE id = %s", [imp.job_id])
        row = c.fetchone()
    if not row or row[0] != "doing":
        return
    try:
        async_to_sync(app.job_manager.finish_job_by_id_async)(imp.job_id, jobs.Status.FAILED, delete_job=False)
    except exceptions.ConnectorException:
        return  # it finished meanwhile
    log.warning("import %s: interrupted with nothing running it; job %s finished as failed", imp.id, imp.job_id)


def can_run_again(imp: Import, user) -> bool:
    """Run again is offered on an interrupted line to whoever ran it, the
    table's owner, or an admin (design §13)."""
    from tables import rights

    if imp.status != Status.INTERRUPTED:
        return False
    if user.is_superuser or imp.created_by_id == user.id:
        return True
    return imp.table is not None and rights.can(user, "own", imp.table)


def progress_text(imp: Import) -> str | None:
    if imp.status == Status.IMPORTING:
        return f"{imp.done_rows:,} of {imp.rows_total:,} imported"
    return None


# --- the sweep (design §7.3) -------------------------------------------------

def sweep() -> None:
    """Every minute, on the maintenance queue: no import, and no import
    queued behind one, stays stuck because its worker died or froze."""
    _finish_dead_jobs()
    for imp in Import.objects.filter(status=Status.IMPORTING):
        state(imp)
    _stop_stalled_imports()


def _finish_dead_jobs() -> None:
    """A job whose worker stopped sending heartbeats keeps its Procrastinate
    lock until someone finishes it, so every later import into its table
    would stay queued (Elysia F32). Finish it as failed, and interrupt its
    line. A job whose run lock is still held is frozen, not dead: the stall
    rule decides about it."""
    from procrastinate import exceptions, jobs
    from procrastinate.contrib.django import app

    from imports.import_job import run_import

    stalled = async_to_sync(app.job_manager.get_stalled_jobs)(
        task_name=run_import.name, seconds_since_heartbeat=settings.FEATHERBASE_STALLED_WORKER_SECONDS
    )
    for job in stalled:
        import_id = _job_kwargs(job).get("import_id")
        if import_id is not None and locks.is_running(import_id):
            continue
        try:
            async_to_sync(app.job_manager.finish_job_by_id_async)(job.id, jobs.Status.FAILED, delete_job=False)
        except exceptions.ConnectorException:
            continue  # it finished meanwhile
        interrupted = Import.objects.filter(
            pk=import_id, job_id=job.id, status__in=[Status.QUEUED, Status.IMPORTING]
        ).update(status=Status.INTERRUPTED, stopped_because=SERVER_STOPPED)
        log.warning("import %s: its worker stopped; job %s finished as failed (line interrupted: %s)",
                    import_id, job.id, bool(interrupted))


def _job_kwargs(job) -> dict:
    """A job's arguments. Through Django's connection, Procrastinate hands
    jsonb back as its text (Django keeps JSON as text for its own JSONField)."""
    kwargs = job.task_kwargs
    return json.loads(kwargs) if isinstance(kwargs, str) else dict(kwargs)


def _stop_stalled_imports() -> None:
    """The stall rule: an import whose run lock is held but that has written
    no progress for the stall time is frozen (Adonis H8). Its sessions are
    ended, so its transaction rolls back, and its line is interrupted."""
    cutoff = timezone.now() - dt.timedelta(seconds=settings.FEATHERBASE_STALL_SECONDS)
    for imp in Import.objects.filter(status=Status.IMPORTING, last_progress_at__lt=cutoff):
        if not locks.is_running(imp.id):
            state(imp)
            continue
        locks.end_run(imp.id, imp.worker_pid, imp.claimed_at)
        moved = Import.objects.filter(pk=imp.pk, attempt=imp.attempt, status=Status.IMPORTING).update(
            status=Status.INTERRUPTED, stopped_because=SERVER_STOPPED
        )
        if moved:
            finish_job(imp)
        log.warning("import %s: no progress since %s; its sessions were ended", imp.id, imp.last_progress_at)


UPLOAD_LIFETIME = dt.timedelta(hours=24)


def remove_old_uploads() -> None:
    """Uploads older than a day are removed with their files (design §5). An
    import that came from one keeps its own copy of the file. Files are
    deleted only once the rows are gone (storage isn't transactional)."""
    from django.core.files.storage import default_storage
    from django.db import transaction

    from imports.models import Upload

    with transaction.atomic():
        old = list(Upload.objects.filter(created_at__lt=timezone.now() - UPLOAD_LIFETIME).values_list("pk", flat=True))
        Upload.objects.filter(pk__in=old).delete()

        def delete_files():
            for pk in old:
                folder = f"uploads/{pk}"
                if default_storage.exists(folder):
                    for name in default_storage.listdir(folder)[1]:
                        default_storage.delete(f"{folder}/{name}")

        transaction.on_commit(delete_files)


# --- history lines (spreadsheet-import, "See past imports") -------------------

def when(at: dt.datetime, time_zone: str, now: dt.datetime | None = None) -> str:
    """"1 Oct 10:42" in the viewer's time zone; "1 Oct 2025 10:42" when not this year."""
    from zoneinfo import ZoneInfo

    zone = ZoneInfo(time_zone)
    local, today = at.astimezone(zone), (now or timezone.now()).astimezone(zone)
    year = f" {local.year}" if local.year != today.year else ""
    return f"{local.day} {local:%b}{year} {local:%H:%M}"


def status_text(imp: Import, time_zone: str) -> str:
    if imp.status == Status.UNDONE and imp.undone_at:
        by = imp.undone_by.display_name if imp.undone_by else "someone"
        return f"Undone by {by}, {when(imp.undone_at, time_zone)}"
    return imp.get_status_display()


def left_to_fix(imp: Import) -> str | None:
    """"4 of 18 left to fix" (rows-to-fix, "Each import's share")."""
    if not imp.sent_to_fix:
        return None
    open_rows = imp.rows_to_fix.filter(status="open").count()
    return f"{open_rows:,} of {imp.sent_to_fix:,} left to fix"


def can_download(imp: Import, user) -> bool:
    """The original file: for whoever can edit the table (an admin can); of a
    removed table, for whoever can restore it."""
    from tables import rights

    if imp.table is None:
        return user.is_superuser
    if imp.table.trashed_at is not None:  # kept after removal, for whoever can restore the table
        return rights.can(user, "own", imp.table)
    return rights.can(user, "edit", imp.table)


def changed_since_preview(imp: Import) -> str | None:
    """"2 more rows went to Rows to fix because the table changed after the
    preview": rows sent there that the preview showed fitting."""
    if imp.status != Status.DONE or not imp.sent_to_fix:
        return None
    more = imp.rows_to_fix.exclude(row_number__in=imp.preview_fix_rows or []).count()
    if not more:
        return None
    rows = "1 more row went" if more == 1 else f"{more:,} more rows went"
    return f"{rows} to Rows to fix because the table changed after the preview"
