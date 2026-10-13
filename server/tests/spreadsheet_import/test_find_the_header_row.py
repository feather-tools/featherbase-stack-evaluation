import pytest

from tests import files


@pytest.mark.scenario("Header on row 1")
def test_header_on_row_1(upload):
    rows = [["Supplier name", "Code", "City"]] + [[f"S{i}", f"C{i}", "Chennai"] for i in range(1, 13)]
    review = upload("suppliers.xlsx", files.xlsx({"Suppliers": rows}))
    assert review["header_row"] == 1
    assert [c["header"] for c in review["columns"]] == ["Supplier name", "Code", "City"]
    assert review["data_rows"] == 12
    # The first 10 rows are shown so another row can be chosen.
    first = review["first_rows"]
    assert [r["number"] for r in first] == list(range(1, 11))
    assert first[0]["cells"] == ["Supplier name", "Code", "City"]
    assert first[1]["cells"] == ["S1", "C1", "Chennai"]


@pytest.mark.scenario("Blank or repeated headers")
def test_blank_or_repeated_headers(upload):
    rows = [["Name", None, "Name"], ["a", "b", "c"]]
    review = upload("s.xlsx", files.xlsx({"S": rows}))
    assert [c["name"] for c in review["columns"]] == ["Name", "Column 2", "Name (2)"]
