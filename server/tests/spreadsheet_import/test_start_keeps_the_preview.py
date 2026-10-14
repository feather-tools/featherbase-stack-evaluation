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
