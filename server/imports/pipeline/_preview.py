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


@dataclass(frozen=True)
class Preview:
    added: int
    updated: int
    unchanged: int
    to_fix: int
    groups: list[str]
    fix_rows: list[int]

    @property
    def counts(self) -> str:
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
        n = self.added + self.updated
        return f"Import {n:,} {'row' if n == 1 else 'rows'}"


def preview(rows: list[RowOutcome]) -> Preview:
    actions = Counter(r.action for r in rows)
    groups: Counter = Counter()
    order: list[str] = []
    for r in rows:
        for p in r.problems:
            key = f"{p.column}: {p.reason}"
            if key not in groups:
                order.append(key)
            groups[key] += 1
    return Preview(
        added=actions[ADD],
        updated=actions[UPDATE],
        unchanged=actions[UNCHANGED],
        to_fix=actions[FIX],
        groups=[f"{k} ({groups[k]:,})" for k in order],
        fix_rows=[r.number for r in rows if r.action == FIX],
    )


def choices_hash(choices) -> str:
    canonical = json.dumps(choices.model_dump(mode="json"), sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode()).hexdigest()


def sign(upload_id: str, choices, p: Preview, viewer) -> str:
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
        },
        salt=SALT,
        compress=True,
    )


def unsign(token: str) -> dict:
    return signing.loads(token, salt=SALT)
