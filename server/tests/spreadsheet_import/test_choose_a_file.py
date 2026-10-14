import io

import pytest

from tests import files
from tests.spreadsheet_import.conftest import column


@pytest.mark.scenario("A workbook with one sheet")
def test_a_workbook_with_one_sheet(upload):
    review = upload("suppliers.xlsx", files.xlsx({"Suppliers": files.suppliers(40)}))
    assert [s["name"] for s in review["sheets"]] == ["Suppliers"]
    assert review["sheet"] == "Suppliers"
    assert review["file_name"] == "suppliers.xlsx"
    # One sheet: no sheet to choose, so the wizard goes straight to the header row.
    assert review["first_step"] == "header_row"
    assert review["sheets"][0] == {"name": "Suppliers", "hidden": False, "rows": 41}


@pytest.mark.scenario("An .xls file, where .xls isn't read")
def test_an_xls_file_where_xls_isnt_read(upload):
    r = upload("suppliers.xls", files.xls(files.suppliers(10)), expect=422)
    assert r == {"message": "suppliers.xls is in the old Excel format. Open it in Excel, save it as .xlsx, "
                            "and upload that."}


@pytest.mark.scenario("A password-protected workbook")
def test_a_password_protected_workbook(upload):
    data = files.encrypted(files.xlsx({"Suppliers": files.suppliers(5)}))
    r = upload("suppliers.xlsx", data, expect=422)
    assert r == {"message": "This workbook is password-protected. Remove the password in Excel and upload it again."}


@pytest.mark.scenario("Not a spreadsheet")
def test_not_a_spreadsheet(upload):
    r = upload("photo.jpg", files.JPEG, expect=422)
    assert r == {"message": "This file isn't a spreadsheet. Upload an .xlsx or .csv file."}


@pytest.mark.technical("the old format is told by the file's content, not its name")
def test_an_xls_file_with_another_name(upload):
    r = upload("suppliers.xlsx", files.xls(files.suppliers(3)), expect=422)
    assert r["message"].startswith("suppliers.xlsx is in the old Excel format.")


def _codes(n=40):
    rows = files.suppliers(n)
    for i, row in enumerate(rows[1:], start=1):
        row[1] = f"{41 + i:05d}"  # 00042, 00043, ...
    return rows


@pytest.mark.scenario("A .csv file")
def test_a_csv_file(upload):
    from imports import spreadsheet

    as_xlsx = upload("suppliers.xlsx", files.xlsx({"Suppliers": _codes()}))
    data = files.csv_bytes(_codes())
    r = upload("suppliers.csv", data)
    assert r["first_step"] == "header_row"
    assert [c["name"] for c in r["columns"]] == [c["name"] for c in as_xlsx["columns"]]
    workbook = spreadsheet.open_workbook(io.BytesIO(data), "suppliers.csv")
    cells = [c for row in workbook.rows(workbook.default_sheet) for c in row.cells if not c.is_blank]
    assert {c.kind for c in cells} == {"text"}  # every value is read as text
    code = column(r, "Code")
    assert code["type"] == "text"
    assert code["stored_samples"] == ["00042", "00043", "00044"]


@pytest.mark.technical("CSV encodings: UTF-8 with or without a BOM, UTF-16 by its BOM, else Windows-1252 (Q1)")
@pytest.mark.parametrize("encoding, bom", [("utf-8", False), ("utf-8", True), ("utf-16", False), ("cp1252", False)])
def test_csv_encodings(upload, encoding, bom):
    rows = [["Name", "City"], ["Café Noir", "Chennai"], ["Zoë", "Pune"]]
    r = upload("c.csv", files.csv_bytes(rows, encoding=encoding, bom=bom))
    assert [c["name"] for c in r["columns"]] == ["Name", "City"]
    assert column(r, "Name")["samples"] == ["Café Noir", "Zoë"]


@pytest.mark.technical("the five bytes Windows-1252 leaves undefined are read as Latin-1, never replaced (Q1)")
def test_csv_undefined_cp1252_bytes(upload):
    data = "Name,Note\r\nA,caf\xe9\r\n".encode("cp1252") + b"B,x\x81y\r\n"
    r = upload("c.csv", data)
    assert column(r, "Note")["samples"] == ["café", "x\x81y"]


@pytest.mark.technical("CSV separators: comma, semicolon or tab, worked out from the file (Q1)")
@pytest.mark.parametrize("delimiter", [",", ";", "\t"])
def test_csv_separators(upload, delimiter):
    rows = [["Name", "Price", "City"], ["Acme", "1,200.50", "Chennai"], ["Kovai", "850", "Coimbatore"]]
    r = upload("c.csv", files.csv_bytes(rows, delimiter=delimiter))
    assert [c["name"] for c in r["columns"]] == ["Name", "Price", "City"]
    assert column(r, "Price")["stored_samples"] == ["1200.50", "850"]
    assert column(r, "City")["samples"] == ["Chennai", "Coimbatore"]


@pytest.mark.technical("a quoted CSV value keeps its separators and line breaks; empty lines are dropped")
def test_csv_quoted_values(upload):
    data = b'Name,Address\r\n"Acme, Ltd","12 Main road\nChennai"\r\n\r\nKovai,Coimbatore\r\n'
    r = upload("c.csv", data)
    assert column(r, "Name")["samples"] == ["Acme, Ltd", "Kovai"]
    assert r["data_rows"] == 2


@pytest.mark.technical("a CSV value holding a NUL doesn't fit; it never stops the file being read")
def test_csv_nul(upload):
    r = upload("c.csv", b"Name,Code\r\nAcme,A\x00B\r\nKovai,K1\r\n")
    code = column(r, "Code")
    assert code["bad_values"][0]["reason"] == "has a character that can't be stored"


@pytest.mark.technical("a binary file is not a spreadsheet, and a CSV with nothing in it is empty")
def test_csv_binary_and_empty(upload):
    assert upload("data.bin", bytes(range(256)) * 16, expect=422)["message"] == (
        "This file isn't a spreadsheet. Upload an .xlsx or .csv file.")
    assert upload("blank.csv", b"\r\n , \r\n\r\n", expect=422)["message"] == (
        "blank.csv is empty. Upload an .xlsx or .csv file with rows in it.")


def _several_sheets():
    return files.xlsx({"Read me": [["Notes for the buyer"], ["Updated weekly"]],
                       "Suppliers": files.suppliers(10),
                       "Archive": files.suppliers(3)}, hidden=("Archive",))


@pytest.mark.scenario("Several sheets")
def test_several_sheets(upload):
    r = upload("suppliers.xlsx", _several_sheets())
    assert r["first_step"] == "sheet"
    assert r["sheet"] == "Suppliers"
    assert r["sheets"] == [{"name": "Read me", "hidden": False, "rows": 2},
                           {"name": "Suppliers", "hidden": False, "rows": 11},
                           {"name": "Archive", "hidden": True, "rows": 4}]


@pytest.mark.scenario("Only a one-column sheet")
def test_only_a_one_column_sheet(upload):
    notes = [["Notes"], ["Call Acme"], ["Pay Kovai"]]
    r = upload("notes.xlsx", files.xlsx({"Empty": [], "Notes": notes, "Old": [["A", "B"], [1, 2]]}, hidden=("Old",)))
    assert r["sheet"] == "Notes"
    assert [c["name"] for c in r["columns"]] == ["Notes"]
    assert r["data_rows"] == 2


@pytest.mark.scenario("I choose another sheet")
def test_i_choose_another_sheet(upload, review):
    r = upload("suppliers.xlsx", _several_sheets())
    r = review(r["upload_id"], {"sheet": "Archive"})
    assert r["sheet"] == "Archive"
    assert r["data_rows"] == 3
    assert column(r, "Name")["samples"] == ["Supplier 1", "Supplier 2", "Supplier 3"]


@pytest.mark.scenario("A file over 50 MB")
def test_a_file_over_50_mb(client_for, siraj, purchasing):
    from django.core.files.uploadedfile import SimpleUploadedFile

    from imports.models import Upload

    big = SimpleUploadedFile("big.xlsx", b"PK" + b"\0" * (60 * 1024 * 1024))
    r = client_for(siraj).post("/api/uploads", {"file": big, "started_from": str(purchasing.id)})
    assert r.status_code == 413
    assert r.json() == {"message": "This file is larger than 50 MB."}
    assert not Upload.objects.exists()
