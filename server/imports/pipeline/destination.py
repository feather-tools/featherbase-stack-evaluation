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
    module = started_from
    if module_id is not None:
        module = Module.objects.filter(pk=module_id).first() or module
    if module is None:
        module = Module.objects.order_by("name").first()
    return Destination("new", (new_name or "").strip() or table_name_from_file(file_name), module, None)


def creatable_modules(user) -> list[Module]:
    return [m for m in Module.objects.order_by("name") if rights.can(user, "create_tables", m)]


def name_problem(name: str) -> str | None:
    if len(name) > NAME_LIMIT:
        return f"The table name “{name}” is longer than {NAME_LIMIT} characters. Rename it."
    return None
