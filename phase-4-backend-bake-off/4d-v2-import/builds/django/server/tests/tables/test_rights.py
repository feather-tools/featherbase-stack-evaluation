import pytest

from tables import rights
from tables.models import Table, TableRight
from tests import factories

pytestmark = pytest.mark.django_db


def _table(module, owner, name="Products"):
    return Table.objects.create(module=module, name=name, name_key=name.lower(), owner=owner, created_by=owner)


@pytest.mark.technical("rights: each table right is held only when granted; presets set several")
def test_table_rights_and_presets():
    siraj, sam = factories.user("siraj"), factories.user("sam")
    m = factories.module()
    products = _table(m, siraj)
    assert not rights.can(sam, "view", products)
    rights.grant(sam, products, "Viewer")
    assert rights.can(sam, "view", products) and not rights.can(sam, "add", products)
    rights.grant(sam, products, {"add"})
    assert rights.can(sam, "add", products) and not rights.can(sam, "edit", products)
    rights.grant(sam, products, "Editor")
    assert rights.can(sam, "edit", products) and not rights.can(sam, "change_columns", products)
    assert set(TableRight.objects.filter(user=sam).values_list("table", flat=True)) == {products.id}


@pytest.mark.technical("rights: an admin holds every right; Django's has_perm answers object rights")
def test_admin_and_has_perm():
    admin, sam = factories.user("siraj", admin=True), factories.user("sam")
    m = factories.module()
    products = _table(m, admin)
    assert rights.can(admin, "own", products)
    assert rights.can(admin, "create_tables", m)
    rights.grant(sam, products, {"view", "edit"})
    assert sam.has_perm("tables.edit_records", products)
    assert not sam.has_perm("tables.add_records", products)
    assert not sam.has_perm("tables.create_tables", m)


@pytest.mark.technical("rights: module right to create tables; tables listed by right")
def test_module_right_and_listing():
    siraj, sam = factories.user("siraj"), factories.user("sam")
    purchasing = factories.module("Purchasing", creators=[sam])
    sales = factories.module("Sales")
    assert rights.can(sam, "create_tables", purchasing)
    assert not rights.can(sam, "create_tables", sales)
    a, b = _table(purchasing, siraj, "A"), _table(sales, siraj, "B")
    rights.grant(sam, a, {"view", "add"})
    rights.grant(sam, b, {"view"})
    assert list(Table.objects.where(sam, "add")) == [a]
    assert set(Table.objects.where(sam, "view")) == {a, b}


@pytest.mark.technical("rights: a trashed table answers no right except to admins and owners")
def test_trashed_tables_hold_no_rights():
    from django.utils import timezone

    siraj, sam = factories.user("siraj"), factories.user("sam")
    products = _table(factories.module(), siraj)
    rights.grant(sam, products, "Editor")
    products.trashed_at = timezone.now()
    products.save()
    assert not rights.can(sam, "view", products)
    assert list(Table.objects.where(sam, "view")) == []


@pytest.mark.technical("rights: require answers 404 when the table can't be viewed, 403 when a right is missing")
def test_require():
    from featherbase.errors import Denied, NotFound

    siraj, sam = factories.user("siraj"), factories.user("sam")
    products = _table(factories.module(), siraj)
    with pytest.raises(NotFound):
        rights.require(sam, "add", products)
    rights.grant(sam, products, "Viewer")
    with pytest.raises(Denied):
        rights.require(sam, "add", products)
