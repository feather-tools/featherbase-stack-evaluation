# Canonical spec — approved clarifications

Baseline: `a32c359` on `benchmark/todo-stacks`. Every stack starts from this
folder; each entry is owner-approved (D35).

## S1 — 01: titles must be storable Unicode text (2026-09-28)

Found in: Adonis 01 verification (NUL → 500 leaking SQL; lone surrogate
stored as U+FFFD while the reply echoed the input).
Change: `01-basic-todos/specs/basic-todos/spec.md` — titles must be valid
Unicode with no NUL; otherwise a client error with no internal details and
nothing saved; a success reports the title exactly as stored. New scenario
"Reject a title that is not storable text".
