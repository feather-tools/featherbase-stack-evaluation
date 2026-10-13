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


@pytest.mark.technical("started from a module where I can't create tables, the new table goes where I can")
def test_a_new_table_goes_where_i_can_create_tables(upload, purchasing):
    from tables import rights
    from tests import factories

    asha = factories.user("asha")
    rights.grant(asha, purchasing, "create_tables")
    sales = factories.module("Sales")
    review = upload("suppliers.xlsx", files.xlsx({"Suppliers": files.suppliers(5)}), user=asha, module=sales)
    assert review["destination"]["module"] == {"id": purchasing.id, "name": "Purchasing"}
    assert review["new_table_modules"] == [{"id": purchasing.id, "name": "Purchasing"}]
    assert review["blocked"] is None


@pytest.mark.technical("someone who can't create tables anywhere is told so on the review, not at the last step")
def test_no_right_to_create_tables_is_shown_on_the_review(upload, purchasing):
    from tests import factories

    sam = factories.user("sam")
    review = upload("suppliers.xlsx", files.xlsx({"Suppliers": files.suppliers(5)}), user=sam)
    assert review["new_table_modules"] == []
    assert review["blocked"] == "You can't create tables in Purchasing."


@pytest.mark.technical("a taken name is found on the review, spelt as the existing table spells it")
def test_a_taken_name_is_found_on_the_review(upload, review, purchasing, siraj):
    from tables.models import Table

    Table.objects.create(module=purchasing, name="Race", name_key="race", owner=siraj, created_by=siraj)
    r = upload("suppliers.xlsx", files.xlsx({"Suppliers": files.suppliers(5)}))
    r = review(r["upload_id"], {"new_table_name": "race "})
    assert r["blocked"] == "Purchasing already has a table called Race."
