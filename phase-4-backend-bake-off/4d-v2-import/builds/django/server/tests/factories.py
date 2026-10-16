"""Small helpers that make the fixed rows tests need."""

from accounts.models import User
from tables.models import Module, ModuleRight


def user(username="siraj", *, first_name=None, admin=False, password="pw", **profile) -> User:
    u = User.objects.create_user(
        username=username,
        password=password,
        first_name=first_name or username.capitalize(),
        is_superuser=admin,
        **profile,
    )
    return u


def module(name="Purchasing", *, creators=()) -> Module:
    m = Module.objects.create(name=name)
    for u in creators:
        ModuleRight.objects.create(user=u, module=m, create_tables=True)
    return m
