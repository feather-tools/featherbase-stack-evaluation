"""The one row-save path (design §2.6): imports and Rows to fix save rows
here, and nothing else writes records."""

from __future__ import annotations

from dataclasses import dataclass, field

from tables import _runtime_sql
from tables.models import RecordChange, Table


@dataclass(frozen=True)
class Source:
    """Who or what is saving: shown in history."""

    import_id: int | None = None


@dataclass(frozen=True)
class Add:
    values: dict[int, object]  # by column id


@dataclass(frozen=True)
class Saved:
    record_id: int
    action: str  # "added" or "updated"
    changed: bool = True


def save_rows(table: Table, drafts: list[Add], by, *, source: Source = Source()) -> list[Saved]:
    """Save drafts as records, with a history entry each. Call inside a
    transaction that holds the table's save lock."""
    columns = [c.id for c in table.columns.all()]
    ids = _runtime_sql.next_ids(table.id, len(drafts))
    rows = [(rid, *(d.values.get(cid) for cid in columns)) for rid, d in zip(ids, drafts)]
    _runtime_sql.insert_rows(table.id, columns, rows, by.id)
    RecordChange.objects.bulk_create(
        [
            RecordChange(
                table=table, record_id=rid, version=1, kind=RecordChange.Kind.ADDED, by=by,
                changes={str(cid): [None, v] for cid, v in d.values.items() if v is not None},
                source_import_id=source.import_id,
            )
            for rid, d in zip(ids, drafts)
        ],
        batch_size=500,
    )
    return [Saved(rid, "added") for rid in ids]
