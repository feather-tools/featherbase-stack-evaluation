"""Waiting rows from an import into an existing table (task 5.5)."""

import json
from decimal import Decimal

import pytest

from rows_to_fix.models import RowToFix
from tables import records
from tests.rows_to_fix.conftest import COMMITTED, cell_of, column_id, edit, listing, row_of
from tests.spreadsheet_import.test_existing_tables import price_list, products, reviewed, start_and_run, stored

pytestmark = COMMITTED


def imported_update(upload, client, rows, mode="update"):
    r = upload("prices.xlsx", price_list(rows))
    return start_and_run(client, reviewed(client, r["upload_id"], {"mode": mode}), {"mode": mode})


@pytest.mark.scenario("A fixed row updates its record")
def test_a_fixed_row_updates_its_record(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    imp = imported_update(upload, client, [("P-104", "Part 4", "abc"), ("P-105", "Part 5", 55)])
    waiting = row_of(listing(client, table), 2)
    assert (waiting["action"], waiting["reason"]) == ("update", "Price: “abc” isn't a number")
    row = edit(client, waiting, {column_id(table, "Price"): "120"})
    assert row["status"] == "updated"
    assert stored(table, ids, "P-104", "Price") == Decimal(120)
    assert stored(table, ids, "P-104", "Discount") == Decimal(5)
    assert not imp.added_records.exists()  # nothing was added


@pytest.mark.scenario("A corrected key is matched again")
def test_a_corrected_key_is_matched_again(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    imported_update(upload, client, [("P-900", "Part 4", 140)])
    waiting = row_of(listing(client, table), 2)
    assert waiting["reason"] == "Code: “P-900” matches no row in Products"
    row = edit(client, waiting, {column_id(table, "Code"): "p-104"})
    assert row["status"] == "updated"
    assert stored(table, ids, "P-104", "Price") == Decimal(140)
    assert stored(table, ids, "P-104", "Code") == "P-104"  # the stored spelling stays


@pytest.mark.scenario("A row that starts to fit")
def test_a_row_that_starts_to_fit(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    imported_update(upload, client, [("P-900", "Gear", 90)])
    from django.db import transaction

    with transaction.atomic():
        records.save_rows(table, [records.Add({ids["Code"]: "P-900", ids["Name"]: "Gear"})], siraj)
    row = row_of(listing(client, table), 2)
    assert (row["status"], row["fits_now"], row["can_save"], row["reason"]) == ("open", True, True, "")  # with Save
    assert stored(table, ids, "P-900", "Price") is None  # not saved until someone chooses Save
    saved = client.post(f"/api/rows-to-fix/{row['id']}/save", json.dumps({"version": row["version"]}),
                        content_type="application/json").json()
    assert saved["status"] == "updated"
    assert stored(table, ids, "P-900", "Price") == Decimal(90)


@pytest.mark.technical("V15 in an update: the second row with a key keeps \"is also in row <n>\" until its key is changed, and never updates the record twice (D26)")
def test_a_repeated_key_in_an_update_waits_until_changed(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    imported_update(upload, client, [("P-105", "Item 5", 205), ("P-105", "Item 5b", 305)])
    assert stored(table, ids, "P-105", "Price") == Decimal(205)
    second = row_of(listing(client, table), 3)
    assert (second["reason"], second["fits_now"]) == ("Code: “P-105” is also in row 2", False)
    again = edit(client, second, {column_id(table, "Name"): "Item 5c"})  # checked again, key unchanged
    assert (again["status"], again["fits_now"], again["can_save"]) == ("open", False, True)
    assert again["reason"] == "Code: “P-105” is also in row 2"
    r = client.post(f"/api/rows-to-fix/{again['id']}/save", json.dumps({"version": again["version"]}),
                    content_type="application/json")
    assert (r.json()["status"], r.json()["reason"]) == ("open", "Code: “P-105” is also in row 2")
    assert stored(table, ids, "P-105", "Price") == Decimal(205)  # no hidden second update
    moved = edit(client, r.json(), {column_id(table, "Code"): "P-106"})
    assert moved["status"] == "updated"
    assert stored(table, ids, "P-106", "Price") == Decimal(305)


def _insert_uncommitted(table, ids, code, then_commit_after=0.5):
    """Another save holds the key: an uncommitted insert on the progress
    connection, committed after a moment from a thread."""
    import threading
    import time

    from django.db import connections
    from tables.keys import normalise_key

    c = connections["progress"].cursor()
    c.execute("BEGIN")
    c.execute(f"INSERT INTO t_{table.id} (created_by, updated_by, c_{ids['Code']}, k_{ids['Code']}) "
              "VALUES (%s, %s, %s, %s)", [table.owner_id, table.owner_id, code, normalise_key(code)])

    def commit():
        time.sleep(then_commit_after)
        c.execute("COMMIT")

    t = threading.Thread(target=commit)
    t.start()
    return t


@pytest.mark.technical("V11: the losing fix of a key race stays waiting with \"already exists\", never \"Fits now\" with no reason (D27)")
@pytest.mark.parametrize("path", ["edit", "save"])
def test_the_losing_fix_keeps_a_reason(upload, client_for, siraj, purchasing, path):
    from tests.rows_to_fix.conftest import editor

    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    imported_update(upload, client, [("P-901", "New", "abc")], mode="add")
    row = row_of(listing(client, table), 2)
    if path == "save":  # someone who can't add makes it fit first; Siraj presses Save
        ed = editor(table, "ed", rights=("view", "edit"))
        row = edit(client_for(ed), row, {column_id(table, "Price"): "9"})
        assert (row["fits_now"], row["can_save"]) == (True, False)
    t = _insert_uncommitted(table, ids, "P-901")
    try:
        if path == "edit":
            out = edit(client, row, {column_id(table, "Price"): "9"})
        else:
            r = client.post(f"/api/rows-to-fix/{row['id']}/save", json.dumps({"version": row["version"]}),
                            content_type="application/json")
            assert r.status_code == 200, r.content
            out = r.json()
    finally:
        t.join()
    assert (out["status"], out["fits_now"]) == ("open", False)
    assert out["reason"] == "Code: “P-901” already exists"


@pytest.mark.technical("an update locks its record before reading it, so a concurrent change is never recorded with a stale before value (D31)")
def test_an_update_reads_its_record_locked(upload, client_for, siraj, purchasing):
    import threading
    import time

    from django.db import connections

    from tables.models import RecordChange

    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    imported_update(upload, client, [("P-105", "Part 5", "abc")])
    row = row_of(listing(client, table), 2)
    c = connections["progress"].cursor()
    c.execute("BEGIN")
    c.execute(f"SELECT id FROM t_{table.id} WHERE k_{ids['Code']} = 'p-105' FOR UPDATE")
    record_id = c.fetchone()[0]
    c.execute(f"UPDATE t_{table.id} SET c_{ids['Price']} = 101, version = version + 1 WHERE id = %s", [record_id])

    def commit():
        time.sleep(0.5)
        c.execute("COMMIT")

    t = threading.Thread(target=commit)
    t.start()
    try:
        out = edit(client, row, {column_id(table, "Price"): "102"})
    finally:
        t.join()
    assert out["status"] == "updated"
    change = RecordChange.objects.filter(table=table, record_id=record_id, kind="updated").latest("id")
    assert change.changes[str(ids["Price"])] == ["101", "102"]  # the committed value, not the stale 50
    assert change.version == 3


@pytest.mark.technical("a group fix on rows that update their record counts them as saved (D32)")
def test_a_group_fix_counts_updates(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    from tables.models import Column

    Column.objects.filter(pk=ids["Discount"]).update(type="whole_number")
    imported_update(upload, client, [("P-101", "Part 1", 11), ("P-102", "Part 2", 12)])
    from tests.spreadsheet_import.test_existing_tables import price_list as pl
    r = upload("d.xlsx", pl([("P-103", "Part 3", 13, 2.5), ("P-104", "Part 4", 14, 3.5)],
                            ("Code", "Name", "Price", "Discount")))
    start_and_run(client, reviewed(client, r["upload_id"], {"mode": "update"}), {"mode": "update"})
    page = listing(client, table)
    fix = next(f for f in page["fixes"] if f["kind"] == "round")
    done = client.post(f"/api/tables/{table.id}/rows-to-fix/group-fix", json.dumps({"fix": fix["id"]}),
                       content_type="application/json").json()
    assert done == {"saved": 2, "still_open": 0}
