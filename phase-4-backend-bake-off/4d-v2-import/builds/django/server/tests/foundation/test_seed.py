import pytest
from django.core.management import call_command

from accounts.models import User
from tables import rights
from tables.models import Module

pytestmark = pytest.mark.django_db


@pytest.mark.technical("seed: the demo users and modules exist, and seeding twice changes nothing")
def test_seed_is_idempotent():
    call_command("seed")
    call_command("seed")
    assert sorted(User.objects.values_list("username", flat=True)) == ["asha", "ravi", "sam", "siraj"]
    siraj = User.objects.get(username="siraj")
    assert siraj.is_superuser and siraj.first_name == "Siraj"
    assert siraj.check_password("featherbase")
    assert sorted(Module.objects.values_list("name", flat=True)) == ["Purchasing", "Sales"]
    asha = User.objects.get(username="asha")
    assert rights.can(asha, "create_tables", Module.objects.get(name="Purchasing"))
    assert not rights.can(User.objects.get(username="sam"), "create_tables", Module.objects.get(name="Purchasing"))


@pytest.mark.technical("add_user: adds a user from the command line")
def test_add_user():
    call_command("add_user", "meena", "--name", "Meena", "--password", "pw")
    assert User.objects.get(username="meena").check_password("pw")
