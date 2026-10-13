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
