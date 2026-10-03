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

## 2026-10-02: slices 2–4 and checkpoint 1's findings, 13:15–15:00 (about 1 h 45 min)

Since checkpoint 1's feedback, every commit is one task, and every new test
was run red before the code. When a test passed at once because an earlier
slice already did the work, the commit says so and records a sabotage that
turned it red.

- 13:15–13:31, slice 2: every value type.
  - 2.1: Percent, dates written as text, choices, email, URL, phone,
    formulas (the formula cases passed at once).
  - 2.2: each reason (passed at once; a sabotage turned 15 of 16 red).
  - 2.3: the remaining types in the suggestion order.
  - Foundation: profile settings, found by the Try it (a British browser
    read Indian phones as +44).
  - The Try it in the in-app browser pane, and a functional end-to-end test.
- 13:31–13:48, slice 3: messy files and the review.
  - 3.1: .xls, .csv, several sheets, refused files, the row limit.
  - 3.2: the header row (passed at once; sabotage red).
  - 3.3: destination ranking, search and the taken name; importing into an
    existing table is blocked until slice 5.
  - 3.4: required, key and link on the review, with RecordStore's rules and
    normalizeKey, and its SQL twin.
  - 3.5: links (one fix: a table's display column isn't its key).
- 13:48–14:23, checkpoint 1's findings F1–F11, each with a test seen red.
  Two more found along the way:
  - a test file that fails to import hung the runner and left its database;
  - tests wrote into the app's storage/.
- 14:23–14:27, slice 3's Try it (headless Chromium). It found two UX fixes:
  a duplicated message, and checkboxes lagging behind my clicks.
- 14:27–14:58, slice 4: Rows to fix.
  - 4.1: the preview text (I cancel passed at once).
  - 4.2: rows wait in rows_to_fix; the temporary guard is gone.
  - 4.3: list, filters, group fixes, discard, export.
  - 4.4: fix a row (passed at once through 4.3's retry; [R5] red first).
  - 4.5 and 4.6: passed at once; sabotages red.
  - Slice 4's Try it and axe scans of the new tab.

Tests at the end: about 200, unit, functional and browser (see the
checkpoint report). `npm run trace` lists the scenarios covered.

## 2026-10-02 and 10-03: slices 5–7, checkpoint 2's findings G1–G6, V8 and V10

Every commit is one task, or one finding. Each test was run red before the
code, or the commit names the sabotage that turned it red.

- 10-02 15:10–15:36, slice 5: into an existing table.
  - 5.1 mapping, which removed the slice 5 blocker;
  - 5.2 add or update rows, with a multi-row UPDATE and "unchanged"
    decided in SQL;
  - 5.3 preview wording; 5.4 typing the count for more than 1,000 updates;
  - 5.5 fixes that update, or match again;
  - 5.6 rule reasons;
  - Try it.
- 10-02 15:36–15:54, checkpoint 2's findings, one commit each:
  - G1 with G6's formula point; G2 NUL characters; G3 two 500s;
  - G4 [R5] and [R6] pinned;
  - G5 six validations; G6 wording and a lock-timeout message.
- 10-02 15:54 to 10-03 08:11, a hang (most of this is the overnight gap,
  not work).
  - What happened: a run of a new concurrency test, from before its fix,
    died with a manual transaction open. The suite's teardown waited on
    its locks for ever, and the runner ignored SIGTERM. The watchdog
    stopped the session.
  - Diagnosed with a tight loop: the test file alone under `timeout 120`,
    then the full suite three times.
  - Fixed twice over: the test commits in a finally; and a run with a
    leaked transaction now fails in about 30 s
    (idle_in_transaction_session_timeout, a bounded app close, an explicit
    exit) instead of hanging.
  - Then the RecordStore unique-index fallback.
- 10-03 08:11–08:37, slice 6: history (6.1), V8 (dates shown in their
  cells' format), undo with Q18's link block (6.2), each import's share
  (6.3), and a Try it with the Trash page.
- 10-03 08:37–09:06, slice 7:
  - V10 (a fix waits for a running import);
  - 7.1 import rights, then assign, comments and who can fix;
  - 7.2 in two commits: the table changed after the preview, a large file
    and closing the browser; then an interrupted import, run again, and
    the stalled-worker guard (attempt numbers and a 5 s heartbeat with a
    30 s sweep);
  - a Try it, and a seeded table for people to try it.
  - 7.3 (automations) waits until automations exist.
- 10-03 09:06–09:10: [O1]'s waiting note, which design.md promised; docs.

Not done: V9 was cancelled by the owner before it landed (nothing changed).

The suite has grown to about 310 tests and takes 3 minutes. The slow ones
are the 50,000-row runs, the 10,000-row runs, three deliberate 5 s lock
timeouts and a 12 s heartbeat test.

## 2026-10-03, 09:17–10:20: the final spec (80c8cec)

- Synced openspec/ with v2-rewrite at 80c8cec.
- Trace went from 150 of 194 to 191 of 194. The 3 left are automations
  (7.3).
- Tests were retagged where the behaviour existed; the rest was built
  test-first in small commits (c3ae307..7f7b320).

## 2026-10-03, 10:30–11:00: VERIFY-3's findings H1–H11

- H1 (3c50bd3): Import refuses a lost right.
- H2 (37df5c1): an undone import's page says so.
- H5 (d88c58e): the attempt guard and run-time rights are pinned.
- H6 (316c23c): filters.
- H7 (1932f8c): link samples.
- H8 (2528025): idle transactions end, and a run waiting on a new table
  says so.
- H9 (5785dfb): assignees.
- H10 and H11 (2c1afff).
- f85c973: shorter test waits.
- H3, H4 and H12 were already fixed by the sync. The undo refusal during
  an import came in 5bff41d.
