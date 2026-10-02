# Progress

Dated log, times in IST.

## 2026-10-02: phase 1 (design), 11:10–11:33 (about 25 minutes)

- 11:10–11:15: read the brief, the whole spec (proposal, data model, research,
  tasks, the three specs), the prototype and the owner's decisions; read the
  earlier Adonis build's verification reports for the traps (phones as Whole
  number, precision and underflow, rounding of text whole numbers, percent
  100× too small, milliseconds, rows dropped on large imports, the preview
  using record ids).
- 11:15–11:25: read the AdonisJS 7 docs (llms.txt, installation and kits,
  Inertia, Lucid, Bouncer, Drive, file uploads, Queues, Transmit, locks,
  testing, v6-to-v7). Probes outside the repository:
  - SheetJS on an openpyxl-written workbook: percent, currency, dates with ms,
    formulas, errors, hidden sheets, .xls, CSV with a BOM, an encrypted
    workbook, a JPEG, and 50,000 rows;
  - the React starter kit on Postgres with `@adonisjs/queue`'s database
    adapter: a thrown error, and a SIGKILLed worker;
  - body-parser type detection, the Lucid schema generator and the `data`
    schema, and `vine.helpers`.
  
  The probe database `fb2_adonis_t_probe` was dropped.
- 11:25–11:33: wrote design.md, FRAMEWORK-USAGE.md and docs/spec-questions.md
  (Q1–Q17).

## 2026-10-02: design review folded in, 12:19–12:23 (about 5 minutes)

- Folded the review's 12 required changes into design.md (commit 9144529):
  - autocommit run markers;
  - the stalled-import sweep;
  - DDL at the end of the run, with one lock order;
  - exact "<n> more rows";
  - persisted rechecks;
  - the editor-under-reload rules;
  - `draftRevision`;
  - `looksLike`;
  - named lock modes;
  - links `ON DELETE RESTRICT`;
  - a bounded web process;
  - one `normalizeKey`;
  - per-row-action rights;
  - server-built upload keys.
- Spec questions recorded as decided (D85); Q18 proposed.

## 2026-10-02: slice 1, a clean workbook becomes a table, 12:23–13:15 (about 50 minutes)

- 12:23–12:38: the scaffold.
  - React kit copied in; Postgres, Bouncer, Drive, cache and queue configured;
    SheetJS vendored.
  - Migrations; a throwaway test database per run.
  - Commit f5717cc.
- 12:26–12:38: Values (1.4, 1.5), test-first. Tests and code were written in one
  pass, so the first run was green. Three rules were broken on purpose to see
  red: 7 tests failed, and the code was restored. Commit 4ec9c73.
- 12:38–13:00: the vertical slice (1.1–1.3, 1.6–1.8).
  - Browser scenario tests first, seen red (no page yet).
  - Then TableCatalog, RecordStore, the Importer (planner, review, start), the
    runner and job, controllers, routes, the wizard, the import page and the
    table view.
  - Two reds fixed:
    - a test-state reset bug (`testUtils.db().truncate()` returns a teardown);
    - a test heading matcher that also matched the previous page.
- 13:00–13:10:
  - the "Try it" in a real browser (the in-app browser pane);
  - the 50,000-row measurement;
  - an axe scan of every screen in light and dark (one fix: `lang` on `<html>`);
  - lint and typecheck clean;
  - README.

**Measurement [R10].** A 50,000 × 8 workbook, in the web process:

| Step | Time |
|---|---|
| Parse (once per upload, then cached) | 0.81 s |
| Header step | 0 ms |
| First column analysis | 0.45 s |
| Column analysis, cached | 0 ms |
| One type changed | 7 ms |
| Column cards | 7 ms |
| Preview check | 34 ms |

No step blocks the event loop for more than 1 s, so no worker thread is needed
yet. The preview check gains key, unique and link lookups in later slices; to be
measured again then.

**Tests:**

| Suite | Passed |
|---|---|
| unit | 46 |
| functional | 1 |
| browser | 6 |
| axe | 2 |
| Total | 55, in about 12 s |

`npm run trace`: 19 of 153 scenarios have tests. Those are all of slice 1's:
1.4 in full, 1.5's six types, and 1.1–1.3 and 1.6–1.8.

**Interim guard.** Until slice 4 (Rows to fix), starting an import is refused
while any row doesn't fit ("<n> rows don't fit yet; fix them in the file
first."), so no row can be lost before Rows to fix exists.
