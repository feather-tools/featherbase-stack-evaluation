import pytest
from django.core import signing

from tests import files


@pytest.mark.scenario("Everything fits")
def test_everything_fits(upload):
    r = upload("suppliers.xlsx", files.xlsx({"Suppliers": files.suppliers(40)}))
    preview = r["preview"]
    assert preview["counts"] == "40 will be added"
    assert preview["button"] == "Import 40 rows"
    assert preview["groups"] == []


@pytest.mark.technical("the preview carries a signed snapshot of its counts and the rows it sends to fix")
def test_the_preview_is_signed(upload, review):
    rows = files.suppliers(10)
    rows[3][2] = "n/a"
    r = upload("suppliers.xlsx", files.xlsx({"Suppliers": rows}))
    snapshot = signing.loads(r["preview"]["snapshot"], salt="featherbase.import.preview")
    assert snapshot["upload"] == r["upload_id"]
    assert snapshot["counts"] == {"added": 9, "updated": 0, "unchanged": 0, "to_fix": 1}
    assert snapshot["fix_rows"] == [4]
    # A different choice gives a different choices hash.
    r2 = review(r["upload_id"], {"columns": [{"position": 3, "type": "text"}]})
    snapshot2 = signing.loads(r2["preview"]["snapshot"], salt="featherbase.import.preview")
    assert snapshot2["choices"] != snapshot["choices"]
    assert snapshot2["counts"]["to_fix"] == 0


@pytest.mark.technical("until Rows to fix exists (slice 4), rows that don't fit block Import instead of being dropped")
def test_rows_that_dont_fit_block_import_until_rows_to_fix(upload, client_for, siraj):
    import json

    from imports.models import Import

    rows = files.suppliers(40)
    rows[17][2] = "n/a"
    rows[31][2] = "n/a"
    r = upload("misfit.xlsx", files.xlsx({"Suppliers": rows}))
    assert r["blocked"] == "2 rows don't fit yet; fix them in the file first."
    body = {"choices": {}, "snapshot": r["preview"]["snapshot"]}
    started = client_for(siraj).post(f"/api/uploads/{r['upload_id']}/import", json.dumps(body),
                                     content_type="application/json")
    assert started.status_code == 409
    assert started.json() == {"message": "2 rows don't fit yet; fix them in the file first."}
    assert not Import.objects.exists()

    one = files.suppliers(20)
    one[2][2] = "n/a"
    r = upload("misfit.xlsx", files.xlsx({"Suppliers": one}))
    assert r["blocked"] == "1 row doesn't fit yet; fix it in the file first."


from tests.spreadsheet_import.conftest import column  # noqa: E402


def with_problems():
    rows = [["Supplier name", "Code", "Rating"]] + [[f"Supplier {i}", f"SUP-{i:03}", (i % 5) + 1] for i in range(1, 41)]
    rows[10][2] = rows[20][2] = "n/a"
    rows[30][0] = None
    return rows


@pytest.mark.scenario("Rows that will need fixing")
def test_rows_that_will_need_fixing(upload, review):
    r = upload("s.xlsx", files.xlsx({"Suppliers": with_problems()}))
    r = review(r["upload_id"], {"columns": [{"position": 1, "required": True}]})
    assert r["preview"]["counts"] == "37 will be added · 3 will go to Rows to fix"
    assert r["preview"]["groups"] == ["Rating: isn't a whole number (2)", "Supplier name: is blank (1)"]


def sheet_with(above: int, empty_among: list[int], *, title=True):
    """A title (or nothing) above the header, then data with empty rows among it."""
    rows = [["Supplier list"]] + [[]] * (above - 1) if above else []
    rows.append(["Supplier name", "Code"])
    for i in range(1, 11):
        rows.append([f"Supplier {i}", f"SUP-{i}"])
    for at in sorted(empty_among, reverse=True):
        rows.insert(above + 1 + at, [])
    return files.xlsx({"S": rows})


@pytest.mark.scenario("Rows left out")
def test_rows_left_out(upload):
    r = upload("s.xlsx", sheet_with(2, [3, 5, 7]))
    assert r["header_row"] == 3
    assert r["preview"]["left_out"] == "Rows 1–2 above the header and 3 empty rows are not imported"


LEFT_OUT = [
    (1, [], "Row 1 above the header is not imported"),
    (0, [2, 4, 6], "3 empty rows are not imported"),
    (0, [2], "1 empty row is not imported"),
    (2, [4], "Rows 1–2 above the header and 1 empty row are not imported"),
]


@pytest.mark.scenario("Each left-out case")
@pytest.mark.parametrize("above, empty, wording", LEFT_OUT)
def test_each_left_out_case(upload, above, empty, wording):
    r = upload("s.xlsx", sheet_with(above, empty))
    assert r["preview"]["left_out"] == wording


@pytest.mark.technical("nothing is left out when the header is row 1 and no row is empty; trailing empty rows don't count")
def test_nothing_left_out(upload):
    r = upload("s.xlsx", sheet_with(0, []))
    assert r["preview"]["left_out"] is None


@pytest.mark.scenario("No row fits a new table")
def test_no_row_fits_a_new_table(upload, review):
    rows = [["Supplier name", "Rating"]] + [[f"Supplier {i}", "n/a"] for i in range(1, 41)]
    r = upload("s.xlsx", files.xlsx({"S": rows}))
    r = review(r["upload_id"], {"columns": [{"position": 2, "type": "whole_number"}]})
    assert r["preview"]["counts"] == "No rows would be added; all 40 would go to Rows to fix."
    assert r["preview"]["button"] == "Create the table and send 40 rows to Rows to fix"


@pytest.mark.scenario("I cancel")
@pytest.mark.django_db(transaction=True, databases=["default", "progress"])
def test_i_cancel(upload, review, client_for, siraj, purchasing):
    from django.db import connections

    from imports.models import Import
    from tables import schema
    from tables.models import Table

    suppliers, cols = schema.create_table(purchasing, "Old suppliers", [schema.NewColumn("Name", "text")], siraj)
    with connections["default"].cursor() as c:
        c.execute(f"SELECT last_value, is_called FROM t_{suppliers.id}_id_seq")
        before = c.fetchone()
    r = upload("s.xlsx", files.xlsx({"Suppliers": with_problems()}))
    for choices in ({}, {"columns": [{"position": 1, "required": True}]}, {"new_table_name": "Vendors"}):
        review(r["upload_id"], choices)  # each change previews again; then I cancel
    assert not Import.objects.exists()
    assert list(Table.objects.values_list("name", flat=True)) == ["Old suppliers"]
    with connections["default"].cursor() as c:
        c.execute("SELECT count(*) FROM pg_tables WHERE tablename ~ '^t_[0-9]+$'")
        assert c.fetchone()[0] == 1
        c.execute(f"SELECT last_value, is_called FROM t_{suppliers.id}_id_seq")
        assert c.fetchone() == before  # its next record number is untouched
