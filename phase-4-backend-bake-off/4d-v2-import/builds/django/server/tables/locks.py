"""Advisory locks and the one lock order (design §8.1).

Every code path takes locks in this order, never the reverse:
  1. advisory locks, in ascending (namespace, id);
  2. the Table row;  3. the Import row;  4. the RowToFix row;  5. the record.

Keys use Postgres's two-integer form so namespaces can't collide.
"""

from __future__ import annotations

from django.db import connections

IMPORT = 1  # (IMPORT, table id): an import into the table runs
RUN = 2  # (RUN, import id): the job running that import (a session lock on `progress`)


def lock_import_exclusive(table_ids_exclusive: list[int], table_ids_shared: list[int], using="default") -> None:
    """For the import job: its destination exclusive, each link target
    shared, in ascending id order; waits (transaction-level)."""
    wanted = {i: "exclusive" for i in table_ids_exclusive}
    for i in table_ids_shared:
        wanted.setdefault(i, "shared")
    with connections[using].cursor() as c:
        for table_id in sorted(wanted):
            fn = "pg_advisory_xact_lock" if wanted[table_id] == "exclusive" else "pg_advisory_xact_lock_shared"
            c.execute(f"SELECT {fn}(%s, %s)", [IMPORT, table_id])


def try_run_lock(import_id: int, using="progress") -> bool:
    """The job's run lock: a session lock held from claim to final write."""
    with connections[using].cursor() as c:
        c.execute("SELECT pg_try_advisory_lock(%s, %s)", [RUN, import_id])
        return bool(c.fetchone()[0])


def release_run_lock(import_id: int, using="progress") -> None:
    conn = connections[using]
    try:
        with conn.cursor() as c:
            c.execute("SELECT pg_advisory_unlock(%s, %s)", [RUN, import_id])
    except Exception:
        conn.close()  # closing the session releases every lock it held
        raise


def run_lock_holder(import_id: int, using="default") -> int | None:
    """The backend pid of the session holding the import's run lock, if any."""
    with connections[using].cursor() as c:
        c.execute(
            "SELECT pid FROM pg_locks WHERE locktype = 'advisory' AND granted "
            "AND classid = %s AND objid = %s AND objsubid = 2 AND database = "
            "(SELECT oid FROM pg_database WHERE datname = current_database())",
            [RUN, import_id],
        )
        row = c.fetchone()
    return row[0] if row else None


def end_run(import_id: int, worker_pid: int | None, claimed_at, using="default") -> None:
    """Stop a stalled import's sessions: the main one (its transaction rolls
    back, so nothing it wrote is kept) and the one holding its run lock. A
    frozen worker's main session is idle in its transaction, where a cancel
    does nothing, so both are terminated."""
    pids = {run_lock_holder(import_id, using)}
    with connections[using].cursor() as c:
        if worker_pid:
            # Only the session the job claimed with, never a later one reusing its pid.
            c.execute("SELECT pid FROM pg_stat_activity WHERE pid = %s AND backend_start <= %s",
                      [worker_pid, claimed_at])
            row = c.fetchone()
            pids.add(row[0] if row else None)
        for pid in pids - {None}:
            c.execute("SELECT pg_terminate_backend(%s)", [pid])


def is_running(import_id: int, using="default") -> bool:
    """Is some session holding the import's run lock? Checked with a
    transaction-level try-lock inside a short transaction, so a request can
    never leave a lock behind on its connection."""
    from django.db import transaction

    with transaction.atomic(using=using), connections[using].cursor() as c:
        c.execute("SELECT pg_try_advisory_xact_lock(%s, %s)", [RUN, import_id])
        return not c.fetchone()[0]


RUNNING_IMPORT_WAIT = "3s"


class ImportRunning(Exception):
    """An import into the table held it for longer than a fix waits."""


def wait_for_imports(table_id: int, using="default") -> None:
    """A fix or save of a row: the table's import lock, shared, waiting up to
    3 seconds for a running import (V10). Transaction-level; raises
    ImportRunning when the wait runs out (its transaction is then unusable)."""
    from django.db import OperationalError
    from psycopg import errors

    with connections[using].cursor() as c:
        c.execute(f"SET LOCAL lock_timeout = '{RUNNING_IMPORT_WAIT}'")
        try:
            c.execute("SELECT pg_advisory_xact_lock_shared(%s, %s)", [IMPORT, table_id])
        except OperationalError as exc:
            if isinstance(exc.__cause__, errors.LockNotAvailable):
                raise ImportRunning() from exc
            raise


def try_import_shared(table_id: int, using="default") -> bool:
    """A column change: the table's import lock, shared, without waiting."""
    with connections[using].cursor() as c:
        c.execute("SELECT pg_try_advisory_xact_lock_shared(%s, %s)", [IMPORT, table_id])
        return bool(c.fetchone()[0])
