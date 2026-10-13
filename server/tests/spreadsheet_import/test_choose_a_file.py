import pytest

from tests import files


@pytest.mark.scenario("A workbook with one sheet")
def test_a_workbook_with_one_sheet(upload):
    review = upload("suppliers.xlsx", files.xlsx({"Suppliers": files.suppliers(40)}))
    assert [s["name"] for s in review["sheets"]] == ["Suppliers"]
    assert review["sheet"] == "Suppliers"
    assert review["file_name"] == "suppliers.xlsx"
    # One sheet: no sheet to choose, so the wizard goes straight to the header row.
    assert review["first_step"] == "header_row"
    assert review["sheets"][0] == {"name": "Suppliers", "hidden": False, "rows": 41}
