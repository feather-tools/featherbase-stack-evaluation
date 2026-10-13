"""Choose where the rows go: a new table named from the file, or an existing
table that matches the file's columns."""

from __future__ import annotations

import re
from dataclasses import dataclass

from tables import rights
from tables.models import Module, Table


NAME_LIMIT = 100


def table_name_from_file(file_name: str) -> str:
    """The file name without its extension, dashes and underscores as
    spaces, trailing years and numbers dropped, with a capital first letter."""
    stem = re.sub(r"\.[A-Za-z0-9]{1,5}$", "", file_name.strip())
    words = re.sub(r"[-_\s]+", " ", stem).strip().split(" ")
    while len(words) > 1 and words[-1].isdigit():
        words.pop()
    name = " ".join(w for w in words if w) or stem
    name = name[:1].upper() + name[1:]
    return name[:NAME_LIMIT].rstrip()


@dataclass(frozen=True)
class Destination:
    kind: str  # "new" or "existing"
    name: str
    module: Module
    table: Table | None


def choose(*, file_name: str, started_from: Module | None, user, new_name: str | None,
           module_id: int | None) -> Destination:
    """The module I chose, else the one I started from when I can create
    tables there, else the first where I can."""
    module = Module.objects.filter(pk=module_id).first() if module_id is not None else None
    if module is None:
        creatable = creatable_modules(user)
        if started_from is not None and (started_from in creatable or not creatable):
            module = started_from
        else:
            module = creatable[0] if creatable else Module.objects.order_by("name").first()
    return Destination("new", (new_name or "").strip() or table_name_from_file(file_name), module, None)


def creatable_modules(user) -> list[Module]:
    return [m for m in Module.objects.order_by("name") if rights.can(user, "create_tables", m)]


def rights_problem(dest: Destination, user) -> str | None:
    """What the choices would do that the user can't do by hand."""
    if dest.kind == "new" and not rights.can(user, "create_tables", dest.module):
        return f"You can't create tables in {dest.module.name}."
    return None


def taken_by(dest: Destination) -> Table | None:
    """The live table that already has the new table's name in its module."""
    from tables.keys import normalise_key

    if dest.kind != "new":
        return None
    return Table.objects.filter(module=dest.module, name_key=normalise_key(dest.name), trashed_at__isnull=True).first()


def name_problem(dest: Destination) -> str | None:
    if len(dest.name) > NAME_LIMIT:
        return f"The table name “{dest.name}” is longer than {NAME_LIMIT} characters. Rename it."
    existing = taken_by(dest)
    if existing is not None:
        return f"{dest.module.name} already has a table called {existing.name}."
    return None
