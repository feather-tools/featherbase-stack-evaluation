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
    assert (row["status"], row["fits_now"], row["reason"]) == ("open", True, "")
    assert stored(table, ids, "P-900", "Price") is None  # not saved until someone chooses Save
    saved = client.post(f"/api/rows-to-fix/{row['id']}/save", json.dumps({"version": row["version"]}),
                        content_type="application/json").json()
    assert saved["status"] == "updated"
    assert stored(table, ids, "P-900", "Price") == Decimal(90)
