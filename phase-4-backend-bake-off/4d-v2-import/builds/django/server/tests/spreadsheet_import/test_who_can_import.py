"""Who can import (task 7.1): only what I could do by hand."""

import pytest

from tables import rights
from tests import factories, files
from tests.spreadsheet_import.test_existing_tables import price_list, products, reviewed, start_and_run

COMMITTED = pytest.mark.django_db(transaction=True, databases=["default", "progress"])


@pytest.fixture
def sam(db):
    return factories.user("sam", country="IN", time_zone="Asia/Kolkata", date_order="day/month")


def destinations(client, q=""):
    return [t["name"] for t in client.get("/api/destinations", {"q": q}).json()]


@pytest.mark.scenario("View only")
def test_view_only(upload, client_for, siraj, purchasing, sam):
    table, _ = products(purchasing, siraj)
    rights.grant(sam, table, "Viewer")
    assert "Products" not in destinations(client_for(sam))
    r = upload("p.xlsx", price_list([("P-101", "x", 1)]), user=sam)
    assert r["destination"]["kind"] == "new"  # Products isn't chosen for him
    assert r["alternatives"] == []


@pytest.mark.scenario("Can't change columns")
def test_cant_change_columns(upload, review, siraj, purchasing, sam):
    table, _ = products(purchasing, siraj)
    rights.grant(sam, table, {"view", "add"})
    r = upload("p.xlsx", price_list([("P-901", "x", 1, "fragile")], ("Code", "Name", "Price", "Notes")), user=sam)
    assert r["destination"]["table"]["name"] == "Products"
    assert r["can_add_columns"] is False
    notes = next(c for c in r["columns"] if c["header"] == "Notes")
    assert (notes["maps_to"], notes["adds"]) == (None, False)  # skipped
    r = review(r["upload_id"], {"columns": [{"position": 4, "add": True}]}, user=sam)
    assert r["blocked"] == "You can't change the columns of Products."


@pytest.mark.scenario("Can't create tables")
def test_cant_create_tables(upload, siraj, purchasing, sam):
    r = upload("s.xlsx", files.xlsx({"Suppliers": files.suppliers(5)}), user=sam)
    assert r["new_table_modules"] == []
    assert r["blocked"] == "You can't create tables in Purchasing."


@pytest.mark.scenario("Edit but not add")
def test_edit_but_not_add(upload, siraj, purchasing, sam):
    table, _ = products(purchasing, siraj)
    rights.grant(sam, table, {"view", "edit"})
    r = upload("p.xlsx", price_list([("P-101", "x", 1)]), user=sam)
    assert [m["label"] for m in r["modes"]] == ["Update matching rows"]


@pytest.mark.scenario("No right to edit")
def test_no_right_to_edit(upload, siraj, purchasing, sam):
    table, _ = products(purchasing, siraj)
    rights.grant(sam, table, {"view", "add"})
    r = upload("p.xlsx", price_list([("P-901", "x", 1)]), user=sam)
    assert [m["label"] for m in r["modes"]] == ["Add every row"]
    assert r["mode"] == "add"


@COMMITTED
@pytest.mark.scenario("I own the table I create")
def test_i_own_the_table_i_create(upload, client_for, purchasing, sam):
    rights.grant(sam, purchasing, "create_tables")
    client = client_for(sam)
    r = upload("suppliers.xlsx", files.xlsx({"Suppliers": files.suppliers(5)}), user=sam)
    imp = start_and_run(client, reviewed(client, r["upload_id"], {}), {})
    assert imp.table.owner == sam
    assert rights.can(sam, "own", imp.table)
