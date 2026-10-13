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
