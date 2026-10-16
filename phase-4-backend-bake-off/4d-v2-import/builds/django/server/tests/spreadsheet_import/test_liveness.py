"""A dead or frozen worker never leaves an import, or the imports behind it,
stuck (design §7.3, design review items 3 and 7; VERIFY-1 D2 and D6).

These tests run the job in a real Procrastinate worker process on the test
database, then kill it (SIGKILL) or freeze it (SIGSTOP) partway through.
"""

import json
import signal
import time

import pytest
from django.conf import settings
from django.db import connections

from imports.models import Import
from tables.models import Table
from tests import files
from tests.jobs import run_queued_jobs, worker_process

COMMITTED = pytest.mark.django_db(transaction=True, databases=["default", "progress"])
ROWS = 20_000


def start(client, review_json, choices=None, *, expect=202):
    body = {"choices": choices or {}, "snapshot": review_json["preview"]["snapshot"]}
    r = client.post(f"/api/uploads/{review_json['upload_id']}/import", json.dumps(body),
                    content_type="application/json")
    assert r.status_code == expect, r.content
    return r.json()


def wait_until(check, *, timeout=60.0, what="it"):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if check():
            return
        time.sleep(0.1)
    raise AssertionError(f"timed out waiting for {what}")


def job_status(job_id: int) -> str:
    with connections["progress"].cursor() as c:
        c.execute("SELECT status FROM procrastinate_jobs WHERE id = %s", [job_id])
        return c.fetchone()[0]


def runtime_tables() -> int:
    with connections["progress"].cursor() as c:
        c.execute("SELECT count(*) FROM pg_tables WHERE tablename ~ '^t_[0-9]+$'")
        return c.fetchone()[0]


@pytest.fixture
def spawned():
    """Worker processes a test started; each is resumed and stopped at the
    end, whatever the test did to it."""
    procs = []
    yield procs
    for p in procs:
        if p.poll() is None:
            p.send_signal(signal.SIGCONT)
            p.kill()
            p.wait(timeout=20)


def import_partway(upload, client, name: str, spawned: list):
    """Start a large import into a new table `name` and run it in a worker
    process until it has written its first batch; returns (import id, process)."""
    review = upload("crash.xlsx", files.xlsx({"Suppliers": files.suppliers(ROWS)}))
    r = client.post(f"/api/uploads/{review['upload_id']}/review", json.dumps({"new_table_name": name}),
                    content_type="application/json").json()
    started = start(client, r, {"new_table_name": name})
    worker = worker_process(queues=["imports"])
    spawned.append(worker)
    wait_until(lambda: Import.objects.get(pk=started["id"]).done_rows > 0, what="the first batch")
    return started["id"], worker


@pytest.mark.technical("a worker killed mid-import: the sweep frees its job's lock, and the next import into that name runs")
@COMMITTED
def test_a_dead_workers_job_is_swept(upload, client_for, siraj, settings, spawned):
    from imports import history

    settings.FEATHERBASE_STALLED_WORKER_SECONDS = 1
    client = client_for(siraj)
    first, worker = import_partway(upload, client, "Crash", spawned)
    worker.send_signal(signal.SIGKILL)
    worker.wait(timeout=10)
    dead_job = Import.objects.get(pk=first).job_id
    assert job_status(dead_job) == "doing"  # Procrastinate keeps a dead worker's job, and its lock

    # Another import of the same name queues behind that lock.
    small = upload("crash.xlsx", files.xlsx({"Suppliers": files.suppliers(5)}))
    second = start(client, client.post(f"/api/uploads/{small['upload_id']}/review",
                                       json.dumps({"new_table_name": "Crash"}),
                                       content_type="application/json").json(),
                   {"new_table_name": "Crash"})["id"]
    run_queued_jobs()
    assert Import.objects.get(pk=second).status == "queued"  # stuck behind the dead job

    time.sleep(1.5)  # the dead worker's heartbeat is now older than the stalled-worker time
    history.sweep()
    assert job_status(dead_job) == "failed"
    line = client.get(f"/api/imports/{first}").json()
    assert (line["status"], line["stopped_because"]) == (
        "interrupted", "The server stopped during the import. Nothing was saved.")

    run_queued_jobs()
    line = client.get(f"/api/imports/{second}").json()
    assert (line["status"], line["summary"]) == ("done", "5 added")
    assert Table.objects.filter(name="Crash").count() == 1
    assert runtime_tables() == 1


@pytest.mark.technical("after kill -9, the sweep finishes the dead job as it interrupts the line, so Run again leaves Queued within 15 s (Elysia F32)")
@COMMITTED
def test_run_again_after_a_kill_starts_at_once(upload, client_for, siraj, spawned):
    from imports import history

    client = client_for(siraj)
    first, worker = import_partway(upload, client, "Killed", spawned)
    worker.send_signal(signal.SIGKILL)
    worker.wait(timeout=10)
    dead_job = Import.objects.get(pk=first).job_id
    history.sweep()  # the default heartbeat time hasn't passed: only the line tells it is dead
    assert Import.objects.get(pk=first).status == "interrupted"
    assert job_status(dead_job) == "failed"  # finished with the line, its lock released

    again = client.post(f"/api/imports/{first}/run-again")
    assert again.status_code == 202, again.content
    spawned.append(worker_process(queues=["imports"]))
    wait_until(lambda: Import.objects.get(pk=first).status != "queued", timeout=15, what="Run again to start")
    wait_until(lambda: Import.objects.get(pk=first).status == "done", timeout=60, what="Run again to finish")


@pytest.mark.technical("a frozen worker: the stall rule interrupts its line, Run again works, and the thawed worker writes nothing")
@COMMITTED
def test_a_frozen_worker_is_stopped_by_the_stall_rule(upload, client_for, siraj, settings, spawned):
    from imports import history

    settings.FEATHERBASE_STALLED_WORKER_SECONDS = 1
    settings.FEATHERBASE_STALL_SECONDS = 2
    client = client_for(siraj)
    first, worker = import_partway(upload, client, "Frozen", spawned)
    worker.send_signal(signal.SIGSTOP)
    history.sweep()  # progress is recent: nothing happens yet
    assert Import.objects.get(pk=first).status == "importing"

    time.sleep(2.5)  # no progress for longer than the stall time
    history.sweep()
    line = client.get(f"/api/imports/{first}").json()
    assert (line["status"], line["stopped_because"]) == (
        "interrupted", "The server stopped during the import. Nothing was saved.")
    assert line["can_run_again"] is True

    history.sweep()  # its run lock is now free: its job is finished as failed
    assert job_status(Import.objects.get(pk=first).job_id) == "failed"

    r = client.post(f"/api/imports/{first}/run-again")
    assert r.status_code == 202, r.content
    assert client.get(f"/api/imports/{first}").json()["status"] == "queued"
    run_queued_jobs()
    line = client.get(f"/api/imports/{first}").json()
    assert (line["status"], line["summary"], line["can_run_again"]) == ("done", f"{ROWS:,} added", False)

    worker.send_signal(signal.SIGCONT)
    time.sleep(3)  # the thawed worker carries on as far as it can
    worker.send_signal(signal.SIGTERM)
    worker.wait(timeout=20)

    imp = Import.objects.get(pk=first)
    assert (imp.status, imp.attempt, imp.added) == ("done", 2, ROWS)
    assert Table.objects.filter(name="Frozen").count() == 1
    with connections["progress"].cursor() as c:
        c.execute(f"SELECT count(*) FROM t_{imp.table_id}")
        assert c.fetchone()[0] == ROWS
    assert runtime_tables() == 1


@pytest.mark.technical("the sweep leaves a running import alone")
@COMMITTED
def test_the_sweep_leaves_a_running_import_alone(upload, client_for, siraj, settings, spawned):
    from imports import history

    settings.FEATHERBASE_STALLED_WORKER_SECONDS = 1
    first, worker = import_partway(upload, client_for(siraj), "Running", spawned)
    history.sweep()
    assert Import.objects.get(pk=first).status == "importing"
    wait_until(lambda: Import.objects.get(pk=first).status == "done", what="the import to finish")
    assert Import.objects.get(pk=first).added == ROWS


@pytest.mark.technical("the worker process runs on the test database, never the development one")
def test_the_worker_process_uses_the_test_database(db):
    from tests.jobs import worker_environment

    env = worker_environment()
    assert env["DB_DATABASE"] == settings.DATABASES["default"]["NAME"]
    assert env["DB_DATABASE"].startswith("fb2_django_t_")


@pytest.mark.technical("an import waiting with no worker running reads Queued, before and after the sweep (H15)")
@COMMITTED
def test_queued_with_no_worker_stays_queued(upload, client_for, siraj, settings):
    from imports import history

    settings.FEATHERBASE_STALLED_WORKER_SECONDS = 0
    client = client_for(siraj)
    review = upload("suppliers.xlsx", files.xlsx({"Suppliers": files.suppliers(5)}))
    started = start(client, review)
    time.sleep(0.5)
    assert client.get(f"/api/imports/{started['id']}").json()["status"] == "queued"
    history.sweep()
    line = client.get(f"/api/imports/{started['id']}").json()
    assert (line["status"], line["stopped_because"]) == ("queued", "")
