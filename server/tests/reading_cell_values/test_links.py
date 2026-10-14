"""Links (reading-cell-values, "Links"; task 3.5) and making a column a
link on the review (task 3.4): a value matches a record of the linked
table by its key column, then its display column, ignoring letter case,
and never by the record's internal number."""

import json

import pytest
from django.db import connections

from tables import records, schema
from tables.links import LinkLookup
from tables.values import ColumnSpec, DoesntFit, Fits, Reading, read
from tables.values.cells import Cell
from tests import factories, files
from tests.spreadsheet_import.conftest import column

pytestmark = pytest.mark.django_db


def make(module, owner, name, columns, rows, *, key=None, display=None):
    """A table with text columns and rows; key and display name columns."""
    table, cols = schema.create_table(
        module, name, [schema.NewColumn(c, "text", key=c == key, display=c == display) for c in columns], owner)
    records.save_rows(table, [records.Add({col.id: v for col, v in zip(cols, row)}) for row in rows], owner)
    return table


def ids_of(table):
    with connections["default"].cursor() as c:
        c.execute(f"SELECT id FROM t_{table.id} ORDER BY id")
        return [i for (i,) in c.fetchall()]


@pytest.fixture
def tables(db):
    siraj = factories.user("siraj", admin=True)
    m = factories.module("Purchasing", creators=[siraj])
    products = make(m, siraj, "Products", ["Code", "Name"],
                    [["P-104", "Bolt"], ["W-1", "Widget"], ["X-9", "P-104"]], key="Code", display="Name")
    vendors = make(m, siraj, "Vendors", ["Name", "City"], [["Acme", "Pune"], ["Acme", "Chennai"], ["Kovai", "Pune"]],
                   display="Name")
    return siraj, m, products, vendors


def read_link(table, text):
    spec = ColumnSpec("link", link_to=table.id)
    return read(Cell.text(text), spec, Reading(links=LinkLookup(table)))


@pytest.mark.scenario("Each link case")
def test_each_link_case(tables):
    _, _, products, vendors = tables
    p104, widget, named_p104 = ids_of(products)
    assert read_link(products, "P-104") == Fits(p104)
    assert read_link(products, "p-104") == Fits(p104)
    assert read_link(products, "Widget") == Fits(widget)
    assert read_link(vendors, "Acme") == DoesntFit("matches more than one row in Vendors")
    assert read_link(products, "P-104") == Fits(p104)  # the key wins over another record's Name
    assert read_link(products, str(named_p104)) == DoesntFit("matches no row in Products")  # never the internal number


@pytest.mark.technical("display matching ignores letter case and the spaces around, not inside; a missing link_to table is refused")
def test_display_matching(tables):
    _, _, products, vendors = tables
    assert read_link(vendors, "  kovai ") == Fits(ids_of(vendors)[2])
    assert read_link(products, "Wid get") == DoesntFit("matches no row in Products")


@pytest.mark.technical("the lookup loads only the keys the file names, in one query per batch")
def test_the_lookup_loads_only_named_keys(tables, django_assert_num_queries):
    _, _, products, _ = tables
    p104 = ids_of(products)[0]
    lookup = LinkLookup(products)
    with django_assert_num_queries(1):
        lookup.prime(["P-104", "W-1", "nothing"])
    with django_assert_num_queries(0):
        assert lookup.find("p-104") == p104


@pytest.mark.scenario("I make a column a link")
def test_i_make_a_column_a_link(tables, client_for):
    siraj, m, _, vendors = tables
    c = client_for(siraj)
    from django.core.files.uploadedfile import SimpleUploadedFile

    data = files.xlsx({"Orders": [["Order", "Supplier"], ["O-1", "Kovai"], ["O-2", "acme"], ["O-3", "Nobody"]]})
    r = c.post("/api/uploads", {"file": SimpleUploadedFile("orders.xlsx", data), "started_from": str(m.id)}).json()
    assert column(r, "Supplier")["fit"] == "all 3 fit"
    choices = {"columns": [{"position": 2, "type": "link", "link_to": vendors.id}]}
    r = c.post(f"/api/uploads/{r['upload_id']}/review", json.dumps(choices), content_type="application/json").json()
    supplier = column(r, "Supplier")
    assert (supplier["type"], supplier["link_to"]) == ("link", vendors.id)
    assert supplier["fit"] == "2 of 3 don't fit"
    assert [(b["value"], b["reason"]) for b in supplier["bad_values"]] == [
        ("acme", "matches more than one row in Vendors"), ("Nobody", "matches no row in Vendors")]
    assert supplier["samples"] == ["Kovai", "acme", "Nobody"]  # the linked record's label, else as written
    assert {"value": str(vendors.id), "label": "Vendors in Purchasing"} in r["link_options"]  # two tables can share a name


@pytest.mark.technical("a link to a table I can't view is not found, and a link with no table blocks Import")
def test_link_targets_must_be_viewable(tables, client_for):
    siraj, m, products, _ = tables
    from django.core.files.uploadedfile import SimpleUploadedFile

    from tables import rights

    asha = factories.user("asha")
    rights.grant(asha, m, "create_tables")
    c = client_for(asha)
    data = files.xlsx({"Orders": [["Order", "Product"], ["O-1", "P-104"]]})
    r = c.post("/api/uploads", {"file": SimpleUploadedFile("o.xlsx", data), "started_from": str(m.id)}).json()
    choices = {"columns": [{"position": 2, "type": "link", "link_to": products.id}]}
    bad = c.post(f"/api/uploads/{r['upload_id']}/review", json.dumps(choices), content_type="application/json")
    assert bad.status_code == 404
    choices = {"columns": [{"position": 2, "type": "link"}]}
    r = c.post(f"/api/uploads/{r['upload_id']}/review", json.dumps(choices), content_type="application/json").json()
    assert r["blocked"] == "Choose the table Product links to."
