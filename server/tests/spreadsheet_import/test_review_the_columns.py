import pytest

from tests import files


@pytest.mark.scenario("Samples and counts")
def test_samples_and_counts(upload):
    rows = files.suppliers(40)
    rows[17][2] = "n/a"  # row 18 of the sheet
    r = upload("suppliers.xlsx", files.xlsx({"Suppliers": rows}))
    got = {c["header"]: (c["type_label"], c["samples"], c["fit"]) for c in r["columns"]}
    assert got == {
        "Name": ("Text", ["Supplier 1", "Supplier 2", "Supplier 3"], "all 40 fit"),
        "Code": ("Text", ["SUP-001", "SUP-002", "SUP-003"], "all 40 fit"),
        "Rating": ("Whole number", ["2", "3", "4"], "1 of 40 don't fit"),
        "Active": ("Yes/No", ["Yes", "Yes", "No"], "all 40 fit"),
        "Since": ("Date", ["18/01/2020", "04/02/2020", "21/02/2020"], "all 40 fit"),
    }


@pytest.mark.scenario("Two columns with one name")
def test_two_columns_with_one_name(upload, review):
    from tests.spreadsheet_import.conftest import column, note

    r = upload("s.xlsx", files.xlsx({"S": [["Supplier name", "Code"], ["Acme", "C1"]]}))
    r = review(r["upload_id"], {"columns": [{"position": 1, "name": "Code"}]})
    renamed = column(r, "Supplier name")
    assert renamed["name"] == "Code (2)"
    assert note(renamed, "name")["text"] == "Saved as “Code (2)”: another column is called Code."
    assert r["blocked"] is None


@pytest.mark.scenario("A column name that is too long")
def test_a_column_name_that_is_too_long(upload):
    long = "N" * 101
    r = upload("s.xlsx", files.xlsx({"S": [[long, "Code"], ["Acme", "C1"]]}))
    assert r["blocked"] == f"The column name “{long}” is longer than 100 characters. Rename it."


@pytest.mark.technical("a column type that doesn't exist is refused as a bad request")
def test_unknown_types_are_refused(upload, review):
    r = upload("s.xlsx", files.xlsx({"S": [["A", "B"], ["x", "y"]]}))
    bad = review(r["upload_id"], {"columns": [{"position": 1, "type": "photo"}]}, expect=422)
    assert bad["message"].startswith("The request isn't valid: choices.columns.0.type")



from tests.spreadsheet_import.conftest import column, note  # noqa: E402
from tests.spreadsheet_import.test_import_the_rows import COMMITTED, start  # noqa: E402


def suppliers_sheet(n=40):
    """Supplier name, Code, City, Notes, Rating."""
    cities = ["Chennai", "Mumbai", "Pune", "Delhi", "Kochi", "Madurai"]
    rows = [["Supplier name", "Code", "City", "Notes", "Rating"]]
    for i in range(1, n + 1):
        rows.append([f"Supplier {i}", f"SUP-{i:03}", cities[i % 6], f"note {i}", (i % 5) + 1])
    return rows


@pytest.mark.scenario("Samples as they will be stored")
def test_samples_as_they_will_be_stored(upload, review):
    r = upload("p.xlsx", files.xlsx({"S": [["Phone", "Other"], ["044-2345 6789", "a"], ["12", "b"]]}))
    r = review(r["upload_id"], {"columns": [{"position": 1, "type": "phone"}]})
    assert column(r, "Phone")["samples"] == ["+91 44 2345 6789", "12"]


@pytest.mark.scenario("See which values don't fit")
def test_see_which_values_dont_fit(upload):
    rows = files.suppliers(40)
    rows[16][2] = "n/a"  # sheet row 17
    rows[30][2] = "n/a"  # sheet row 31
    r = upload("suppliers.xlsx", files.xlsx({"Suppliers": rows}))
    rating = column(r, "Rating")
    assert rating["fit"] == "2 of 40 don't fit"
    assert [f"Row {b['row']}: {b['value']}" for b in rating["bad_values"]] == ["Row 17: n/a", "Row 31: n/a"]


@pytest.mark.scenario("I change a type")
def test_i_change_a_type(upload, review):
    rows = files.suppliers(40)
    rows[16][2] = "n/a"
    r = upload("suppliers.xlsx", files.xlsx({"Suppliers": rows}))
    r = review(r["upload_id"], {"columns": [{"position": 3, "type": "text"}]})
    assert column(r, "Rating")["fit"] == "all 40 fit"


@pytest.mark.scenario("I make a column required")
def test_i_make_a_column_required(upload, review):
    rows = suppliers_sheet()
    rows[5][0] = rows[6][0] = None
    r = upload("s.xlsx", files.xlsx({"Suppliers": rows}))
    r = review(r["upload_id"], {"columns": [{"position": 1, "required": True}]})
    name = column(r, "Supplier name")
    assert note(name, "required") == {"key": "required", "text": "2 blank in a required column", "action": None}
    assert r["preview"]["groups"] == ["Supplier name: is blank (2)"]


@pytest.mark.scenario("I make a column the key")
def test_i_make_a_column_the_key(upload, review):
    rows = suppliers_sheet()
    rows[7][1] = "SUP-007"  # sheet row 8
    rows[19][1] = "sup-007 "  # sheet row 20: the same key, ignoring letter case and spaces
    r = upload("s.xlsx", files.xlsx({"Suppliers": rows}))
    r = review(r["upload_id"], {"key_column": 2})
    code = column(r, "Code")
    assert r["key_column"] == 2
    assert note(code, "key") == {"key": "key", "text": "1 repeated key", "action": None}
    assert r["preview"]["groups"] == ["Code: is also in row 8 (1)"]


@pytest.mark.technical("the key column is required; a unique column refuses a value repeated in the file")
def test_key_and_unique_rules(upload, review):
    rows = suppliers_sheet()
    rows[3][1] = None
    rows[4][3] = rows[5][3] = "Same note"
    r = upload("s.xlsx", files.xlsx({"Suppliers": rows}))
    r = review(r["upload_id"], {"key_column": 2, "columns": [{"position": 4, "unique": True}]})
    assert r["preview"]["groups"] == ["Code: is blank (1)", "Notes: is also in row 5 (1)"]
    assert note(column(r, "Notes"), "unique")["text"] == "1 repeated value"


@pytest.mark.technical("a row's value problems come before its table-rule problems, each in column order (V5)")
def test_value_problems_come_first(upload, review):
    rows = suppliers_sheet(20)
    rows[3][0] = None
    rows[3][4] = "n/a"
    r = upload("s.xlsx", files.xlsx({"Suppliers": rows}))
    r = review(r["upload_id"], {"columns": [{"position": 1, "required": True}]})
    assert r["preview"]["groups"] == ["Rating: isn't a whole number (1)", "Supplier name: is blank (1)"]


@pytest.mark.scenario("The display column is chosen")
def test_the_display_column_is_chosen(upload, review):
    r = upload("s.xlsx", files.xlsx({"Suppliers": [["Code", "Supplier name", "City"], ["SUP-1", "Acme", "Pune"]]}))
    assert r["display_column"] == 1  # the first Text column, while there's no key
    r = review(r["upload_id"], {"key_column": 1})
    assert r["display_column"] == 2  # Name: the first Text column that isn't the key


@pytest.mark.scenario("The display column is chosen")
@COMMITTED
def test_records_show_as_their_display_column(upload, client_for, siraj):
    choices = {"key_column": 2}
    _, page = _import(upload, client_for(siraj), suppliers_sheet(5), choices)
    assert [r["label"] for r in page["rows"]] == ["Supplier 1", "Supplier 2", "Supplier 3", "Supplier 4", "Supplier 5"]


@pytest.mark.scenario("I choose another display column")
@COMMITTED
def test_i_choose_another_display_column(upload, client_for, siraj):
    choices = {"key_column": 2, "display_column": 3}
    imp, page = _import(upload, client_for(siraj), suppliers_sheet(5), choices)
    assert imp.table.display_column.name == "City"
    assert page["rows"][0]["label"] == "Mumbai"


@pytest.mark.scenario("I rename a column")
@COMMITTED
def test_i_rename_a_column(upload, client_for, siraj):
    imp, page = _import(upload, client_for(siraj), suppliers_sheet(5), {"columns": [{"position": 1, "name": "Name"}]})
    assert [c["name"] for c in page["columns"]][0] == "Name"


@pytest.mark.scenario("I skip a column")
@COMMITTED
def test_i_skip_a_column(upload, client_for, siraj):
    imp, page = _import(upload, client_for(siraj), suppliers_sheet(5), {"columns": [{"position": 4, "skip": True}]})
    assert [c["name"] for c in page["columns"]] == ["Supplier name", "Code", "City", "Rating"]
    assert all("note" not in cell for row in page["rows"] for cell in row["cells"])


@pytest.mark.technical("the key and unique columns are saved as such, with a unique index on their key rule")
@COMMITTED
def test_key_columns_are_saved(upload, client_for, siraj):
    from django.db import IntegrityError, connections, transaction

    imp, _ = _import(upload, client_for(siraj), suppliers_sheet(5), {"key_column": 2})
    code = imp.table.columns.get(name="Code")
    assert imp.table.key_column_id == code.id and code.required
    with connections["default"].cursor() as c:
        c.execute(f"SELECT k_{code.id} FROM t_{imp.table_id} ORDER BY id")
        assert [k for (k,) in c.fetchall()] == ["sup-001", "sup-002", "sup-003", "sup-004", "sup-005"]
        with pytest.raises(IntegrityError), transaction.atomic():
            c.execute(f"INSERT INTO t_{imp.table_id} (created_by, updated_by, k_{code.id}) VALUES (1, 1, 'sup-001')")


def _import(upload, client, rows, choices):
    import json

    from imports.models import Import
    from tests.jobs import run_queued_jobs

    r = upload("s.xlsx", files.xlsx({"Suppliers": rows}))
    r = client.post(f"/api/uploads/{r['upload_id']}/review", json.dumps(choices), content_type="application/json").json()
    assert r["blocked"] is None, r["blocked"]
    started = start(client, r, choices)
    run_queued_jobs()
    imp = Import.objects.select_related("table").get(pk=started["id"])
    assert imp.status == "done", imp.stopped_because
    return imp, client.get(f"/api/tables/{imp.table_id}/rows").json()
