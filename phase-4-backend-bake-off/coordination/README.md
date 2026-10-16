# Coordination: the working record of phase 4

A coordinating Claude session ran every phase 4 round from 28 September
2026: it launched builders and verifiers, decided what the owner delegated,
and accepted results only after running each build's own commands. These
files are its record, kept as written. They were made in a repository
whose root held `runs/`, `spec/` and these files, so paths inside them
(such as `runs/07/…` or `spec/CHANGELOG.md`) are relative to that old root:

- `runs/01` to `runs/08` and `spec/` are now in
  [`../4b-todo-to-tables/`](../4b-todo-to-tables/);
- `runs/v2/<stack>` is now [`../4d-v2-import/reports/`](../4d-v2-import/reports/);
- `review/import-decisions-2026-10-01.md` is now
  [`../4d-v2-import/decisions/`](../4d-v2-import/decisions/);
- `templates/V2-BUILD-PROMPT.md` is now
  [`../4d-v2-import/method/`](../4d-v2-import/method/).

| Path | What |
|---|---|
| [`DECISIONS.md`](DECISIONS.md) | Every decision, D1 to D89, with its date, who decided and why. Later ones supersede earlier ones. |
| [`LOG.md`](LOG.md) | The raw, timestamped log (IST), from the 4b builds through the four v2 Import builds. |
| [`STATE.md`](STATE.md) | The handoff snapshot of 29 September, written when the session compacted. A working note: session ids, ports, next steps. |
| [`SPEC-CONVENTIONS.md`](SPEC-CONVENTIONS.md) | The spec standard, mapped to traditional terms, with a worked example. |
| [`ROUND-CHECKLIST.md`](ROUND-CHECKLIST.md), [`VERIFY-CHECKLIST.md`](VERIFY-CHECKLIST.md) | What the coordinator and the verifiers followed each round. |
| [`templates/`](templates/) | The prompts and harness notes given to 4b builders. |
| [`drafts/`](drafts/) | Draft cross-cutting specs for change 01 (data safety, operations, security, UI). |
| [`review/`](review/) | The owner's change-07 walkthrough script and the source of the review board page. |
| [`research/`](research/) | The research briefs for the CRUD generator (change 07) and schema changes (change 08). |

The record names local files that are not in this repository: the
`previews/` build copies (ignored, about 3 GB) and, in places, the owner's
scratch folders.
