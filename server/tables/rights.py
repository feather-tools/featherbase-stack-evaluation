"""Who may do what (design §2.5, decision V1).

Per table: view, add, edit, change_columns, own. Per module: create_tables.
The app admin (Django's is_superuser) holds every right. Viewer, Editor,
Owner and Admin are presets.

Callers use can / require / holders / Table.objects.where. The same answers
are available through Django's own `user.has_perm("tables.<perm>", obj)`,
because RightsBackend is an authentication backend.
"""

from __future__ import annotations

from typing import Iterable, Literal

from django.db.models import Q, QuerySet

from featherbase.errors import Denied, NotFound

TableRightName = Literal["view", "add", "edit", "change_columns", "own"]
TABLE_RIGHTS: tuple[str, ...] = ("view", "add", "edit", "change_columns", "own")

PRESETS: dict[str, set[str]] = {
    "Viewer": {"view"},
    "Editor": {"view", "add", "edit"},
    "Owner": set(TABLE_RIGHTS),
}

# Django permission names (has_perm) mapped to our rights.
_PERMS = {
    "tables.view_records": "view",
    "tables.add_records": "add",
    "tables.edit_records": "edit",
    "tables.change_columns": "change_columns",
    "tables.own_table": "own",
    "tables.create_tables": "create_tables",
}


def _cache(user) -> dict:
    cache = getattr(user, "_featherbase_rights", None)
    if cache is None:
        cache = {}
        user._featherbase_rights = cache
    return cache


def _table_rights(user, table) -> set[str]:
    from tables.models import TableRight

    key = ("table", table.pk)
    cache = _cache(user)
    if key not in cache:
        row = TableRight.objects.filter(user=user, table_id=table.pk).first()
        cache[key] = {r for r in TABLE_RIGHTS if row and getattr(row, r)}
    return cache[key]


def can(user, right: str, target) -> bool:
    """Does `user` hold `right` on `target` (a Table, or a Module for create_tables)?"""
    from tables.models import Module, Table

    if user is None or not user.is_authenticated or not user.is_active:
        return False
    if isinstance(target, Module):
        if right != "create_tables":
            raise ValueError(f"{right} isn't a module right")
        if user.is_superuser:
            return True
        key = ("module", target.pk)
        cache = _cache(user)
        if key not in cache:
            cache[key] = target.rights.filter(user=user, create_tables=True).exists()
        return cache[key]
    if not isinstance(target, Table):
        raise TypeError(f"rights apply to tables and modules, not {type(target).__name__}")
    if right not in TABLE_RIGHTS:
        raise ValueError(f"{right} isn't a table right")
    if target.trashed_at is not None:
        # A table in the trash is hidden; only restoring it ("own") remains.
        return right == "own" and (user.is_superuser or "own" in _table_rights(user, target))
    if user.is_superuser:
        return True
    return right in _table_rights(user, target)


def require(user, right: str, target) -> None:
    """Raise NotFound when the table can't be viewed at all, Denied when the right is missing."""
    from tables.models import Table

    if can(user, right, target):
        return
    if isinstance(target, Table) and not can(user, "view", target):
        raise NotFound()
    raise Denied()


def grant(user, target, rights: str | Iterable[str]) -> None:
    """Add rights (a preset name or a set of rights) to what `user` holds on `target`."""
    from tables.models import Module, ModuleRight, TableRight

    if isinstance(target, Module):
        ModuleRight.objects.update_or_create(user=user, module=target, defaults={"create_tables": True})
    else:
        names = PRESETS[rights] if isinstance(rights, str) else set(rights)
        unknown = names - set(TABLE_RIGHTS)
        if unknown:
            raise ValueError(f"unknown rights: {sorted(unknown)}")
        row, _ = TableRight.objects.get_or_create(user=user, table=target)
        for name in names:
            setattr(row, name, True)
        row.save()
    _cache(user).clear()


def tables_where(user, right: str) -> QuerySet:
    """Tables (not in the trash) on which `user` holds `right`."""
    from tables.models import Table

    live = Table.objects.filter(trashed_at__isnull=True)
    if user.is_superuser:
        return live
    if right not in TABLE_RIGHTS:
        raise ValueError(f"{right} isn't a table right")
    return live.filter(Q(**{"rights__user": user, f"rights__{right}": True})).distinct()


class RightsBackend:
    """Django authentication backend answering object-level has_perm."""

    def authenticate(self, request, **credentials):
        return None

    def has_perm(self, user_obj, perm, obj=None):
        right = _PERMS.get(perm)
        if right is None or obj is None:
            return False
        return can(user_obj, right, obj)
