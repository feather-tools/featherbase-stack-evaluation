import json

import pytest
from django.db import connections

from imports.models import Import
from tables import rights
from tests import factories, files
from tests.jobs import run_queued_jobs

COMMITTED = pytest.mark.django_db(transaction=True, databases=["default", "progress"])


def start(client, review_json, choices=None, *, expect=202, **extra):
    body = {"choices": choices or {}, "snapshot": review_json["preview"]["snapshot"], **extra}
    r = client.post(f"/api/uploads/{review_json['upload_id']}/import", json.dumps(body),
                    content_type="application/json")
    assert r.status_code == expect, r.content
    return r.json()


@pytest.mark.scenario("The new table opens with every row")
@COMMITTED
def test_the_new_table_opens_with_every_row(upload, client_for, siraj):
    review = upload("suppliers.xlsx", files.xlsx({"Suppliers": files.suppliers(40)}))
    client = client_for(siraj)
    started = start(client, review)
    assert client.get(f"/api/imports/{started['id']}").json()["status"] == "queued"

    run_queued_jobs()

    line = client.get(f"/api/imports/{started['id']}").json()
    assert line["status"] == "done"
    assert line["summary"] == "40 added"
    table = line["table"]
    assert table["name"] == "Suppliers"
    page = client.get(f"/api/tables/{table['id']}/rows").json()
    assert page["total"] == 40
    assert [c["name"] for c in page["columns"]] == ["Name", "Code", "Rating", "Active", "Since"]
    assert page["rows"][0]["cells"] == ["Supplier 1", "SUP-001", "2", "Yes", "18/01/2020"]
    assert page["rows"][39]["cells"][0] == "Supplier 40"


@pytest.mark.technical("start refuses a snapshot that wasn't made for these choices")
def test_start_checks_the_snapshot(upload, client_for, siraj):
    review = upload("suppliers.xlsx", files.xlsx({"Suppliers": files.suppliers(5)}))
    client = client_for(siraj)
    r = start(client, review, {"columns": [{"position": 3, "type": "text"}]}, expect=409)
    assert r == {"message": "The preview is out of date; check the preview again."}
    r = start(client, {**review, "preview": {"snapshot": "forged"}}, expect=409)
    assert r["message"] == "The preview is out of date; check the preview again."
    assert not Import.objects.exists()


@pytest.mark.technical("review and start answer 404 for someone else's upload, and bad ids are 422 or 404")
def test_someone_elses_upload_is_not_found(upload, client_for, purchasing):
    review = upload("suppliers.xlsx", files.xlsx({"Suppliers": files.suppliers(5)}))
    asha = factories.user("asha")
    rights.grant(asha, purchasing, "create_tables")
    client = client_for(asha)
    r = client.post(f"/api/uploads/{review['upload_id']}/review", "{}", content_type="application/json")
    assert r.status_code == 404
    start(client, review, expect=404)
    assert client.get("/api/imports/99999999999999999999").status_code == 422
    assert client.get("/api/imports/0").status_code == 422
    assert client.get("/api/uploads/not-a-uuid/review").status_code in (404, 405, 422)


@pytest.mark.technical("start refuses a new table where I can't create tables")
def test_start_refuses_without_the_right(upload, client_for, purchasing):
    sam = factories.user("sam")
    review = upload("suppliers.xlsx", files.xlsx({"Suppliers": files.suppliers(5)}), user=sam)
    r = start(client_for(sam), review, expect=403)
    assert r == {"message": "You can't create tables in Purchasing."}


@pytest.mark.technical("the job re-checks rights: a right lost after pressing Import interrupts it")
@COMMITTED
def test_the_job_rechecks_rights(upload, client_for, purchasing):
    asha = factories.user("asha")
    rights.grant(asha, purchasing, "create_tables")
    review = upload("suppliers.xlsx", files.xlsx({"Suppliers": files.suppliers(5)}), user=asha)
    started = start(client_for(asha), review)
    purchasing.rights.filter(user=asha).delete()
    run_queued_jobs()
    imp = Import.objects.get(pk=started["id"])
    assert imp.status == "interrupted"
    assert imp.stopped_because == "You can't create tables in Purchasing."
    assert imp.table is None


@pytest.mark.technical("a second job for the same import does nothing: the attempt guard")
@COMMITTED
def test_a_second_job_does_nothing(upload, client_for, siraj):
    from imports.import_job import run

    review = upload("suppliers.xlsx", files.xlsx({"Suppliers": files.suppliers(5)}))
    started = start(client_for(siraj), review)
    run(started["id"])
    run(started["id"])  # late or duplicate: the line is no longer queued
    imp = Import.objects.get(pk=started["id"])
    assert (imp.status, imp.attempt, imp.added) == ("done", 1, 5)
    with connections["default"].cursor() as c:
        c.execute(f"SELECT count(*) FROM t_{imp.table_id}")
        assert c.fetchone()[0] == 5


@pytest.mark.technical("the run lock is held from the claim until after the final status write, across a rollback")
@COMMITTED
def test_the_run_lock_outlives_the_rollback(upload, client_for, siraj, monkeypatch):
    from imports import import_job

    review = upload("suppliers.xlsx", files.xlsx({"Suppliers": files.suppliers(5)}))
    started = start(client_for(siraj), review)
    seen = {}

    def observe_lock(import_id, attempt, status, message):
        # Called after the rollback, before the interrupted write.
        with connections["default"].cursor() as c:
            c.execute("SELECT pg_try_advisory_lock(2, %s)", [import_id])
            seen["free"] = c.fetchone()[0]
            if seen["free"]:
                c.execute("SELECT pg_advisory_unlock(2, %s)", [import_id])
        return original(import_id, attempt, status, message)

    original = import_job._finish
    monkeypatch.setattr(import_job, "_finish", observe_lock)

    def fail(_n, *_):
        raise RuntimeError("forced")

    monkeypatch.setattr(import_job, "after_row", fail)
    import_job.run(started["id"])
    assert seen == {"free": False}
    imp = Import.objects.get(pk=started["id"])
    assert imp.status == "interrupted"
    assert imp.stopped_because == "The server stopped during the import. Nothing was saved."
    # Nothing was left: no table, no column, no runtime table, no added record.
    from tables.models import Column, Table

    assert not Table.objects.exists() and not Column.objects.exists()
    assert not imp.added_records.exists()
    with connections["default"].cursor() as c:
        c.execute("SELECT count(*) FROM pg_tables WHERE tablename ~ '^t_[0-9]+$'")
        assert c.fetchone()[0] == 0
        c.execute("SELECT pg_try_advisory_lock(2, %s)", [imp.id])
        assert c.fetchone()[0] is True  # released at the end
        c.execute("SELECT pg_advisory_unlock(2, %s)", [imp.id])


@pytest.mark.technical("start reads with the settings the preview used, even if mine changed since")
@COMMITTED
def test_start_uses_the_previewed_settings(upload, client_for, siraj):
    import datetime as dt

    from tests.files import Fmt

    rows = [["Arrived", "Note"], [Fmt(dt.datetime(2026, 3, 1, 9, 15), "dd/mm/yyyy hh:mm"), "a"]]
    review = upload("t.xlsx", files.xlsx({"T": rows}))  # previewed in Siraj's Asia/Kolkata
    siraj.time_zone = "UTC"
    siraj.save()
    started = start(client_for(siraj), review)
    run_queued_jobs()
    imp = Import.objects.get(pk=started["id"])
    assert imp.viewer["time_zone"] == "Asia/Kolkata"
    with connections["default"].cursor() as c:
        col = imp.table.columns.get(name="Arrived")
        c.execute(f"SELECT c_{col.id} AT TIME ZONE 'UTC' FROM t_{imp.table_id}")
        assert c.fetchone()[0] == dt.datetime(2026, 3, 1, 3, 45)  # 09:15 IST


@pytest.mark.technical("long date patterns, names that grow when case-folded, and NULs in headers all import")
@COMMITTED
def test_metadata_that_must_fit_its_fields(upload, client_for, siraj):
    import datetime as dt

    from tests.files import Fmt

    long_pattern = 'dddd", the "dd" day of "mmmm" in the year "yyyy'
    name = "N" * 90 + "ß" * 10
    rows = [[name, "a\x00b", "Day"], ["Acme", "x", Fmt(dt.datetime(2024, 6, 14), long_pattern)]]
    review = upload("m.xlsx", files.xlsx({"M": rows}))
    assert review["blocked"] is None
    assert [c["name"] for c in review["columns"]][1] == "a�b"
    started = start(client_for(siraj), review, {"columns": [{"position": 3, "type": "date"}]}, expect=409)
    assert started["message"].startswith("The preview is out of date")  # choices must be previewed
    from tests.spreadsheet_import.conftest import column  # noqa: F401

    r = client_for(siraj).post(f"/api/uploads/{review['upload_id']}/review",
                               json.dumps({"columns": [{"position": 3, "type": "date"}]}),
                               content_type="application/json").json()
    started = start(client_for(siraj), r, {"columns": [{"position": 3, "type": "date"}]})
    run_queued_jobs()
    imp = Import.objects.get(pk=started["id"])
    assert (imp.status, imp.added) == ("done", 1), imp.stopped_because


@pytest.mark.technical("a header longer than any field, renamed, imports")
@COMMITTED
def test_a_long_header_renamed_imports(upload, client_for, siraj):
    long = "H" * 600
    review = upload("h.xlsx", files.xlsx({"H": [[long, "Code"], ["Acme", "C1"]]}))
    assert review["blocked"] is not None
    choices = {"columns": [{"position": 1, "name": "Name"}]}
    r = client_for(siraj).post(f"/api/uploads/{review['upload_id']}/review", json.dumps(choices),
                               content_type="application/json").json()
    assert r["blocked"] is None
    started = start(client_for(siraj), r, choices)
    run_queued_jobs()
    assert Import.objects.get(pk=started["id"]).status == "done"


@pytest.mark.technical("the final done write is for this attempt only: a line that moved on meanwhile rolls the import back")
@COMMITTED
def test_the_final_write_checks_the_attempt(upload, client_for, siraj, monkeypatch):
    from imports import import_job
    from tables.models import Table

    review = upload("suppliers.xlsx", files.xlsx({"Suppliers": files.suppliers(5)}))
    started = start(client_for(siraj), review)
    original = import_job._progress
    calls = []

    def line_moves_on_after_the_last_progress(import_id, attempt, done):
        original(import_id, attempt, done)
        calls.append(done)
        if calls.count(5) == 2:  # the last progress write, just before the final one
            with connections["progress"].cursor() as c:
                c.execute("UPDATE imports_import SET status = 'interrupted', stopped_because = 'moved on' "
                          "WHERE id = %s", [import_id])

    monkeypatch.setattr(import_job, "_progress", line_moves_on_after_the_last_progress)
    import_job.run(started["id"])
    imp = Import.objects.get(pk=started["id"])
    assert (imp.status, imp.stopped_because, imp.table_id, imp.added) == ("interrupted", "moved on", None, 0)
    assert not Table.objects.exists()
    with connections["default"].cursor() as c:
        c.execute("SELECT count(*) FROM pg_tables WHERE tablename ~ '^t_[0-9]+$'")
        assert c.fetchone()[0] == 0


@pytest.mark.technical("progress is written after every batch of 500 rows, while the import's own transaction is open")
@COMMITTED
def test_progress_is_written_every_batch(upload, client_for, siraj, monkeypatch):
    from imports import import_job

    review = upload("suppliers.xlsx", files.xlsx({"Suppliers": files.suppliers(1_200)}))
    client = client_for(siraj)
    started = start(client, review)
    seen = {}

    def look(n, *_):
        if n in (1, 501, 1001):
            seen[n] = Import.objects.using("progress").get(pk=started["id"]).done_rows

    monkeypatch.setattr(import_job, "after_row", look)
    import_job.run(started["id"])
    assert seen == {1: 0, 501: 500, 1001: 1000}
    line = client.get(f"/api/imports/{started['id']}").json()
    assert (line["status"], line["summary"]) == ("done", "1,200 added")


@pytest.mark.technical("every value type of slice 2 is stored as read, with its column's options and reading, and shown")
@COMMITTED
def test_every_value_type_is_stored(upload, client_for, siraj):
    import datetime as dt
    from decimal import Decimal

    from imports.models import ImportColumn
    from tests.files import Fmt

    rows = [["Discount", "Since", "City", "Colours", "Email", "Website", "Phone"],
            [Fmt(0.125, "0.0%"), "11/02/2021", "Chennai", "Red, Blue", "a@acme.in", "acme.in", "044-2345 6789"],
            [Fmt(0.08, "0.0%"), "25/12/2020", "chennai", "Blue", "b@acme.in", "https://kovai.in", "9800040001"]]
    choices = {"columns": [{"position": 1, "type": "percent"}, {"position": 2, "type": "date"},
                           {"position": 3, "type": "single_choice"}, {"position": 4, "type": "multiple_choice"},
                           {"position": 5, "type": "email"}, {"position": 6, "type": "url"},
                           {"position": 7, "type": "phone"}]}
    client = client_for(siraj)
    r = upload("v.xlsx", files.xlsx({"S": rows}))
    r = client.post(f"/api/uploads/{r['upload_id']}/review", json.dumps(choices),
                    content_type="application/json").json()
    assert r["blocked"] is None, r["blocked"]
    started = start(client, r, choices)
    run_queued_jobs()
    imp = Import.objects.get(pk=started["id"])
    assert imp.status == "done", imp.stopped_because
    cols = list(imp.table.columns.order_by("position"))
    assert [c.type for c in cols] == ["percent", "date", "single_choice", "multiple_choice", "email", "url", "phone"]
    assert cols[2].options == ["Chennai"] and cols[3].options == ["Red", "Blue"]
    with connections["default"].cursor() as c:
        c.execute(f"SELECT {', '.join(f'c_{col.id}' for col in cols)} FROM t_{imp.table_id} ORDER BY id")
        first, second = c.fetchall()
    assert first == (Decimal("12.5"), dt.date(2021, 2, 11), "Chennai", ["Red", "Blue"], "a@acme.in",
                     "https://acme.in", "+91 44 2345 6789")
    assert second[2] == "Chennai" and second[6] == "+91 98000 40001"
    kept = ImportColumn.objects.get(source=imp, position=2)
    assert (kept.date_order, kept.phone_country) == ("day/month", "IN")
    page = client.get(f"/api/tables/{imp.table_id}/rows").json()
    assert page["rows"][0]["cells"] == ["12.5%", "11/02/2021", "Chennai", "Red, Blue", "a@acme.in",
                                        "https://acme.in", "+91 44 2345 6789"]


@pytest.mark.technical("a link column is stored as a foreign key to the linked record, and shown as its label, never its id")
@COMMITTED
def test_links_are_stored_and_shown(upload, client_for, siraj, purchasing):
    from django.db import IntegrityError, transaction

    from tables import records, schema

    vendors, cols = schema.create_table(purchasing, "Vendors", [schema.NewColumn("Name", "text", display=True)], siraj)
    records.save_rows(vendors, [records.Add({cols[0].id: "Kovai"}), records.Add({cols[0].id: "Acme"})], siraj)
    choices = {"columns": [{"position": 2, "type": "link", "link_to": vendors.id}]}
    client = client_for(siraj)
    r = upload("orders.xlsx", files.xlsx({"Orders": [["Order", "Supplier"], ["O-1", "acme"], ["O-2", "Kovai"]]}))
    r = client.post(f"/api/uploads/{r['upload_id']}/review", json.dumps(choices),
                    content_type="application/json").json()
    started = start(client, r, choices)
    run_queued_jobs()
    imp = Import.objects.get(pk=started["id"])
    assert imp.status == "done", imp.stopped_because
    supplier = imp.table.columns.get(name="Supplier")
    assert (supplier.type, supplier.link_to_id) == ("link", vendors.id)
    with connections["default"].cursor() as c:
        c.execute(f"SELECT c_{supplier.id} FROM t_{imp.table_id} ORDER BY id")
        linked = [v for (v,) in c.fetchall()]
        c.execute(f"SELECT id FROM t_{vendors.id} ORDER BY id")
        kovai, acme = [v for (v,) in c.fetchall()]
        assert linked == [acme, kovai]
        with pytest.raises(IntegrityError), transaction.atomic():
            c.execute(f"DELETE FROM t_{vendors.id} WHERE id = %s", [acme])  # ON DELETE RESTRICT
    page = client.get(f"/api/tables/{imp.table_id}/rows").json()
    assert [row["cells"][1] for row in page["rows"]] == ["Acme", "Kovai"]


@pytest.mark.scenario("Rows that don't fit wait")
@COMMITTED
def test_rows_that_dont_fit_wait(upload, client_for, siraj):
    from rows_to_fix.models import RowToFix

    rows = files.suppliers(40)
    rows[16][2] = "n/a"  # sheet row 17
    rows[30][2] = "twelve"  # sheet row 31
    client = client_for(siraj)
    review = upload("suppliers.xlsx", files.xlsx({"Suppliers": rows}))
    assert review["blocked"] is None
    started = start(client, review)
    run_queued_jobs()
    line = client.get(f"/api/imports/{started['id']}").json()
    assert (line["status"], line["summary"]) == ("done", "38 added · 2 sent to Rows to fix")
    assert line["rows_to_fix"] == {"table_id": line["table"]["id"], "import_id": started["id"], "count": 2}
    waiting = list(RowToFix.objects.filter(source_id=started["id"]).order_by("row_number"))
    assert [(w.row_number, w.status, w.action) for w in waiting] == [(17, "open", "add"), (31, "open", "add")]
    assert [p["reason"] for w in waiting for p in w.problems] == ["isn't a whole number"] * 2
    page = client.get(f"/api/tables/{line['table']['id']}/rows").json()
    assert page["total"] == 38
