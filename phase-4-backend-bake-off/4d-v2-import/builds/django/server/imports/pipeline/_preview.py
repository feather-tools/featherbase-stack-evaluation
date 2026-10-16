"""preview: the counts, the reasons grouped, and the Import button, before
anything is saved; signed so start stores what the person saw (design §2.4)."""

from __future__ import annotations

import hashlib
import json
from collections import Counter
from dataclasses import dataclass

from django.core import signing

from imports.pipeline._check import ADD, FIX, UNCHANGED, UPDATE, RowOutcome

SALT = "featherbase.import.preview"
TYPE_ABOVE = 1_000  # updates above this many must be typed before Import starts


@dataclass(frozen=True)
class Preview:
    added: int
    updated: int
    unchanged: int
    to_fix: int
    groups: list[str]
    fix_rows: list[int]
    above_header: int = 0  # rows above the header, not imported
    empty_rows: int = 0  # empty rows among the data, not imported
    existing: bool = False  # into an existing table

    @property
    def warning(self) -> str | None:
        if not self.updated:
            return None
        rows = "1 row will be updated" if self.updated == 1 else f"{self.updated:,} rows will be updated"
        return f"{rows}. Undo can't restore their old values."

    @property
    def typed_count(self) -> int | None:
        """A large update must be typed before it starts (TYPE_ABOVE)."""
        return self.updated if self.updated > TYPE_ABOVE else None

    @property
    def left_out(self) -> str | None:
        """"Rows 1–2 above the header and 3 empty rows are not imported"."""
        parts = []
        if self.above_header == 1:
            parts.append("Row 1 above the header")
        elif self.above_header > 1:
            parts.append(f"Rows 1–{self.above_header} above the header")
        if self.empty_rows:
            parts.append(f"{self.empty_rows:,} empty {'row' if self.empty_rows == 1 else 'rows'}")
        if not parts:
            return None
        one = len(parts) == 1 and (self.above_header == 1 or self.empty_rows == 1)
        return " and ".join(parts) + (" is not imported" if one else " are not imported")

    @property
    def nothing_fits(self) -> bool:
        return self.to_fix > 0 and not (self.added or self.updated or self.unchanged)

    @property
    def counts(self) -> str:
        if self.nothing_fits and self.existing:
            return f"No rows would be added or updated; all {self.to_fix:,} would go to Rows to fix."
        if self.nothing_fits:
            return f"No rows would be added; all {self.to_fix:,} would go to Rows to fix."
        parts = []
        if self.added:
            parts.append(f"{self.added:,} will be added")
        if self.updated:
            parts.append(f"{self.updated:,} will be updated")
        if self.unchanged:
            parts.append(f"{self.unchanged:,} unchanged")
        if self.to_fix:
            parts.append(f"{self.to_fix:,} will go to Rows to fix")
        return " · ".join(parts)

    @property
    def button(self) -> str:
        if self.nothing_fits and self.existing:
            return f"Send {self.to_fix:,} rows to Rows to fix"
        if self.nothing_fits:
            return f"Create the table and send {self.to_fix:,} rows to Rows to fix"
        n = self.added + self.updated
        return f"Import {n:,} {'row' if n == 1 else 'rows'}"


def preview(rows: list[RowOutcome], *, above_header: int = 0, empty_rows: int = 0, existing: bool = False) -> Preview:
    actions = Counter(r.action for r in rows)
    groups: Counter = Counter()
    first: dict[str, tuple] = {}
    for r in rows:
        for p in r.problems:
            key = f"{p.column}: {p.reason}"
            # Value problems before table-rule problems, each in column order (V5);
            # reasons of one column in the order they first appear.
            first.setdefault(key, (p.rule, p.position, len(first)))
            groups[key] += 1
    order = sorted(first, key=first.get)
    return Preview(
        added=actions[ADD],
        updated=actions[UPDATE],
        unchanged=actions[UNCHANGED],
        to_fix=actions[FIX],
        groups=[f"{k} ({groups[k]:,})" for k in order],
        fix_rows=[r.number for r in rows if r.action == FIX],
        above_header=above_header,
        empty_rows=empty_rows,
        existing=existing,
    )


def choices_hash(choices) -> str:
    canonical = json.dumps(choices.model_dump(mode="json"), sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode()).hexdigest()


def sign(upload_id: str, choices, p: Preview, viewer, mapped: list | None = None,
         resolved: dict | None = None) -> str:
    """The viewer's settings are signed too: they decide how values are read,
    so Import reads with exactly the settings the preview used."""
    from dataclasses import asdict

    return signing.dumps(
        {
            "upload": upload_id,
            "choices": choices_hash(choices),
            "viewer": asdict(viewer),
            "counts": {"added": p.added, "updated": p.updated, "unchanged": p.unchanged, "to_fix": p.to_fix},
            "fix_rows": p.fix_rows,
            # [[column id, name]] for each existing column the preview mapped a file column into
            "mapped": mapped or [],
            # the destination, mode, match column and mappings the review resolved (D24)
            "resolved": resolved or {},
        },
        salt=SALT,
        compress=True,
    )


def unsign(token: str) -> dict:
    return signing.loads(token, salt=SALT)
