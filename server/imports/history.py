"""History lines and the one liveness rule (design §2.9, §7.3)."""

from __future__ import annotations

from imports.models import Import, Status
from tables import locks

SERVER_STOPPED = "The server stopped during the import. Nothing was saved."


def state(imp: Import) -> Import:
    """The line as it really is. An importing line whose run lock nobody
    holds has no process running it: it is interrupted (conditional on its
    attempt, so a line that moved on meanwhile is left alone)."""
    if imp.status == Status.IMPORTING and not locks.is_running(imp.id):
        Import.objects.filter(pk=imp.pk, attempt=imp.attempt, status=Status.IMPORTING).update(
            status=Status.INTERRUPTED, stopped_because=SERVER_STOPPED
        )
        imp.refresh_from_db()
    return imp


def progress_text(imp: Import) -> str | None:
    if imp.status == Status.IMPORTING:
        return f"{imp.done_rows:,} of {imp.rows_total:,} imported"
    return None
