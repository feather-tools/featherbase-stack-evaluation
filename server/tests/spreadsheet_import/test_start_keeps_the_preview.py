"""Start imports where the preview said, with the mode it showed
(VERIFY-3 D24, D25): the review's resolved defaults are signed into the
snapshot, and Start never chooses again."""

import json

import pytest
from django.db import connections

from imports.models import Import
from tables import rights, schema
from tables.models import Table, TableRight
from tests import factories, files
from tests.jobs import run_queued_jobs
from tests.spreadsheet_import.test_existing_tables import count, price_list, products

pytestmark = pytest.mark.django_db(transaction=True, databases=["default", "progress"])

GREEK = [["Omega", "Psi", "Chi"], ["a", "b", "c"], ["d", "e", "f"], ["g", "h", "i"]]


def review(client, upload_id, choices=None):
    r = client.post(f"/api/uploads/{upload_id}/review", json.dumps(choices or {}), content_type="application/json")
    assert r.status_code == 200, r.content
    return r.json()


def press(client, r, choices=None, expect=202):
    body = {"choices": choices or {}, "snapshot": r["preview"]["snapshot"]}
    started = client.post(f"/api/uploads/{r['upload_id']}/import", json.dumps(body), content_type="application/json")
    assert started.status_code == expect, started.content
    return started.json()


@pytest.mark.technical("a matching table made between the preview and Import doesn't capture the rows (D24)")
def test_a_table_made_after_the_preview_doesnt_take_the_rows(upload, client_for, siraj, purchasing):
    client = client_for(siraj)
    r = review(client, upload("omega.xlsx", files.xlsx({"Greek": GREEK}))["upload_id"])
    assert (r["destination"]["kind"], r["destination"]["name"]) == ("new", "Omega")
    vera = factories.user("vera", admin=True)
    greekish, _ = schema.create_table(purchasing, "Greekish", [schema.NewColumn(n, "text") for n in GREEK[0]], vera)
    started = press(client, r)  # the browser sends no choice for a kept default
    run_queued_jobs()
    imp = Import.objects.get(pk=started["id"])
    assert (imp.status, imp.table.name, imp.added) == ("done", "Omega", 3)
    assert count(greekish) == 0


@pytest.mark.technical("a better-matching table made after the preview doesn't replace the previewed one (D24)")
def test_a_better_match_made_after_the_preview_is_ignored(upload, client_for, siraj, purchasing):
    stock, ids = products(purchasing, siraj, name="Stock")
    client = client_for(siraj)
    r = review(client, upload("prices.xlsx", price_list([("P-101", "x", 77)]))["upload_id"])
    assert r["destination"]["table"]["name"] == "Stock"
    prices, _ = products(purchasing, siraj, name="Prices", rows=[])  # same columns, closer name
    started = press(client, r)
    run_queued_jobs()
    imp = Import.objects.get(pk=started["id"])
    assert (imp.status, imp.table_id, imp.updated) == ("done", stock.id, 1)
    assert count(prices) == 0


@pytest.mark.technical("the default mode is kept: Edit lost before Import is refused, never turned into an add (D25)")
def test_edit_lost_before_import_is_refused(upload, client_for, siraj, purchasing):
    big, ids = products(purchasing, siraj, name="Big")
    asha = factories.user("asha")
    rights.grant(asha, big, "Editor")
    client = client_for(asha)
    r = review(client, upload("a.xlsx", price_list([("P-101", "x", 5)]), user=asha)["upload_id"])
    assert r["mode"] == "update"  # the default, left as it is
    TableRight.objects.filter(user=asha, table=big).update(edit=False)
    refused = press(client, r, expect=403)
    assert refused["message"] == "You can't edit records of Big."
    assert not Import.objects.exists()


@pytest.mark.technical("the default mode is kept: Edit lost while queued interrupts the import (D25, X2)")
def test_edit_lost_while_queued_interrupts(upload, client_for, siraj, purchasing):
    big, ids = products(purchasing, siraj, name="Big")
    asha = factories.user("asha")
    rights.grant(asha, big, "Editor")
    client = client_for(asha)
    r = review(client, upload("a.xlsx", price_list([("P-101", "x", 5)]), user=asha)["upload_id"])
    started = press(client, r)
    TableRight.objects.filter(user=asha, table=big).update(edit=False)
    run_queued_jobs()
    imp = Import.objects.get(pk=started["id"])
    assert (imp.status, imp.stopped_because) == ("interrupted", "You can't edit records of Big.")
    assert count(big) == 10 and not imp.rows_to_fix.exists()


@pytest.mark.technical("a previewed table removed before Import is refused, not replaced by another (D24)")
def test_a_previewed_table_removed_before_import(upload, client_for, siraj, purchasing):
    from django.db import transaction

    stock, ids = products(purchasing, siraj, name="Stock")
    client = client_for(siraj)
    r = review(client, upload("prices.xlsx", price_list([("P-101", "x", 77)]))["upload_id"])
    products(purchasing, siraj, name="Prices", rows=[])
    with transaction.atomic():
        schema.trash(stock, siraj)
    refused = press(client, r, expect=409)
    assert refused["message"] == "Stock has been removed; start a new import."


@pytest.mark.technical("from the claim, while the job still reads the file, the table's columns and undo are refused (D30)")
def test_the_table_is_held_while_the_file_is_read(upload, client_for, siraj, purchasing, monkeypatch):
    import threading

    from django.db import connections as conns

    from imports import import_job, spreadsheet

    big, ids = products(purchasing, siraj, name="Big")
    client = client_for(siraj)
    earlier = press(client, review(client, upload("a.xlsx", price_list([("P-901", "A", "x")]))["upload_id"],
                                   {"mode": "add"}), {"mode": "add"})
    run_queued_jobs()
    r = review(client, upload("b.xlsx", price_list([("P-101", "x", 5)]))["upload_id"])
    started = press(client, r)
    reading, go_on = threading.Event(), threading.Event()
    real = spreadsheet.open_workbook

    def slow_open(*args, **kwargs):
        reading.set()
        go_on.wait(10)
        return real(*args, **kwargs)

    monkeypatch.setattr(spreadsheet, "open_workbook", slow_open)

    def job():
        try:
            import_job.run(started["id"])
        finally:
            conns.close_all()

    t = threading.Thread(target=job)
    t.start()
    try:
        assert reading.wait(10)
        added = client.post(f"/api/tables/{big.id}/columns", json.dumps({"name": "Notes", "type": "text"}),
                            content_type="application/json")
        undone = client.post(f"/api/imports/{earlier['id']}/undo")
    finally:
        go_on.set()
        t.join()
    assert (added.status_code, added.json()["message"]) == (409, "An import into Big is running; try again in a moment.")
    assert (undone.status_code, undone.json()["message"]) == (409, "An import into Big is running; try again in a moment.")
    assert Import.objects.get(pk=started["id"]).status == "done"


@pytest.mark.technical("V7: an update never rewrites its match column, so \"p-101 \" updates P-101 and its Code stays \"P-101\" (X3)")
def test_an_update_keeps_the_keys_spelling(upload, client_for, siraj, purchasing):
    from tables.models import RecordChange
    from tests.spreadsheet_import.test_existing_tables import stored

    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    r = review(client, upload("p.xlsx", price_list([("p-101 ", "Part 1", 77)]))["upload_id"])
    press(client, r)
    run_queued_jobs()
    assert stored(table, ids, "P-101", "Code") == "P-101"
    assert stored(table, ids, "P-101", "Price") == 77
    [change] = RecordChange.objects.filter(table=table, kind="updated")
    assert set(change.changes) == {str(ids["Price"])}


@pytest.mark.technical("V7 in Rows to fix: a fixed update row never rewrites the match column's spelling (X3)")
def test_a_fixed_update_row_keeps_the_keys_spelling(upload, client_for, siraj, purchasing):
    from tests.rows_to_fix.conftest import edit, listing, row_of
    from tests.spreadsheet_import.test_existing_tables import stored

    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    r = review(client, upload("p.xlsx", price_list([("p-103 ", "Part 3", "abc")]))["upload_id"])
    press(client, r)
    run_queued_jobs()
    out = edit(client, row_of(listing(client, table), 2), {ids["Price"]: "33"})
    assert out["status"] == "updated"
    assert stored(table, ids, "P-103", "Code") == "P-103"
    assert stored(table, ids, "P-103", "Price") == 33


@pytest.mark.technical("V13: \"Import into\" is offered only to someone who can view the table that took the name (X10)")
def test_import_into_needs_the_view_right(upload, client_for, siraj, purchasing):
    asha = factories.user("asha", country="IN", time_zone="Asia/Kolkata")
    rights.grant(asha, purchasing, "create_tables")
    data = files.xlsx({"Suppliers": files.suppliers(5)})
    hers = review(client_for(asha), upload("suppliers.xlsx", data, user=asha)["upload_id"])
    mine = review(client_for(siraj), upload("suppliers.xlsx", data)["upload_id"])
    press(client_for(siraj), mine)
    started = press(client_for(asha), hers)
    run_queued_jobs()
    line = client_for(asha).get(f"/api/imports/{started['id']}").json()
    assert (line["status_label"], line["stopped_because"]) == ("Interrupted",
                                                               "Purchasing already has a table called Suppliers.")
    assert line["import_into"] is None  # she can't view Siraj's Suppliers
    refused = client_for(asha).post(f"/api/imports/{started['id']}/import-into")
    assert refused.status_code == 409, refused.content
