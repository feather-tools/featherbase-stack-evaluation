"""Choose where the rows go: a new table named from the file, or an existing
table that matches the file's columns."""

from __future__ import annotations

import re
from dataclasses import dataclass

from featherbase.errors import NotFound
from tables import rights
from tables.models import Module, Table


from tables.schema import NAME_LIMIT  # noqa: E402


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
    alternatives: tuple[Table, ...] = ()  # existing tables matching the file, best first
    import_into: Table | None = None  # the table that already has the new name, when I can view it


def choose(*, file_name: str, started_from: Module | None, user, new_name: str | None,
           module_id: int | None, headers: list[str] = (), kind: str | None = None,
           table_id: int | None = None) -> Destination:
    """An existing table when at least half the file's columns match one I
    can add to or edit, unless I choose a new table; a new table otherwise,
    in the module I chose, else the one I started from when I can create
    tables there, else the first where I can."""
    alternatives = tuple(ranked(headers, file_name, started_from, user)) if headers else ()
    if kind == "existing" and table_id is not None:
        table = importable_tables(user).filter(pk=table_id).select_related("module").first()
        if table is None:
            raise NotFound()
        return Destination("existing", table.name, table.module, table, alternatives)
    if kind is None and alternatives:
        best = alternatives[0]
        return Destination("existing", best.name, best.module, best, alternatives)
    module = Module.objects.filter(pk=module_id).first() if module_id is not None else None
    if module is None:
        creatable = creatable_modules(user)
        if started_from is not None and (started_from in creatable or not creatable):
            module = started_from
        else:
            module = creatable[0] if creatable else Module.objects.order_by("name").first()
    name = (new_name or "").strip() or table_name_from_file(file_name)
    new = Destination("new", name, module, None, alternatives)
    taken = taken_by(new)
    if taken is not None and rights.can(user, "view", taken):
        new = Destination("new", name, module, None, alternatives, import_into=taken)
    return new


def importable_tables(user):
    """Tables I can import into: those I can add records to or edit (V1, 18a)."""
    return (rights.tables_where(user, "add") | rights.tables_where(user, "edit")).distinct()


def ranked(headers: list[str], file_name: str, started_from: Module | None, user) -> list[Table]:
    """Tables at least half of whose file columns match a column name (letter
    case and spaces ignored), by how many match, then how close the table's
    name is to the file's, then tables in the module I started from, then by
    name (decision 9)."""
    from difflib import SequenceMatcher

    from tables.keys import normalise_key

    wanted = [normalise_key(h) for h in headers]
    stem = table_name_from_file(file_name).casefold()
    scored = []
    for table in importable_tables(user).select_related("module").prefetch_related("columns"):
        keys = {c.name_key for c in table.columns.all()}
        matches = sum(1 for w in wanted if w in keys)
        if matches == 0 or 2 * matches < len(wanted):
            continue
        closeness = SequenceMatcher(None, table.name.casefold(), stem).ratio()
        same_module = started_from is not None and table.module_id == started_from.pk
        scored.append(((-matches, -closeness, not same_module, table.name.casefold(), table.pk), table))
    return [t for _, t in sorted(scored, key=lambda pair: pair[0])]


def search(user, text: str) -> list[Table]:
    """Every table whose name contains the text, that I can import into, from every module."""
    return list(importable_tables(user).filter(name__icontains=text.strip()).select_related("module")
                .order_by("name", "pk"))


def creatable_modules(user) -> list[Module]:
    return [m for m in Module.objects.order_by("name") if rights.can(user, "create_tables", m)]


# Importing into an existing table is task 5 (Q18).
NOT_YET_EXISTING = "Importing into an existing table isn't available yet; choose A new table."


def rights_problem(dest: Destination, user) -> str | None:
    """What the choices would do that the user can't do by hand."""
    if dest.kind == "new" and not rights.can(user, "create_tables", dest.module):
        return f"You can't create tables in {dest.module.name}."
    if dest.kind == "existing":
        return NOT_YET_EXISTING
    return None


def taken_by(dest: Destination) -> Table | None:
    """The live table that already has the new table's name in its module."""
    from tables.keys import normalise_key

    if dest.kind != "new":
        return None
    return Table.objects.filter(module=dest.module, name_key=normalise_key(dest.name), trashed_at__isnull=True).first()


def name_problem(dest: Destination) -> str | None:
    if dest.kind != "new":
        return None
    if len(dest.name) > NAME_LIMIT:
        return f"The table name “{dest.name}” is longer than {NAME_LIMIT} characters. Rename it."
    existing = taken_by(dest)
    if existing is not None:
        return f"{dest.module.name} already has a table called {existing.name}."
    return None
