"""Modules and tables: listing, the read-only table view."""

from __future__ import annotations

from ninja import Router, Schema

from featherbase.errors import ERRORS
from tables import rights
from tables.models import Module, Table

router = Router(tags=["tables"])


class TableRef(Schema):
    id: int
    name: str


class ModuleOut(Schema):
    id: int
    name: str
    can_create_tables: bool
    tables: list[TableRef]


@router.get("/modules", response={200: list[ModuleOut], **ERRORS})
def list_modules(request):
    user = request.user
    viewable = Table.objects.where(user, "view")
    by_module: dict[int, list[TableRef]] = {}
    for t in viewable.order_by("name"):
        by_module.setdefault(t.module_id, []).append(TableRef(id=t.id, name=t.name))
    return [
        ModuleOut(
            id=m.id,
            name=m.name,
            can_create_tables=rights.can(user, "create_tables", m),
            tables=by_module.get(m.id, []),
        )
        for m in Module.objects.order_by("name")
    ]
