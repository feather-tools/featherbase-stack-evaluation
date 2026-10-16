"""Import the rows (task 7.2): the table changing after the preview, names
taken first, waiting, size, closing the browser, interruptions and Run again."""

import json
import time

import pytest
from django.db import connections, transaction

from imports import import_job
from imports.models import Import
from rows_to_fix.models import RowToFix
from tables import rights, schema
from tables.models import Column, Table
from tests import factories, files
from tests.jobs import run_queued_jobs
from tests.spreadsheet_import.test_existing_tables import count, price_list, products, reviewed

pytestmark = pytest.mark.django_db(transaction=True, databases=["default", "progress"])


def press_import(client, r, choices, expect=202):
    body = {"choices": choices, "snapshot": r["preview"]["snapshot"]}
    started = client.post(f"/api/uploads/{r['upload_id']}/import", json.dumps(body), content_type="application/json")
    assert started.status_code == expect, started.content
    return started.json()


def line(client, import_id):
    r = client.get(f"/api/imports/{import_id}")
    assert r.status_code == 200, r.content
    return r.json()


def remove_column(table, name):
    with transaction.atomic():
        schema.remove_column(table, table.columns.get(name=name))


def with_city(rows):
    return price_list(rows, ("Code", "Name", "Price", "City"))


def with_notes(rows):
    return price_list(rows, ("Code", "Name", "Price", "Notes"))


def fail_after(monkeypatch, n):
    def boom(done, *_):
        if done == n:
            raise RuntimeError(f"forced failure after row {n}")

    monkeypatch.setattr(import_job, "after_row", boom)


@pytest.mark.scenario("The table changed after the preview")
def test_the_table_changed_after_the_preview(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    rows = [(f"P-9{i:02}", f"New {i}", i, "" if i in (3, 7) else "Pune") for i in range(1, 11)]
    r = reviewed(client, upload("p.xlsx", with_city(rows))["upload_id"], {"mode": "add"})
    assert r["preview"]["counts"] == "10 will be added"
    Column.objects.filter(table=table, name="City").update(required=True)  # after my preview
    started = press_import(client, r, {"mode": "add"})
    run_queued_jobs()
    done = line(client, started["id"])
    assert (done["status"], done["summary"]) == ("done", "8 added · 2 sent to Rows to fix")
    assert done["changed_since_preview"] == "2 more rows went to Rows to fix because the table changed after the preview"


@pytest.mark.technical("an import whose rows went to Rows to fix as the preview said has no \"more rows\" sentence")
def test_no_more_rows_sentence_when_nothing_changed(upload, client_for, siraj, purchasing):
    products(purchasing, siraj)
    client = client_for(siraj)
    r = reviewed(client, upload("p.xlsx", price_list([("P-901", "A", "abc"), ("P-902", "B", 2)]))["upload_id"],
                 {"mode": "add"})
    started = press_import(client, r, {"mode": "add"})
    run_queued_jobs()
    assert line(client, started["id"])["changed_since_preview"] is None


@pytest.mark.scenario("A mapped column is gone")
def test_a_mapped_column_is_gone(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj, extra=[schema.NewColumn("Notes", "text")])
    client = client_for(siraj)
    r = reviewed(client, upload("p.xlsx", with_notes([("P-901", "A", 1, "fragile")]))["upload_id"], {"mode": "add"})
    remove_column(table, "Notes")
    refused = press_import(client, r, {"mode": "add"}, expect=409)
    assert refused["message"] == "Notes no longer exists in Products; start a new import."
    assert not Import.objects.exists()


@pytest.mark.scenario("Someone took the name first")
def test_someone_took_the_name_first(upload, client_for, siraj, purchasing):
    asha = factories.user("asha", country="IN", time_zone="Asia/Kolkata")
    rights.grant(asha, purchasing, "create_tables")
    data = files.xlsx({"Suppliers": files.suppliers(5)})
    mine = reviewed(client_for(siraj), upload("suppliers.xlsx", data)["upload_id"], {})
    hers = reviewed(client_for(asha), upload("suppliers.xlsx", data, user=asha)["upload_id"], {})
    press_import(client_for(asha), hers, {})
    started = press_import(client_for(siraj), mine, {})
    run_queued_jobs()
    out = line(client_for(siraj), started["id"])
    suppliers = Table.objects.get(name="Suppliers")
    assert (out["status_label"], out["stopped_because"]) == ("Interrupted",
                                                             "Purchasing already has a table called Suppliers.")
    assert out["import_into"] == {"id": suppliers.id, "name": "Suppliers"}  # offered on the import's own page
    [history] = [h for h in client_for(siraj).get("/api/imports").json()["lines"] if h["id"] == started["id"]]
    assert (history["status"], history["stopped_because"]) == ("Interrupted",
                                                               "Purchasing already has a table called Suppliers.")


@pytest.mark.scenario("Waiting for another import")
def test_waiting_for_another_import(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    first = press_import(client, reviewed(client, upload("a.xlsx", price_list([("P-101", "x", 7)]))["upload_id"],
                                          {"mode": "update"}), {"mode": "update"})
    second = press_import(client, reviewed(client, upload("b.xlsx", price_list([("P-102", "y", 8)]))["upload_id"],
                                           {"mode": "update"}), {"mode": "update"})
    seen, progress = [], []
    real = import_job.after_row

    def watch(done, *rest):
        out = line(client, second["id"])
        seen.append(out["status_label"])
        progress.append(out["progress"])
        real(done, *rest)

    import_job.after_row = watch
    try:
        run_queued_jobs()
    finally:
        import_job.after_row = real
    assert seen[0] == "Queued"  # while the first ran
    assert "Importing" in seen  # then its own run
    assert "0 of 1 imported" in progress  # "<n> of <total> imported" while it runs
    a, b = Import.objects.get(pk=first["id"]), Import.objects.get(pk=second["id"])
    assert (a.status, b.status) == ("done", "done") and a.claimed_at < b.claimed_at


@pytest.mark.scenario("Changing the table during an import")
def test_changing_the_table_during_an_import(client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj)
    sam = factories.user("sam")
    rights.grant(sam, table, "Owner")
    with connections["progress"].cursor() as c:  # an import into Products holds it
        c.execute("BEGIN")
        c.execute("SELECT pg_advisory_xact_lock(1, %s)", [table.id])
        r = client_for(sam).post(f"/api/tables/{table.id}/columns", json.dumps({"name": "Notes", "type": "text"}),
                                 content_type="application/json")
        c.execute("ROLLBACK")
    assert r.status_code == 409, r.content
    assert r.json()["message"] == "An import into Products is running; try again in a moment."
    assert not table.columns.filter(name="Notes").exists()
    added = client_for(sam).post(f"/api/tables/{table.id}/columns", json.dumps({"name": "Notes", "type": "text"}),
                                 content_type="application/json")
    assert added.status_code == 200, added.content
    assert table.columns.filter(name="Notes").exists()


@pytest.mark.scenario("A large file")
def test_a_large_file(upload, client_for, siraj, purchasing):
    client = client_for(siraj)
    r = reviewed(client, upload("big.xlsx", files.xlsx({"Suppliers": files.suppliers(50_000)}))["upload_id"], {})
    started = press_import(client, r, {})
    shown = []
    real = import_job.after_row

    def watch(done, *rest):
        if done % 10_000 == 1:  # just after a batch: its progress is committed
            shown.append(line(client, started["id"])["progress"])
        real(done, *rest)

    import_job.after_row = watch
    began = time.monotonic()
    try:
        run_queued_jobs()
    finally:
        import_job.after_row = real
    took = time.monotonic() - began
    imp = Import.objects.get(pk=started["id"])
    assert (imp.status, imp.added, count(imp.table)) == ("done", 50_000, 50_000)
    assert shown[1] == "10,000 of 50,000 imported"  # each batch's progress is committed as it goes
    assert took < 240, took


@pytest.mark.scenario("Closing the browser")
def test_closing_the_browser(upload, client_for, siraj, purchasing):
    """A worker in its own process runs the import; the session that started
    it signs out as soon as it is running, and the import still finishes."""
    from tests.jobs import worker_process

    client = client_for(siraj)
    r = reviewed(client, upload("s.xlsx", files.xlsx({"Suppliers": files.suppliers(20_000)}))["upload_id"], {})
    started = press_import(client, r, {})
    worker = worker_process()
    try:
        deadline = time.monotonic() + 60
        while Import.objects.get(pk=started["id"]).status == "queued" and time.monotonic() < deadline:
            time.sleep(0.1)
        client.logout()  # the browser is closed while it runs
        while Import.objects.get(pk=started["id"]).status == "importing" and time.monotonic() < deadline:
            time.sleep(0.2)
    finally:
        worker.terminate()
        worker.wait(10)
    imp = Import.objects.get(pk=started["id"])
    [history] = client_for(siraj).get(f"/api/tables/{imp.table_id}/imports").json()["lines"]
    assert (history["status"], history["counts"]) == ("Done", "20,000 added")


@pytest.mark.scenario("An interrupted import")
def test_an_interrupted_import(upload, client_for, siraj, purchasing, monkeypatch):
    client = client_for(siraj)
    rows = files.suppliers(10_000)
    rows[20][2] = "n/a"  # a row that would go to Rows to fix
    r = reviewed(client, upload("s.xlsx", files.xlsx({"Suppliers": rows}))["upload_id"], {})
    started = press_import(client, r, {})
    fail_after(monkeypatch, 5_000)
    run_queued_jobs()
    out = line(client, started["id"])
    assert (out["status_label"], out["can_run_again"]) == ("Interrupted", True)
    assert not Table.objects.filter(name="Suppliers").exists()
    assert not Column.objects.exists() and not RowToFix.objects.exists()


@pytest.mark.scenario("Run again")
def test_run_again(upload, client_for, siraj, purchasing, monkeypatch):
    client = client_for(siraj)
    r = reviewed(client, upload("s.xlsx", files.xlsx({"Suppliers": files.suppliers(1_200)}))["upload_id"], {})
    started = press_import(client, r, {})
    fail_after(monkeypatch, 600)
    run_queued_jobs()
    monkeypatch.undo()
    again = client.post(f"/api/imports/{started['id']}/run-again")
    assert again.status_code == 202, again.content
    assert again.json()["status_label"] == "Queued"
    seen = []
    real = import_job.after_row

    def watch(done, *rest):
        if done == 1:
            seen.append(line(client, started["id"])["status_label"])
        real(done, *rest)

    import_job.after_row = watch
    try:
        run_queued_jobs()
    finally:
        import_job.after_row = real
    out = line(client, started["id"])
    assert seen == ["Importing"]
    assert (out["status_label"], out["summary"], out["can_run_again"]) == ("Done", "1,200 added", False)
    assert client.post(f"/api/imports/{started['id']}/run-again").status_code == 403


@pytest.mark.scenario("Run again after a column is gone")
def test_run_again_after_a_column_is_gone(upload, client_for, siraj, purchasing, monkeypatch):
    table, ids = products(purchasing, siraj, extra=[schema.NewColumn("Notes", "text")])
    client = client_for(siraj)
    r = reviewed(client, upload("p.xlsx", with_notes([("P-901", "A", 1, "fragile")]))["upload_id"], {"mode": "add"})
    started = press_import(client, r, {"mode": "add"})
    fail_after(monkeypatch, 1)
    run_queued_jobs()
    assert line(client, started["id"])["status_label"] == "Interrupted"
    remove_column(table, "Notes")
    refused = client.post(f"/api/imports/{started['id']}/run-again")
    assert refused.status_code == 409, refused.content
    assert refused.json()["message"] == "Notes no longer exists in Products; start a new import."
    assert line(client, started["id"])["status_label"] == "Interrupted"


@pytest.mark.technical("Run again re-checks the rights for an existing table, and refuses what I can no longer do (item 27)")
def test_run_again_rechecks_rights_into_an_existing_table(upload, client_for, siraj, purchasing, monkeypatch):
    table, ids = products(purchasing, siraj)
    sam = factories.user("sam", country="IN")
    rights.grant(sam, table, "Editor")
    client = client_for(sam)
    r = reviewed(client, upload("p.xlsx", price_list([("P-901", "A", 1)]), user=sam)["upload_id"], {"mode": "add"})
    started = press_import(client, r, {"mode": "add"})
    fail_after(monkeypatch, 1)
    run_queued_jobs()
    from tables.models import TableRight

    TableRight.objects.filter(user=sam, table=table).update(add=False)
    sam._featherbase_rights = {}
    refused = client.post(f"/api/imports/{started['id']}/run-again")
    assert refused.status_code == 409, refused.content
    assert refused.json()["message"] == "You can't add records to Products."


@pytest.mark.technical("\"Import into Suppliers\" opens the same file with the table that took the name as its destination")
def test_import_into_the_table_that_took_the_name(upload, client_for, siraj, purchasing):
    asha = factories.user("asha", country="IN", time_zone="Asia/Kolkata")
    rights.grant(asha, purchasing, "create_tables")
    data = files.xlsx({"Suppliers": files.suppliers(5)})
    mine = reviewed(client_for(siraj), upload("suppliers.xlsx", data)["upload_id"], {})
    hers = reviewed(client_for(asha), upload("suppliers.xlsx", data, user=asha)["upload_id"], {})
    press_import(client_for(asha), hers, {})
    started = press_import(client_for(siraj), mine, {})
    run_queued_jobs()
    r = client_for(siraj).post(f"/api/imports/{started['id']}/import-into")
    assert r.status_code == 200, r.content
    review = r.json()
    assert (review["destination"]["kind"], review["destination"]["table"]["name"]) == ("existing", "Suppliers")
    assert review["file_name"] == "suppliers.xlsx" and review["upload_id"] != mine["upload_id"]
