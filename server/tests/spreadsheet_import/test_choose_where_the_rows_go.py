import pytest

from tests import files


@pytest.mark.scenario("Into a new table")
def test_into_a_new_table(upload, purchasing):
    review = upload("suppliers-2026.xlsx", files.xlsx({"Suppliers": files.suppliers(5)}), module=purchasing)
    assert review["destination"] == {
        "kind": "new",
        "name": "Suppliers",
        "module": {"id": purchasing.id, "name": "Purchasing"},
        "table": None,
    }
    # The modules where a new table could go instead.
    assert review["new_table_modules"] == [{"id": purchasing.id, "name": "Purchasing"}]


@pytest.mark.technical("a new table's name is the file name cleaned up")
@pytest.mark.parametrize(
    "file_name, table_name",
    [
        ("suppliers-2026.xlsx", "Suppliers"),
        ("price_list_2026_03.xlsx", "Price list"),
        ("Order book.csv", "Order book"),
        ("vendors 12.xlsx", "Vendors"),
        ("2026.xlsx", "2026"),
        ("  stock--levels  .xlsx", "Stock levels"),
    ],
)
def test_new_table_name_from_the_file(file_name, table_name):
    from imports.pipeline.destination import table_name_from_file

    assert table_name_from_file(file_name) == table_name
