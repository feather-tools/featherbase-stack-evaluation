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


@pytest.mark.technical("a column type that can't be read yet is refused as a bad request")
def test_unavailable_types_are_refused(upload, review):
    r = upload("s.xlsx", files.xlsx({"S": [["A", "B"], ["x", "y"]]}))
    bad = review(r["upload_id"], {"columns": [{"position": 1, "type": "link"}]}, expect=422)
    assert "link" in bad["message"]
