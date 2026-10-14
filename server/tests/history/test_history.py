"""See past imports and undo them (tasks 6.1–6.3)."""

import datetime as dt
import json

import pytest
from django.db import connections, transaction
from django.utils import timezone

from imports.models import Import
from rows_to_fix.models import RowToFix
from tables import records, rights, schema
from tables.models import Table
from tests import factories, files
from tests.rows_to_fix.conftest import column_id, edit, imported, listing, row_of, suppliers  # noqa: F401
from tests.spreadsheet_import.conftest import client_for, purchasing, review, siraj, upload  # noqa: F401
from tests.spreadsheet_import.test_existing_tables import price_list, products, reviewed, start_and_run

pytestmark = pytest.mark.django_db(transaction=True, databases=["default", "progress"])


def lines(client, table):
    r = client.get(f"/api/tables/{table.id}/imports")
    assert r.status_code == 200, r.content
    return r.json()["lines"]


def warning(client, imp):
    r = client.get(f"/api/imports/{imp.id}/undo")
    assert r.status_code == 200, r.content
    return r.json()


def undo(client, imp, *, expect=200):
    r = client.post(f"/api/imports/{imp.id}/undo")
    assert r.status_code == expect, r.content
    return r.json()


def change_rows(table, user, n, *, column="Supplier name"):
    """`user` edits n records of the table by hand."""
    col = table.columns.get(name=column)
    with connections["default"].cursor() as c:
        c.execute(f"SELECT id FROM t_{table.id} ORDER BY id LIMIT %s", [n])
        ids = [i for (i,) in c.fetchall()]
    with transaction.atomic():
        records.save_rows(table, [records.Update(i, {col.id: f"changed by {user.username} {i}"}) for i in ids], user)
    return ids


def person(name, table=None, preset="Editor"):
    user = factories.user(name)
    if table is not None:
        rights.grant(user, table, preset)
    return user


# --- 6.1 See past imports ----------------------------------------------------

@pytest.mark.scenario("A table's import history")
def test_a_tables_import_history(imported):
    client, imp, table = imported(suppliers({(17, "Rating"): "n/a"}))
    [line] = lines(client, table)
    assert (line["file_name"], line["by"], line["status"]) == ("suppliers.xlsx", "Siraj", "Done")
    assert line["counts"] == "39 added · 1 sent to Rows to fix"
    local = timezone.localtime(imp.created_at, dt.timezone(dt.timedelta(hours=5, minutes=30)))
    assert line["when"] == f"{local.day} {local:%b %H:%M}"


@pytest.mark.scenario("Download the original file")
def test_download_the_original_file(upload, client_for, siraj, purchasing):
    data = files.xlsx({"Suppliers": suppliers()})
    client = client_for(siraj)
    r = upload("suppliers.xlsx", data)
    imp = start_and_run(client, reviewed(client, r["upload_id"], {}), {})
    [line] = lines(client, imp.table)
    assert line["can_download"] is True
    got = client.get(f"/api/imports/{imp.id}/file")
    assert got.status_code == 200
    assert b"".join(got.streaming_content) == data
    assert 'filename="suppliers.xlsx"' in got["Content-Disposition"]


@pytest.mark.scenario("A viewer can't download the file")
def test_a_viewer_cant_download_the_file(imported, client_for):
    _, imp, table = imported(suppliers())
    sam = person("sam", table, "Viewer")
    [line] = lines(client_for(sam), table)
    assert line["can_download"] is False
    assert client_for(sam).get(f"/api/imports/{imp.id}/file").status_code == 403


@pytest.mark.scenario("Adding isn't enough to download")
def test_adding_isnt_enough_to_download(imported, client_for):
    _, imp, table = imported(suppliers())
    sam = person("sam")
    rights.grant(sam, table, {"view", "add"})
    assert lines(client_for(sam), table)[0]["can_download"] is False


@pytest.mark.scenario("The app's Imports page is for admins")
def test_the_apps_imports_page_is_for_admins(imported, client_for):
    client, imp, table = imported(suppliers())
    sam = person("sam", table)
    assert client_for(sam).get("/api/auth/me").json()["is_admin"] is False  # the page isn't offered
    assert client_for(sam).get("/api/imports").status_code == 403
    assert [l["id"] for l in client.get("/api/imports").json()["lines"]] == [imp.id]


@pytest.mark.scenario("An undone import in the history")
def test_an_undone_import_in_the_history(imported):
    client, imp, table = imported(suppliers())
    undo(client, imp)
    Import.objects.filter(pk=imp.pk).update(undone_at=_ist(timezone.now().year, 10, 1, 10, 42))
    assert client.get("/api/imports").json()["lines"][0]["status"] == "Undone by Siraj, 1 Oct 10:42"


def _ist(year, month, day, hour, minute):
    return dt.datetime(year, month, day, hour, minute, tzinfo=dt.timezone(dt.timedelta(hours=5, minutes=30)))


@pytest.mark.scenario("A line from an earlier year")
def test_a_line_from_an_earlier_year(imported):
    client, imp, table = imported(suppliers())
    undo(client, imp)
    Import.objects.filter(pk=imp.pk).update(undone_at=_ist(2025, 10, 1, 10, 42))
    assert client.get("/api/imports").json()["lines"][0]["status"] == "Undone by Siraj, 1 Oct 2025 10:42"


@pytest.mark.scenario("A removed table's imports")
def test_a_removed_tables_imports(imported):
    client, imp, table = imported(suppliers())
    assert client.post(f"/api/tables/{table.id}/trash").status_code == 200
    [line] = client.get("/api/imports").json()["lines"]
    assert (line["table_name"], line["table_removed"]) == ("Suppliers", True)


@pytest.mark.scenario("A restored table's imports")
def test_a_restored_tables_imports(imported):
    client, imp, table = imported(suppliers({(17, "Rating"): "n/a"}))
    client.post(f"/api/tables/{table.id}/trash")
    restored = client.post(f"/api/tables/{table.id}/restore").json()
    assert restored == {"id": table.id, "name": "Suppliers", "note": None}
    [line] = client.get("/api/imports").json()["lines"]
    assert line["table_removed"] is False
    assert listing(client, table)["open_count"] == 1  # its Rows to fix are back


@pytest.mark.technical("a table restored after its name was taken is restored as \"<name> (2)\", and says so (V17)")
def test_restoring_onto_a_taken_name(imported, siraj, purchasing):
    client, imp, table = imported(suppliers())
    client.post(f"/api/tables/{table.id}/trash")
    schema.create_table(purchasing, "Suppliers", [schema.NewColumn("Name", "text")], siraj)
    restored = client.post(f"/api/tables/{table.id}/restore").json()
    assert restored["name"] == "Suppliers (2)"
    assert restored["note"] == "Restored as “Suppliers (2)”: Purchasing already has a table called Suppliers."


# --- 6.2 Undo an import ------------------------------------------------------

@pytest.mark.scenario("Undo a new table")
def test_undo_a_new_table(imported):
    client, imp, table = imported(suppliers())
    w = warning(client, imp)
    assert (w["text"], w["refused"]) == ("This removes Suppliers and its 40 rows.", None)
    undo(client, imp)
    table.refresh_from_db()
    assert table.trashed_at is not None
    imp.refresh_from_db()
    assert (imp.status, imp.undone_by_id) == ("undone", imp.created_by_id)


@pytest.mark.scenario("Others have edited the new table")
def test_others_have_edited_the_new_table(imported):
    client, imp, table = imported(suppliers())
    change_rows(table, person("sam", table), 3)
    w = warning(client, imp)
    assert w["others"] == "Sam changed 3 rows since."
    assert w["refused"] is None


@pytest.mark.scenario("Two people edited the rows")
def test_two_people_edited_the_rows(imported):
    client, imp, table = imported(suppliers())
    change_rows(table, person("sam", table), 3)
    change_rows(table, person("asha", table), 5)  # 3 of these Sam changed too
    assert warning(client, imp)["others"] == "Sam and Asha changed 5 rows since."


@pytest.mark.scenario("Three or more people edited the rows")
def test_three_or_more_people_edited_the_rows(imported):
    client, imp, table = imported(suppliers())
    change_rows(table, person("sam", table), 7)
    change_rows(table, person("asha", table), 3)
    change_rows(table, person("ravi", table), 1)
    assert warning(client, imp)["others"] == "Sam, Asha and 1 other changed 7 rows since."


def into_products(upload, client, table, rows, mode="update_and_add"):
    r = upload("prices.xlsx", price_list(rows))
    return start_and_run(client, reviewed(client, r["upload_id"], {"mode": mode}), {"mode": mode})


@pytest.mark.scenario("Undo added rows")
def test_undo_added_rows(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    rows = [(f"P-{100 + i}", f"Part {i}", 999) for i in range(1, 9)] + [("P-901", "A", 1), ("P-902", "B", 2)]
    imp = into_products(upload, client, table, rows)
    w = warning(client, imp)
    assert w["text"] == "This removes the 2 rows this import added."
    assert w["updated"] == "8 rows were updated; undo can't restore their old values"
    undo(client, imp)
    with connections["default"].cursor() as c:
        c.execute(f"SELECT count(*) FROM t_{table.id}")
        assert c.fetchone()[0] == 10
    from tables.models import RecordChange

    assert RecordChange.objects.filter(table=table, kind="removed").count() == 2  # history of the removal


@pytest.mark.scenario("Others have edited added rows")
def test_others_have_edited_added_rows(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    imp = into_products(upload, client, table, [("P-901", "A", 1), ("P-902", "B", 2)])
    sam = person("sam", table)
    added = list(imp.added_records.values_list("record_id", flat=True))
    with transaction.atomic():
        records.save_rows(table, [records.Update(added[0], {ids["Name"]: "Sam's"})], sam)
    assert warning(client, imp)["others"] == "Sam changed 1 of the 2 added rows since."


def orders_linking(purchasing, siraj, target, ids_of_target):
    orders, cols = schema.create_table(purchasing, "Orders", [schema.NewColumn("Order", "text"),
                                                               schema.NewColumn("Product", "link", link_to=target.id)],
                                       siraj)
    with transaction.atomic():
        records.save_rows(orders, [records.Add({cols[0].id: f"O-{i}", cols[1].id: rid})
                                   for i, rid in enumerate(ids_of_target)], siraj)
    return orders


@pytest.mark.scenario("Other rows link to added rows")
def test_other_rows_link_to_added_rows(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    imp = into_products(upload, client, table, [("P-901", "A", 1), ("P-902", "B", 2)])
    added = list(imp.added_records.values_list("record_id", flat=True))
    orders_linking(purchasing, siraj, table, [added[0]] * 3)
    w = warning(client, imp)
    assert w["refused"] == "3 rows of Orders link to rows this import added."
    refused = undo(client, imp, expect=409)
    assert refused["message"] == "3 rows of Orders link to rows this import added."
    imp.refresh_from_db()
    assert imp.status == "done"
    assert imp.added_records.count() == 2


@pytest.mark.scenario("Other rows link to a table the import created")
def test_other_rows_link_to_a_table_the_import_created(imported, siraj, purchasing):
    client, imp, table = imported(suppliers())
    with connections["default"].cursor() as c:
        c.execute(f"SELECT id FROM t_{table.id} ORDER BY id LIMIT 3")
        some = [i for (i,) in c.fetchall()]
    orders_linking(purchasing, siraj, table, some)
    assert undo(client, imp, expect=409)["message"] == "3 rows of Orders link to rows this import added."
    table.refresh_from_db()
    assert table.trashed_at is None


@pytest.mark.scenario("Rows from Rows to fix")
def test_rows_from_rows_to_fix(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    imp = into_products(upload, client, table, [("P-901", "A", "x"), ("P-902", "B", "y"), ("P-903", "C", "z"),
                                                 ("P-904", "D", 4)], mode="add")
    fixed = row_of(listing(client, table), 2)
    edit(client, fixed, {ids["Price"]: "1"})
    undo(client, imp)
    with connections["default"].cursor() as c:
        c.execute(f"SELECT count(*) FROM t_{table.id}")
        assert c.fetchone()[0] == 10  # the fixed one is removed with the other added one
    left = RowToFix.objects.filter(source=imp).exclude(status="added").order_by("row_number")
    assert [(r.status, r.discard_reason) for r in left] == [("discarded", "import undone")] * 2


@pytest.mark.scenario("Columns the import added stay")
def test_columns_the_import_added_stay(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    r = upload("p.xlsx", price_list([("P-901", "A", 1, "fragile")], ("Code", "Name", "Price", "Notes")))
    choices = {"mode": "add", "columns": [{"position": 4, "add": True}]}
    imp = start_and_run(client, reviewed(client, r["upload_id"], choices), choices)
    undo(client, imp)
    assert table.columns.filter(name="Notes").exists()


@pytest.mark.scenario("The table's owner undoes it")
def test_the_tables_owner_undoes_it(imported, client_for, siraj, purchasing):
    sam = person("sam")
    rights.grant(sam, purchasing, "create_tables")
    _, imp, table = imported(suppliers(), user=sam)
    owner = person("olga", table, "Owner")
    assert lines(client_for(owner), table)[0]["can_undo"] is True


@pytest.mark.scenario("An admin undoes it")
def test_an_admin_undoes_it(imported, client_for, siraj, purchasing):
    sam = person("sam")
    rights.grant(sam, purchasing, "create_tables")
    _, imp, table = imported(suppliers(), user=sam)
    assert lines(client_for(siraj), table)[0]["can_undo"] is True


@pytest.mark.scenario("Someone who can't undo")
def test_someone_who_cant_undo(imported, client_for):
    _, imp, table = imported(suppliers())
    sam = person("sam", table)
    assert lines(client_for(sam), table)[0]["can_undo"] is False
    assert client_for(sam).post(f"/api/imports/{imp.id}/undo").status_code == 403


@pytest.mark.technical("undo is refused while an import into the table runs (V16), and a fix of an undone import's row is refused")
def test_undo_while_an_import_runs(imported):
    client, imp, table = imported(suppliers({(17, "Rating"): "n/a"}))
    with connections["progress"].cursor() as c:
        c.execute("BEGIN")
        c.execute("SELECT pg_advisory_xact_lock(1, %s)", [table.id])
        refused = undo(client, imp, expect=409)
        c.execute("COMMIT")
    assert refused["message"] == "An import into Suppliers is running; try again in a moment."
    row = row_of(listing(client, table), 17)
    undo(client, imp)
    fixed = client.post(f"/api/rows-to-fix/{row['id']}/edit", json.dumps({"cells": {column_id(table, "Rating"): "3"},
                                                                           "version": row["version"]}),
                        content_type="application/json")
    assert fixed.status_code in (404, 409)


# --- 6.3 Each import's share --------------------------------------------------

@pytest.mark.scenario("Rows left from one import")
def test_rows_left_from_one_import(imported):
    bad = {(r, "Rating"): "n/a" for r in range(2, 20)}  # 18 rows
    client, imp, table = imported(suppliers(bad), {"columns": [{"position": 3, "type": "whole_number"}]})
    page = listing(client, table)
    rating = column_id(table, "Rating")
    for row in page["rows"][:12]:
        edit(client, row, {rating: "3"})
    for row in listing(client, table)["rows"][:2]:
        client.post(f"/api/rows-to-fix/{row['id']}/discard", json.dumps({"reason": "dup", "version": row["version"]}),
                    content_type="application/json")
    assert lines(client, table)[0]["left_to_fix"] == "4 of 18 left to fix"


@pytest.mark.technical("links from a table in the trash still refuse an undo (Elysia F24)")
def test_links_from_a_trashed_table_refuse_the_undo(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    imp = into_products(upload, client, table, [("P-901", "A", 1)])
    added = list(imp.added_records.values_list("record_id", flat=True))
    orders = orders_linking(purchasing, siraj, table, added * 2)
    with transaction.atomic():
        schema.trash(orders, siraj)
    assert undo(client, imp, expect=409)["message"] == "2 rows of Orders link to rows this import added."


@pytest.mark.technical("a fix locks its import's row FOR SHARE, so it can't run while an undo holds it (Adonis R8)")
def test_a_fix_waits_for_an_undo_holding_the_import(imported):
    client, imp, table = imported(suppliers({(17, "Rating"): "n/a"}))
    row = row_of(listing(client, table), 17)
    with connections["progress"].cursor() as c:
        c.execute("BEGIN")
        c.execute("SELECT id FROM imports_import WHERE id = %s FOR UPDATE", [imp.id])
        r = client.post(f"/api/rows-to-fix/{row['id']}/edit",
                        json.dumps({"cells": {column_id(table, "Rating"): "3"}, "version": row["version"]}),
                        content_type="application/json")
        c.execute("ROLLBACK")
    assert r.status_code == 409, r.content
    assert r.json()["message"] == "This import is being undone; try again in a moment."




@pytest.mark.technical("undo while a real import into a table that links to this one runs: \"An import linking to <table> is running…\" (V16, D32)")
def test_undo_while_a_linking_import_runs(upload, client_for, siraj, purchasing, monkeypatch):
    import threading

    from imports import import_job, spreadsheet

    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    imp = into_products(upload, client, table, [("P-901", "A", 1)])
    orders_linking(purchasing, siraj, table, [])
    r = upload("orders.xlsx", files.xlsx({"Orders": [["Order", "Product"], ["O-1", "P-101"]]}))
    r = reviewed(client, r["upload_id"], {"destination": "existing", "table_id": Table.objects.get(name="Orders").id,
                                          "mode": "add"})
    started = client.post(f"/api/uploads/{r['upload_id']}/import",
                          json.dumps({"choices": {"destination": "existing", "mode": "add",
                                                  "table_id": Table.objects.get(name="Orders").id},
                                      "snapshot": r["preview"]["snapshot"]}), content_type="application/json")
    assert started.status_code == 202, started.content
    reading, go_on = threading.Event(), threading.Event()
    real = spreadsheet.open_workbook

    def slow_open(*args, **kwargs):
        reading.set()
        go_on.wait(10)
        return real(*args, **kwargs)

    monkeypatch.setattr(spreadsheet, "open_workbook", slow_open)

    def job():
        try:
            import_job.run(started.json()["id"])
        finally:
            connections.close_all()

    t = threading.Thread(target=job)
    t.start()
    try:
        assert reading.wait(10)
        refused = undo(client, imp, expect=409)
    finally:
        go_on.set()
        t.join()
    assert refused["message"] == "An import linking to Products is running; try again in a moment."
    assert imp.added_records.count() == 1


@pytest.mark.technical("undo of an import that added no rows says so, rather than \"removes the 0 rows\" (D32)")
def test_undo_of_an_update_only_import(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    imp = into_products(upload, client, table, [("P-101", "Part 1", 999)], mode="update")
    w = warning(client, imp)
    assert (w["text"], w["updated"]) == ("This import added no rows, so undo removes nothing.",
                                         "1 row was updated; undo can't restore their old values")


@pytest.mark.technical("undo's \"rows were updated\" leaves out records the import added, even when its own Rows to fix updated one (V16, X15)")
def test_updated_count_leaves_out_added_records(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    imp = into_products(upload, client, table, [("P-901", "New", 1), ("P-101", "Part 1", "x")])
    waiting = row_of(listing(client, table), 3)
    assert waiting["action"] == "update"
    out = edit(client, waiting, {ids["Code"]: "P-901", ids["Price"]: "5"})  # now updates the record it added
    assert out["status"] == "updated"
    w = warning(client, imp)
    assert (w["text"], w["updated"]) == ("This removes the 1 row this import added.", None)
