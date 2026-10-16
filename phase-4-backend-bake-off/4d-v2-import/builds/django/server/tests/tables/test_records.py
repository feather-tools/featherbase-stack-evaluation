"""The one row-save path: adds and updates, their history, and the rules
that know a row's action (slice 5)."""

from decimal import Decimal

import pytest
from django.db import connection

from tables import records, schema
from tables.models import RecordChange
from tests import factories

pytestmark = pytest.mark.django_db


@pytest.fixture
def products(db):
    siraj = factories.user("siraj", admin=True)
    m = factories.module("Purchasing")
    table, cols = schema.create_table(m, "Products", [
        schema.NewColumn("Code", "text", key=True), schema.NewColumn("Name", "text", display=True),
        schema.NewColumn("Price", "number"), schema.NewColumn("Barcode", "text", unique=True),
    ], siraj)
    code, name, price, barcode = [c.id for c in cols]
    saved = records.save_rows(table, [records.Add({code: c, name: n, price: Decimal(p), barcode: b})
                                      for c, n, p, b in [("P-101", "Bolt", 10, "B1"), ("P-104", "Nut", 4, "B4")]],
                              siraj)
    return siraj, table, (code, name, price, barcode), [s.record_id for s in saved]


def stored(table, rid, cid):
    with connection.cursor() as c:
        c.execute(f"SELECT c_{cid}, version FROM t_{table.id} WHERE id = %s", [rid])
        return c.fetchone()


@pytest.mark.technical("an update writes only the values it changes, bumps the version, and keeps only those in history")
def test_an_update_writes_what_changed(products):
    siraj, table, (code, name, price, barcode), (bolt, nut) = products
    saved = records.save_rows(table, [records.Update(nut, {name: "Nut", price: Decimal(5)})], siraj,
                              source=records.Source(import_id=7))
    assert [(s.record_id, s.action, s.changed) for s in saved] == [(nut, "updated", True)]
    assert stored(table, nut, price) == (Decimal(5), 2)
    change = RecordChange.objects.get(table=table, record_id=nut, kind="updated")
    assert change.changes == {str(price): ["4", "5"]}  # only the price changed
    assert (change.version, change.source_import_id) == (2, 7)


@pytest.mark.technical("an update that changes nothing writes nothing and counts as unchanged")
def test_an_unchanged_update_writes_nothing(products):
    siraj, table, (code, name, price, barcode), (bolt, nut) = products
    saved = records.save_rows(table, [records.Update(nut, {name: "Nut", price: Decimal("4.0")})], siraj)
    assert [(s.action, s.changed) for s in saved] == [("updated", False)]
    assert stored(table, nut, price)[1] == 1
    assert not RecordChange.objects.filter(table=table, record_id=nut, kind="updated").exists()


@pytest.mark.technical("records are matched on a key or unique column by the one key rule")
def test_match(products):
    siraj, table, (code, name, price, barcode), (bolt, nut) = products
    assert records.match(table, code, ["p-104 ", "P-101", "P-900", "P104"]) == {"p-104": nut, "p-101": bolt}
    assert records.match(table, barcode, ["b1"]) == {"b1": bolt}


@pytest.mark.technical("the rules know the row's action: an update's blank keeps the stored value; a unique value clashes only with other records")
def test_rules_know_the_action(products):
    siraj, table, (code, name, price, barcode), (bolt, nut) = products
    rules = records.TableRules.for_table(table)
    problems = rules.check([
        (2, {code: "P-104", barcode: "B4"}, set(), "update", nut),  # its own barcode: fine
        (3, {code: "P-101", barcode: "B4"}, set(), "update", bolt),  # another record's barcode
        (4, {code: "P-200", barcode: "B4"}, set(), "add", None),
        (5, {code: None}, set(), "update", None),
    ])
    assert [[p.reason for p in row] for row in problems] == [
        [], ["already exists"], ["already exists"], ["is blank"]]
