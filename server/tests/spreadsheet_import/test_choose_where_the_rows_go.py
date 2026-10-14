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
        "import_into": None,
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


def make_table(module, name, columns, owner):
    from tables import schema

    table, _ = schema.create_table(module, name, [schema.NewColumn(c, "text") for c in columns], owner)
    return table


PRICES = files.xlsx({"Prices": [["Code", "Name", "Price"], ["P-101", "Bolt", "12"], ["P-102", "Nut", "5"]]})


@pytest.mark.scenario("I rename the new table")
def test_i_rename_the_new_table(upload, review):
    r = upload("suppliers.xlsx", files.xlsx({"Suppliers": files.suppliers(5)}))
    r = review(r["upload_id"], {"new_table_name": "Vendors"})
    assert (r["destination"]["kind"], r["destination"]["name"]) == ("new", "Vendors")


@pytest.mark.scenario("I choose another module")
def test_i_choose_another_module(upload, review):
    from tests import factories

    sales = factories.module("Sales")
    r = upload("suppliers.xlsx", files.xlsx({"Suppliers": files.suppliers(5)}))
    r = review(r["upload_id"], {"module_id": sales.id})
    assert r["destination"]["module"] == {"id": sales.id, "name": "Sales"}


@pytest.mark.scenario("An existing table is chosen")
def test_an_existing_table_is_chosen(upload, purchasing, siraj):
    products = make_table(purchasing, "Products", ["Code", "Name", "Price"], siraj)
    make_table(purchasing, "Suppliers", ["Supplier name", "City"], siraj)
    r = upload("price-list.xlsx", PRICES)
    assert r["destination"]["kind"] == "existing"
    assert r["destination"]["table"] == {"id": products.id, "name": "Products", "module": "Purchasing"}


@pytest.mark.technical("a table matching fewer than half the file's columns isn't chosen")
def test_half_the_columns_must_match(upload, purchasing, siraj):
    make_table(purchasing, "Parts", ["Code", "Weight", "Colour"], siraj)
    r = upload("price-list.xlsx", PRICES)
    assert r["destination"]["kind"] == "new"
    make_table(purchasing, "Items", ["code", "NAME"], siraj)  # 2 of 3, ignoring letter case
    r = upload("price-list.xlsx", PRICES)
    assert r["destination"]["table"]["name"] == "Items"


@pytest.mark.scenario("I choose a new table instead")
def test_i_choose_a_new_table_instead(upload, review, purchasing, siraj):
    make_table(purchasing, "Products", ["Code", "Name", "Price"], siraj)
    r = upload("price-list.xlsx", PRICES)
    r = review(r["upload_id"], {"destination": "new"})
    assert (r["destination"]["kind"], r["destination"]["name"]) == ("new", "Price list")


@pytest.mark.scenario("The same module ranks first")
def test_the_same_module_ranks_first(upload, purchasing, siraj):
    from tests import factories

    sales = factories.module("Sales")
    in_sales = make_table(sales, "Products", ["Code", "Name", "Price"], siraj)
    in_purchasing = make_table(purchasing, "Products", ["Code", "Name", "Price"], siraj)
    r = upload("price-list.xlsx", PRICES, module=purchasing)
    assert r["destination"]["table"]["id"] == in_purchasing.id
    assert [t["id"] for t in r["alternatives"]] == [in_purchasing.id, in_sales.id]


@pytest.mark.technical("matching tables rank by columns matched, then by how close their name is to the file's")
def test_ranking_by_columns_then_name(upload, purchasing, siraj):
    make_table(purchasing, "Stock", ["Code", "Name"], siraj)
    best = make_table(purchasing, "Inventory", ["Code", "Name", "Price"], siraj)
    close = make_table(purchasing, "Price lists", ["Code", "Name", "Price"], siraj)
    r = upload("price-list.xlsx", PRICES)
    assert [t["name"] for t in r["alternatives"]] == ["Price lists", "Inventory", "Stock"]
    assert r["destination"]["table"]["id"] == close.id != best.id


@pytest.mark.scenario("I search for a table")
def test_i_search_for_a_table(client_for, purchasing, siraj):
    from tables import rights
    from tests import factories

    sales = factories.module("Sales")
    asha = factories.user("asha")
    spares = make_table(purchasing, "Spare parts", ["Code"], siraj)
    car_spares = make_table(sales, "Car spares", ["Code"], siraj)
    viewed = make_table(sales, "Spares archive", ["Code"], siraj)
    make_table(sales, "Orders", ["Code"], siraj)
    rights.grant(asha, spares, {"view", "add"})
    rights.grant(asha, car_spares, {"view", "edit"})
    rights.grant(asha, viewed, "Viewer")
    found = client_for(asha).get("/api/destinations", {"q": "spare"}).json()
    assert found == [{"id": car_spares.id, "name": "Car spares", "module": "Sales"},
                     {"id": spares.id, "name": "Spare parts", "module": "Purchasing"}]


@pytest.mark.scenario("The name is taken")
def test_the_name_is_taken(upload, review, purchasing, siraj):
    from tables import rights
    from tests import factories

    suppliers = make_table(purchasing, "Suppliers", ["Supplier name", "City"], siraj)
    r = upload("suppliers.xlsx", files.xlsx({"Suppliers": files.suppliers(5)}))
    r = review(r["upload_id"], {"new_table_name": "Suppliers"})
    assert r["blocked"] == "Purchasing already has a table called Suppliers."
    assert r["destination"]["import_into"] == {"id": suppliers.id, "name": "Suppliers", "module": "Purchasing"}
    # Only someone who can view it is offered "Import into Suppliers" (V13).
    asha = factories.user("asha")
    rights.grant(asha, purchasing, "create_tables")
    r = upload("suppliers.xlsx", files.xlsx({"Suppliers": files.suppliers(5)}), user=asha)
    r = review(r["upload_id"], {"new_table_name": "Suppliers"}, user=asha)
    assert r["blocked"] == "Purchasing already has a table called Suppliers."
    assert r["destination"]["import_into"] is None


@pytest.mark.technical("an existing table must be one I can add to or edit; others are not found")
def test_an_existing_table_needs_a_right(upload, review, purchasing, siraj):
    from tables import rights
    from tests import factories

    asha = factories.user("asha")
    rights.grant(asha, purchasing, "create_tables")
    products = make_table(purchasing, "Products", ["Code", "Name", "Price"], siraj)
    r = upload("price-list.xlsx", PRICES, user=asha)
    assert r["destination"]["kind"] == "new"  # not offered: Asha can't add to or edit it
    review(r["upload_id"], {"destination": "existing", "table_id": products.id}, user=asha, expect=404)


@pytest.mark.technical("a destination problem (a taken or too long name) is given apart, so Next can wait for it")
def test_a_destination_problem_stops_next(upload, review, purchasing, siraj):
    make_table(purchasing, "Suppliers", ["Supplier name"], siraj)
    r = upload("suppliers.xlsx", files.xlsx({"Suppliers": files.suppliers(5)}))
    assert r["destination_problem"] == "Purchasing already has a table called Suppliers."
    r = review(r["upload_id"], {"new_table_name": "Vendors"})
    assert r["destination_problem"] is None
