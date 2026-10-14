"""Into an existing table (tasks 5.1–5.4): map the columns, add or update
rows, the preview's counts, and typing a large update's count."""

import json
from decimal import Decimal

import pytest
from django.db import connections

from imports.models import Import
from tables import records, rights, schema
from tables.models import RecordChange
from tests import factories, files
from tests.jobs import run_queued_jobs
from tests.spreadsheet_import.conftest import column

COMMITTED = pytest.mark.django_db(transaction=True, databases=["default", "progress"])


def products(module, owner, rows=None, *, key=True, name="Products", extra=()):
    """Products: Code (key), Name, Price, Discount and an optional City."""
    cols = [schema.NewColumn("Code", "text", key=key), schema.NewColumn("Name", "text", display=True),
            schema.NewColumn("Price", "number"), schema.NewColumn("Discount", "number"),
            schema.NewColumn("City", "text"), *extra]
    table, created = schema.create_table(module, name, cols, owner)
    ids = {c.name: c.id for c in created}
    rows = rows if rows is not None else [(f"P-{100 + i}", f"Part {i}", 10 * i, 5, "Pune") for i in range(1, 11)]
    records.save_rows(table, [records.Add({ids["Code"]: c, ids["Name"]: n, ids["Price"]: Decimal(p),
                                           ids["Discount"]: Decimal(d), ids["City"]: city})
                              for c, n, p, d, city in rows], owner)
    return table, ids


def stored(table, ids, code, column):
    with connections["default"].cursor() as c:
        c.execute(f"SELECT c_{ids[column]} FROM t_{table.id} WHERE k_{ids['Code']} = %s", [code.lower()])
        row = c.fetchone()
        return row[0] if row else "missing"


def count(table):
    with connections["default"].cursor() as c:
        c.execute(f"SELECT count(*) FROM t_{table.id}")
        return c.fetchone()[0]


def price_list(rows, header=("Code", "Name", "Price")):
    return files.xlsx({"Prices": [list(header)] + [list(r) for r in rows]})


def reviewed(client, upload_id, choices):
    r = client.post(f"/api/uploads/{upload_id}/review", json.dumps(choices), content_type="application/json")
    assert r.status_code == 200, r.content
    return r.json()


def start_and_run(client, r, choices, *, typed=None, expect=202):
    body = {"choices": choices, "snapshot": r["preview"]["snapshot"], "typed_count": typed}
    started = client.post(f"/api/uploads/{r['upload_id']}/import", json.dumps(body), content_type="application/json")
    assert started.status_code == expect, started.content
    if expect != 202:
        return started.json()
    run_queued_jobs()
    imp = Import.objects.get(pk=started.json()["id"])
    assert imp.status == "done", imp.stopped_because
    return imp


@pytest.fixture
def setup(db, siraj, purchasing):
    return siraj, purchasing


# --- 5.1 Map the columns of an existing table ------------------------------

@pytest.mark.scenario("Columns map by name")
def test_columns_map_by_name(upload, setup):
    siraj, purchasing = setup
    vendors, ids = products(purchasing, siraj, name="Vendors", extra=[schema.NewColumn("Supplier Name", "text")])
    r = upload("v.xlsx", price_list([("P-101", "x", 1, "Acme"), ("P-102", "y", 2, "Kovai"), ("P-103", "z", 3, "")],
                                     ("Code", "Name", "Price", "supplier name")))
    assert r["destination"]["table"]["name"] == "Vendors"
    supplier = column(r, "supplier name")
    assert (supplier["maps_to"], supplier["samples"], supplier["fit"]) == (ids["Supplier Name"], ["Acme", "Kovai"],
                                                                          "all 3 fit")


@pytest.mark.scenario("A name written without spaces")
def test_a_name_written_without_spaces(upload, setup):
    siraj, purchasing = setup
    table, ids = products(purchasing, siraj, extra=[schema.NewColumn("Supplier name", "text")])
    r = upload("p.xlsx", price_list([("P-101", "Acme", 1)], ("Code", "SupplierName", "Price")))
    assert column(r, "SupplierName")["maps_to"] == ids["Supplier name"]


@pytest.mark.scenario("I change a mapping")
@COMMITTED
def test_i_change_a_mapping(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj, extra=[schema.NewColumn("Supplier Name", "text")])
    client = client_for(siraj)
    r = upload("p.xlsx", price_list([("P-101", "Acme")], ("Code", "Vendor")))
    choices = {"mode": "update", "columns": [{"position": 2, "maps_to": ids["Supplier Name"]}]}
    r = reviewed(client, r["upload_id"], choices)
    assert column(r, "Vendor")["maps_to"] == ids["Supplier Name"]
    start_and_run(client, r, choices)
    assert stored(table, ids, "P-101", "Supplier Name") == "Acme"


@pytest.mark.scenario("A file column with no match")
def test_a_file_column_with_no_match(upload, setup):
    siraj, purchasing = setup
    products(purchasing, siraj)
    r = upload("p.xlsx", price_list([("P-101", "x", 1, "fragile")], ("Code", "Name", "Price", "Notes")))
    notes = column(r, "Notes")
    assert (notes["skip"], notes["maps_to"]) == (True, None)


@pytest.mark.scenario("I add a column")
@COMMITTED
def test_i_add_a_column(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    r = upload("p.xlsx", price_list([("P-101", "x", 1, "fragile"), ("P-201", "New", 2, "heavy")],
                                     ("Code", "Name", "Price", "Notes")))
    choices = {"mode": "update_and_add", "columns": [{"position": 4, "add": True}]}
    r = reviewed(client, r["upload_id"], choices)
    notes = column(r, "Notes")
    assert (notes["adds"], notes["type"], notes["type_reason"]) == (True, "text", "Text")
    start_and_run(client, r, choices)
    notes_column = table.columns.get(name="Notes")
    assert notes_column.type == "text"
    ids["Notes"] = notes_column.id
    assert (stored(table, ids, "P-101", "Notes"), stored(table, ids, "P-201", "Notes")) == ("fragile", "heavy")


@pytest.mark.scenario("A table column missing from the file")
@COMMITTED
def test_a_table_column_missing_from_the_file(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    r = upload("p.xlsx", price_list([("P-101", "Part 1", 99), ("P-300", "Spanner", 7)]))
    choices = {"mode": "update_and_add"}
    imp = start_and_run(client, reviewed(client, r["upload_id"], choices), choices)
    assert (imp.added, imp.updated) == (1, 1)
    assert stored(table, ids, "P-300", "City") is None  # added rows have no City
    assert stored(table, ids, "P-101", "City") == "Pune"  # updated rows keep theirs


# --- 5.2 Add or update rows ------------------------------------------------

@pytest.mark.scenario("Add every row")
@COMMITTED
def test_add_every_row(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    r = upload("p.xlsx", price_list([(f"P-{300 + i}", f"New {i}", i) for i in range(10)]))
    choices = {"mode": "add"}
    imp = start_and_run(client, reviewed(client, r["upload_id"], choices), choices)
    assert (imp.added, count(table)) == (10, 20)
    assert stored(table, ids, "P-101", "Price") == Decimal(10)  # the existing ones untouched


@pytest.mark.scenario("Update matching rows is chosen for me")
def test_update_matching_rows_is_chosen_for_me(upload, setup):
    siraj, purchasing = setup
    table, ids = products(purchasing, siraj)
    r = upload("price-list.xlsx", price_list([("P-101", "Part 1", 11)]))
    assert (r["mode"], r["match_column"]) == ("update", ids["Code"])
    assert [m["label"] for m in r["modes"]] == ["Add every row", "Update matching rows",
                                                "Update matching rows and add the rest"]


@pytest.mark.scenario("I change the mode")
def test_i_change_the_mode(upload, review, setup):
    siraj, purchasing = setup
    products(purchasing, siraj)
    r = upload("price-list.xlsx", price_list([("P-301", "New 1", 11), ("P-302", "New 2", 22)]))
    assert r["preview"]["counts"] == "No rows would be added or updated; all 2 would go to Rows to fix."  # they match nothing
    r = review(r["upload_id"], {"mode": "add"})
    assert r["preview"]["counts"] == "2 will be added"


@pytest.mark.scenario("Update matching rows")
@COMMITTED
def test_update_matching_rows(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    r = upload("p.xlsx", price_list([(f"P-{100 + i}", f"Part {i}", 100 + i) for i in range(1, 11)]))
    choices = {"mode": "update"}
    imp = start_and_run(client, reviewed(client, r["upload_id"], choices), choices)
    assert imp.updated == 10
    assert stored(table, ids, "P-104", "Price") == Decimal(104)
    assert stored(table, ids, "P-104", "Discount") == Decimal(5)  # its other values kept
    change = RecordChange.objects.get(table=table, kind="updated", record_id=records.match(table, ids["Code"], ["P-104"])["p-104"])
    assert list(change.changes) == [str(ids["Price"])]  # history holds only the changed price (F38)


@pytest.mark.scenario("Letter case and spaces in a key")
@pytest.mark.scenario("The stored spelling of the key stays")
@COMMITTED
def test_letter_case_and_spaces_in_a_key(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    r = upload("p.xlsx", price_list([("p-104 ", "Part 4", 44), ("P-105", "Part 5", 50)]))
    choices = {"mode": "update"}
    r = reviewed(client, r["upload_id"], choices)
    assert r["preview"]["counts"] == "1 will be updated · 1 unchanged"
    start_and_run(client, r, choices)
    assert stored(table, ids, "P-104", "Price") == Decimal(44)  # "p-104 " matched P-104 and updated it
    assert stored(table, ids, "P-104", "Code") == "P-104"  # the stored spelling stays


@pytest.mark.scenario("Update matching rows and add the rest")
@COMMITTED
def test_update_matching_rows_and_add_the_rest(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    rows = [(f"P-{100 + i}", f"Part {i}", 1000 + i) for i in range(1, 9)] + [("P-901", "A", 1), ("P-902", "B", 2)]
    choices = {"mode": "update_and_add"}
    imp = start_and_run(client, reviewed(client, upload("p.xlsx", price_list(rows))["upload_id"], choices), choices)
    assert (imp.updated, imp.added) == (8, 2)


@pytest.mark.scenario("I match on another unique column")
def test_i_match_on_another_unique_column(upload, review, setup):
    siraj, purchasing = setup
    table, ids = products(purchasing, siraj, extra=[schema.NewColumn("Barcode", "text", unique=True)])
    with connections["default"].cursor() as c:
        c.execute(f"UPDATE t_{table.id} SET c_{ids['Barcode']} = 'B-1', k_{ids['Barcode']} = 'b-1' "
                  f"WHERE k_{ids['Code']} = 'p-101'")
    r = upload("p.xlsx", price_list([("X-1", "Part 1", 77, "b-1")], ("Code", "Name", "Price", "Barcode")))
    r = review(r["upload_id"], {"mode": "update", "match_column": ids["Barcode"]})
    assert r["match_column"] == ids["Barcode"]
    assert {m["label"] for m in r["match_options"]} == {"Code", "Barcode"}
    assert r["preview"]["counts"] == "1 will be updated"  # P-101, by its Barcode; its Code is written as X-1


@pytest.mark.scenario("A table with no key column")
@pytest.mark.scenario("I choose a unique column to match on")
def test_a_table_with_no_key_column(upload, review, setup):
    siraj, purchasing = setup
    vendors, ids = products(purchasing, siraj, key=False, name="Vendors",
                            extra=[schema.NewColumn("Email", "email", unique=True)])
    r = upload("vendors.xlsx", price_list([("V-1", "Acme", 1, "a@acme.in")], ("Code", "Name", "Price", "Email")))
    assert (r["mode"], r["match_column"]) == ("add", None)
    r = review(r["upload_id"], {"mode": "update"})
    assert r["blocked"] == "Choose the column to match on."
    assert [m["label"] for m in r["match_options"]] == ["Email"]
    r = review(r["upload_id"], {"mode": "update", "match_column": ids["Email"]})
    assert r["blocked"] is None


@pytest.mark.scenario("Nothing to match on")
def test_nothing_to_match_on(upload, setup):
    siraj, purchasing = setup
    products(purchasing, siraj, key=False, name="Visits")
    r = upload("visits.xlsx", price_list([("V-1", "Acme", 1)]))
    assert [m["value"] for m in r["modes"]] == ["add"]


@pytest.mark.scenario("A blank cell keeps the value")
@COMMITTED
def test_a_blank_cell_keeps_the_value(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    r = upload("p.xlsx", price_list([("P-104", "Part 4", 44, None)], ("Code", "Name", "Price", "Discount")))
    choices = {"mode": "update"}
    start_and_run(client, reviewed(client, r["upload_id"], choices), choices)
    assert stored(table, ids, "P-104", "Discount") == Decimal(5)


@pytest.mark.scenario("A blank stays blank")
@COMMITTED
def test_a_blank_stays_blank(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj)
    client = client_for(siraj)
    r = upload("p.xlsx", price_list([("P-400", "New", 4, None)], ("Code", "Name", "Price", "City")))
    choices = {"mode": "add"}
    r = reviewed(client, r["upload_id"], choices)
    assert (r["preview"]["counts"], r["preview"]["groups"]) == ("1 will be added", [])
    start_and_run(client, r, choices)
    assert stored(table, ids, "P-400", "City") is None


@pytest.mark.scenario("Unchanged rows")
def test_unchanged_rows(upload, review, setup):
    siraj, purchasing = setup
    products(purchasing, siraj)
    rows = [(f"P-{100 + i}", f"Part {i}", 10 * i + (1 if i > 3 else 0)) for i in range(1, 11)]
    r = review(upload("p.xlsx", price_list(rows))["upload_id"], {"mode": "update"})
    assert r["preview"]["counts"] == "7 will be updated · 3 unchanged"


@pytest.mark.scenario("A key that matches nothing")
def test_a_key_that_matches_nothing(upload, review, setup):
    siraj, purchasing = setup
    products(purchasing, siraj)
    r = review(upload("p.xlsx", price_list([("P-900", "x", 1)]))["upload_id"], {"mode": "update"})
    assert r["preview"]["groups"] == ["Code: matches no row in Products (1)"]
    assert r["preview"]["fix_reasons"] == ["Code: “P-900” matches no row in Products"]


@pytest.mark.scenario("A blank key")
@pytest.mark.scenario("A blank key when adding")
@pytest.mark.parametrize("mode", ["update", "add"])
def test_a_blank_key(upload, review, setup, mode):
    siraj, purchasing = setup
    products(purchasing, siraj)
    r = review(upload("p.xlsx", price_list([(None, "x", 1), ("P-999", "y", 2)]))["upload_id"], {"mode": mode})
    assert r["preview"]["fix_reasons"][0] == "Code: is blank"


@pytest.mark.scenario("The same key twice in the file")
def test_the_same_key_twice_in_the_file(upload, review, setup):
    siraj, purchasing = setup
    products(purchasing, siraj)
    rows = [(f"P-{100 + i}", f"Part {i}", i) for i in range(1, 9)]
    rows[7] = ("P-101", "again", 9)  # sheet row 9 repeats row 2's P-101
    r = review(upload("p.xlsx", price_list(rows))["upload_id"], {"mode": "update"})
    assert r["preview"]["fix_reasons"] == ["Code: “P-101” is also in row 2"]


@pytest.mark.scenario("An existing key when adding")
def test_an_existing_key_when_adding(upload, review, setup):
    siraj, purchasing = setup
    products(purchasing, siraj)
    r = review(upload("p.xlsx", price_list([("P-101", "x", 1)]))["upload_id"], {"mode": "add"})
    assert r["preview"]["fix_reasons"] == ["Code: “P-101” already exists"]


@pytest.mark.scenario("A repeated unique value")
def test_a_repeated_unique_value(upload, review, setup):
    siraj, purchasing = setup
    vendors, ids = products(purchasing, siraj, key=False, name="Vendors",
                            extra=[schema.NewColumn("Email", "email", unique=True)])
    with connections["default"].cursor() as c:
        c.execute(f"UPDATE t_{vendors.id} SET c_{ids['Email']} = 'a@acme.in', k_{ids['Email']} = 'a@acme.in' "
                  f"WHERE id = (SELECT min(id) FROM t_{vendors.id})")
    r = upload("vendors.xlsx", price_list([("V-1", "Acme", 1, "a@acme.in")], ("Code", "Name", "Price", "Email")))
    r = review(r["upload_id"], {"mode": "add"})
    assert r["preview"]["fix_reasons"] == ["Email: “a@acme.in” already exists"]


# --- 5.3 Preview the import ------------------------------------------------

@pytest.mark.scenario("Updates can't be undone")
def test_updates_cant_be_undone(upload, review, setup):
    siraj, purchasing = setup
    products(purchasing, siraj)
    rows = [(f"P-{100 + i}", f"Part {i}", 999) for i in range(1, 9)]
    r = review(upload("p.xlsx", price_list(rows))["upload_id"], {"mode": "update"})
    assert r["preview"]["warning"] == "8 rows will be updated. Undo can't restore their old values."


@pytest.mark.scenario("No row fits an existing table")
def test_no_row_fits_an_existing_table(upload, review, setup):
    siraj, purchasing = setup
    products(purchasing, siraj)
    rows = [(f"P-{900 + i}", "x", 1) for i in range(10)]
    r = review(upload("p.xlsx", price_list(rows))["upload_id"], {"mode": "update"})
    assert r["preview"]["counts"] == "No rows would be added or updated; all 10 would go to Rows to fix."
    assert r["preview"]["button"] == "Send 10 rows to Rows to fix"


@pytest.mark.scenario("Several counts")
def test_several_counts(upload, review, setup):
    siraj, purchasing = setup
    products(purchasing, siraj, rows=[(f"P-{100 + i}", f"Part {i}", 10 * i, 5, "Pune") for i in range(1, 12)])
    rows = [(f"P-{100 + i}", f"Part {i}", 10 * i + 1) for i in range(1, 9)]  # 8 updated
    rows += [(f"P-{100 + i}", f"Part {i}", 10 * i) for i in range(9, 12)]  # 3 unchanged
    rows += [("P-901", "A", 1), ("P-902", "B", 2), (None, "C", 3)]  # 2 added, 1 doesn't fit
    r = review(upload("p.xlsx", price_list(rows))["upload_id"], {"mode": "update_and_add"})
    assert r["preview"]["counts"] == "2 will be added · 8 will be updated · 3 unchanged · 1 will go to Rows to fix"
    assert r["preview"]["button"] == "Import 10 rows"


# --- 5.4 Import the rows ---------------------------------------------------

def big_update(n):
    return [("Code", "Name", "Price")] + [(f"B-{i}", f"Part {i}", i + 1) for i in range(n)]


@pytest.mark.scenario("A large update needs typing")
@COMMITTED
def test_a_large_update_needs_typing(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj, rows=[(f"B-{i}", f"Part {i}", i, 0, "") for i in range(1200)])
    client = client_for(siraj)
    data = files.xlsx({"Prices": [list(r) for r in big_update(1200)]})
    r = reviewed(client, upload("p.xlsx", data)["upload_id"], {"mode": "update"})
    assert (r["preview"]["counts"], r["preview"]["typed_count"]) == ("1,200 will be updated", 1200)
    refused = start_and_run(client, r, {"mode": "update"}, expect=409)
    assert refused["message"] == "Type 1200 to import these rows."
    refused = start_and_run(client, r, {"mode": "update"}, typed=1100, expect=409)
    assert refused["message"] == "Type 1200 to import these rows."
    imp = start_and_run(client, r, {"mode": "update"}, typed=1200)
    assert imp.updated == 1200


@pytest.mark.scenario("A smaller update needs no typing")
@COMMITTED
def test_a_smaller_update_needs_no_typing(upload, client_for, siraj, purchasing):
    table, ids = products(purchasing, siraj, rows=[(f"B-{i}", f"Part {i}", i, 0, "") for i in range(1000)])
    client = client_for(siraj)
    data = files.xlsx({"Prices": [list(r) for r in big_update(1000)]})
    r = reviewed(client, upload("p.xlsx", data)["upload_id"], {"mode": "update"})
    assert r["preview"]["typed_count"] is None
    assert start_and_run(client, r, {"mode": "update"}).updated == 1000


@pytest.mark.technical("into an existing table, every right is the grid's: adding needs add, updating edit, a new column change columns")
def test_rights_for_an_existing_table(upload, review, setup):
    siraj, purchasing = setup
    table, ids = products(purchasing, siraj)
    sam = factories.user("sam")
    rights.grant(sam, table, {"view", "edit"})
    r = upload("p.xlsx", price_list([("P-101", "x", 1, "n")], ("Code", "Name", "Price", "Notes")), user=sam)
    assert [m["value"] for m in r["modes"]] == ["update"]
    assert r["can_add_columns"] is False
    r = review(r["upload_id"], {"mode": "update", "columns": [{"position": 4, "add": True}]}, user=sam)
    assert r["blocked"] == "You can't change the columns of Products."


TABLE_REASONS = [
    ("Required, blank", "add", [(None, "x", 1)], "Code: is blank", "Code: is blank (1)"),
    ("Key or unique, repeated in the file", "add", [("P-301", "x", 1), ("P-301", "y", 2)],
     "Code: “P-301” is also in row 2", "Code: is also in row 2 (1)"),
    ("Key or unique, already in the table", "add", [("P-101", "x", 1)],
     "Code: “P-101” already exists", "Code: already exists (1)"),
    ("Key, no match when updating", "update", [("P-900", "x", 1)],
     "Code: “P-900” matches no row in Products", "Code: matches no row in Products (1)"),
]


@pytest.mark.scenario("Each reason")
@pytest.mark.parametrize("case, mode, rows, reason, group", TABLE_REASONS, ids=[c[0] for c in TABLE_REASONS])
def test_each_table_rule_reason(upload, review, setup, case, mode, rows, reason, group):
    siraj, purchasing = setup
    products(purchasing, siraj)
    r = review(upload("p.xlsx", price_list(rows))["upload_id"], {"mode": mode})
    assert r["preview"]["fix_reasons"] == [reason]
    assert r["preview"]["groups"] == [group]


@COMMITTED
@pytest.mark.scenario("Each reason")
@pytest.mark.parametrize("case, mode, rows, reason, group", TABLE_REASONS, ids=[c[0] for c in TABLE_REASONS])
def test_each_table_rule_reason_after_the_import(upload, client_for, siraj, purchasing, case, mode, rows, reason, group):
    """The reason the preview gave is the one the waiting row keeps (VERIFY-3 D33)."""
    from tests.rows_to_fix.conftest import listing

    table, _ = products(purchasing, siraj)
    client = client_for(siraj)
    r = reviewed(client, upload("p.xlsx", price_list(rows))["upload_id"], {"mode": mode})
    start_and_run(client, r, {"mode": mode})
    if case == "Key or unique, repeated in the file":
        # its first row was added by the import, and the recheck finds it
        # ("A repeated key is checked against the table")
        reason = "Code: “P-301” already exists"
    assert [row["reason"] for row in listing(client, table)["rows"]] == [reason]

