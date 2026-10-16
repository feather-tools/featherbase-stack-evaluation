import pytest
from django.test import Client

from tables import rights
from tables.models import Table
from tests import factories

pytestmark = pytest.mark.django_db


@pytest.mark.technical("the home page lists modules with the tables I can view, and where I can create tables")
def test_modules_list_only_viewable_tables():
    siraj, sam = factories.user("siraj"), factories.user("sam")
    purchasing = factories.module("Purchasing", creators=[sam])
    sales = factories.module("Sales")
    a = Table.objects.create(module=purchasing, name="Suppliers", name_key="suppliers", owner=siraj, created_by=siraj)
    Table.objects.create(module=sales, name="Orders", name_key="orders", owner=siraj, created_by=siraj)
    rights.grant(sam, a, "Viewer")
    c = Client()
    c.force_login(sam)
    data = c.get("/api/modules").json()
    assert data == [
        {"id": purchasing.id, "name": "Purchasing", "can_create_tables": True,
         "tables": [{"id": a.id, "name": "Suppliers"}]},
        {"id": sales.id, "name": "Sales", "can_create_tables": False, "tables": []},
    ]


@pytest.mark.technical("a table name taken by a racing import is reported as the existing table spells it")
def test_table_name_taken_uses_the_existing_spelling():
    from django.db import transaction

    from tables import schema

    siraj = factories.user("siraj")
    purchasing = factories.module("Purchasing")
    with transaction.atomic():
        schema.create_table(purchasing, "Race", [schema.NewColumn("Name", "text")], siraj)
    with pytest.raises(schema.TableNameTaken) as taken, transaction.atomic():
        schema.create_table(purchasing, "race ", [schema.NewColumn("Name", "text")], siraj)
    assert taken.value.message == "Purchasing already has a table called Race."
