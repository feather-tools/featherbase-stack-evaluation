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


TITLED = [["Supplier list 2026"], [], ["Supplier name", "Code", "City"],
          ["Acme", "SUP-001", "Chennai"], ["Kovai", "SUP-002", "Coimbatore"], ["Ravi", "SUP-003", "Pune"]]


@pytest.mark.scenario("A title above the header")
def test_a_title_above_the_header(upload):
    r = upload("s.xlsx", files.xlsx({"S": TITLED}))
    assert r["header_row"] == 3
    assert [c["name"] for c in r["columns"]] == ["Supplier name", "Code", "City"]
    assert r["data_rows"] == 3


@pytest.mark.scenario("I pick another row")
def test_i_pick_another_row(upload, review):
    r = upload("s.xlsx", files.xlsx({"S": TITLED}))
    r = review(r["upload_id"], {"header_row": 4})
    assert r["header_row"] == 4
    assert [c["name"] for c in r["columns"]] == ["Acme", "SUP-001", "Chennai"]
    assert r["data_rows"] == 2  # rows 1 to 3 aren't imported, nor is the header
    assert r["preview"]["counts"] == "2 will be added"


@pytest.mark.scenario("No header row")
def test_no_header_row(upload, review):
    rows = [["Acme", "SUP-001"], ["Kovai", "SUP-002"]]
    r = upload("s.xlsx", files.xlsx({"S": rows}))
    r = review(r["upload_id"], {"no_header": True})
    assert r["header_row"] is None
    assert [c["name"] for c in r["columns"]] == ["Column 1", "Column 2"]
    assert r["data_rows"] == 2
    assert r["columns"][0]["samples"] == ["Acme", "Kovai"]
