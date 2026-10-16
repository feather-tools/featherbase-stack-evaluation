# Progress log

## 2026-10-02 — Phase 1: design (11:09–11:26 IST, about 17 minutes)

- Read the brief, openspec/config.yaml and CONVENTIONS.md, the change's proposal,
  data model, research, tasks, prototype and three specs, and the owner's import
  decisions. Read D76–D84 and the earlier builds' failures in the evaluation log.
- Read the Elysia docs (llms.txt pages) and the official elysiajs/skills repository,
  and the pg-boss docs (queues, heartbeat, dead letter, Drizzle adapter, Bun).
- Ran three throwaway spikes (`spikes/`, run with `bun run xlsx|values|db` there).
  Results are in design.md §3 and §4:
  - SheetJS 0.20.3 gives the held value, format and shown text for .xlsx and .xls,
    detects encrypted workbooks and hidden sheets, and reads a JPEG as a CSV (so we
    sniff the bytes ourselves);
  - libphonenumber-js matches the spec for India but not for the Sri Lanka example
    (Q7);
  - Excel serial dates round to the millisecond as the spec wants, with `@date-fns/tz`
    (Bun 1.3.9 has no Temporal);
  - Drizzle on `pg`: DDL rolls back with its transaction; numeric, `timestamptz(3)`,
    date and `text[]` round-trip exactly; a normalised unique index works; a
    read-only preview doesn't move the id sequence;
  - pg-boss on Bun: a failing job reaches its dead-letter queue (the Interrupted
    path). The throwaway database was dropped.
- Wrote design.md, FRAMEWORK-USAGE.md and docs/spec-questions.md (24 questions).
- No product code yet. Waiting for the design review.

## 2026-10-02 — Design review folded in (12:19–12:25 IST, about 6 minutes)

- Review: approve with changes (runs/v2/elysia/DESIGN-REVIEW.md). Folded points 1–6 into
  design.md, planned 7–12 where their slices need them, took the optional points except
  `SSF.parse_date_code` (it cuts to whole seconds). Spec questions decided per D85;
  Q25–Q27 added. Commit ceeb37c.

## 2026-10-02 — Slice 1: a clean workbook becomes a table (12:25–13:02 IST, about 37 minutes)

- Scaffold (c6b99e5): one Bun package; SheetJS vendored; Better Auth schema from its CLI;
  `fb_norm` SQL twin with an agreement test; throwaway test DB per run; composition root.
- Tasks 1.1–1.8, one commit each (3196bd7 through 01ef1d4), then the UI (3f9b4c0).
- Honest note on test-first: the pipeline, readers and job were drafted in the scaffold, so
  most slice-1 scenario tests passed on their first run. Red first: the "Keep them" and
  "Change" note actions, the misfit reasons, and two real bugs the tests found (Eden's
  parseDate rewriting date-looking text; Drizzle expanding JS arrays inside `sql`).
- Found while trying it in the browser and fixed:
  - imports waited 2–4 s in "Queued" (pg-boss polling) → LISTEN/NOTIFY, now 90 ms from
    pressing Import to Done for 40 rows; the test suite went from 9 s to 2.4 s;
  - `import_progress.updated_at` was created as `created_at` (migrations 0002–0003);
  - in production, the SPA fallback `GET /*` shadowed Better Auth's root mount, so sign-in
    never stuck → explicit GET/POST `/api/auth/*` routes;
  - Better Auth couldn't see client IPs (one shared rate-limit bucket) → the socket address
    in a header only our routes set;
  - card titles weren't headings (a11y) → `h2`.
- Results: `bun test` 55 pass; `bun run test:e2e` 1 pass; `bun run trace` 19 of 153
  scenarios with a test, 0 tests naming no scenario; typecheck clean.
- Browser (built-in pane, dev server): signed in as Siraj, imported the 40-row
  suppliers.xlsx from Purchasing (header step first, "Suppliers", types and samples, "all 40
  fit", "40 will be added", "Import 40 rows", "40 added"), opened the table (40 rows);
  re-imported to see "Purchasing already has a table called Suppliers.", renamed to Vendors
  and imported.

## 2026-10-02 — Slice 2: every value type (13:05–13:12 IST, about 7 minutes)

- 2.1, 2.2, 2.3 one commit each (e0185b8, 9c62f66, 7487f3a), then the UI (e37f1b7).
- Red first: 32 reading tests and 10 suggestion tests failed before the readers and the
  full suggestion order existed. The 18 reason cases passed on the readers just built.
- Found by the browser test: the phone country fell back to the browser's (en-US) for a
  seeded person with no profile, which is right, so Siraj's seed now has profile settings;
  and a tie between "chennai" and "Chennai" in my fixture.

## 2026-10-02 — Slice 3: messy files and the review (13:12–13:22 IST, about 10 minutes)

- 3.1, 3.2, 3.3 one commit each (24ddba4, 65fd34d, b133a8f). 3.4 and 3.5 share their
  code, so one commit (10a0337). Then the UI (b8b346a).
- Red first: 4 of 8 file tests, 1 header test, 4 destination tests, and 10 review and
  link tests. The design review's 2,001-row repeated-key probe passed on its first run,
  confirming one check over the whole set.
- Decisions built in: Q29 (sheet choice), Q8 (module as tie-break), Q14 (name taken offers
  "Import into …"), Q30 (default display column).

## 2026-10-02 — Slice 4: rows to fix (13:22–13:34 IST, about 12 minutes)

- 4.1 one commit (7c9bdc4); 4.2–4.6 share the rows-to-fix module, so one commit
  (292358d); then the UI (e26b410).
- Red first: 3 preview tests, then 20 rows-to-fix tests.
- Found on the way: the problem order (Q31); the export's layout must follow the import
  filter, not the number of imports the rows come from; Better Auth's sign-in rate limit
  now sees the real client IP, so Playwright signs each person in once (storage state).

## 2026-10-02 — Checkpoint 1 findings (13:34–13:50 IST, about 16 minutes)

- Verifier: NOT YET at 1c58e8d (runs/v2/elysia/VERIFY-1.md). Value path exact; bad input
  blocked.
- F1–F12: one failing test each in test/technical/bad-input.test.ts, then fixed
  (e3d00f8). F12 passed at once: the preview really writes nothing; now it's guarded.
- F14 and the tightening (b2bee3e): stored reading defaults for the job and re-checks
  (migration 0004); shared evaluate; counts from rows written; fresh job reads; staged-file
  clean-up; named models; a test that walks every route for sign-in; docs aligned; "Built
  beyond the spec".
- Housekeeping: dropped my leftover database fb2_elysia_t_71950_…; the preload now drops
  its own stale ones.
- Browser pane (dev server, Siraj): imported suppliers-to-fix.xlsx, saw "1 blank in a
  required column", the grouped preview, "14 added · 6 sent to Rows to fix" and its link,
  the Rows to fix tab with filters and group fixes. **Found and fixed:** one edit was
  saved twice (Enter, then blur as the field was disabled), giving a false "Someone else
  changed this row"; the network log now shows one PATCH per edit. The long-value problem
  text is clamped; the original value is the cell's tooltip (1445514).
- Results: `bun test` 195 pass (run twice); `bun run test:e2e` 7 pass; `bun run trace`
  91 of 153 scenarios with a test, 0 tests naming no scenario; typecheck clean.

## 2026-10-02 — Slices 5–7 and checkpoint 2 (13:53–15:05 IST, about 70 minutes)

- Slice 5: 5.1–5.2 (effc6ec), 5.3–5.6 (c3526cc), test data for two imports into one table
  (6ab8b6b), UI and seeded Products (af6bb34).
- Slice 6: 6.1–6.3 (32ca8fc), UI with Imports tab, undo, the admin Imports page, Trash (747b6a4).
- Slice 7: 7.1 and 7.2 with Rows to fix assign, comments and who can fix (b60cd6b); UI with
  Assigned to me and Run again, browser test with a once-only failure (78d2ba5).
  Automations (7.3) not started, as instructed.
- Checkpoint 2 findings F15–F21, each red first (41139f0); F20 tagged technical (10d9ebc).
- Known dead at once: a 2 s liveness tick and a 5 s sweep. The kill test sees Interrupted in
  under 20 s with no restart. `imports.attempt` (migration 0005) guards Run again.
- **Found and fixed:** a worker that wakes after being swept could still commit Done, so
  Interrupted would not mean "nothing saved" and Run again could import twice. The final
  update is now guarded by status and attempt (red test first, f4d3eaa).
- Measured (local, 50,000 × 20): a warm plan took 1.38 s on the 10,000-row file before
  caching. With suggestions and readings remembered per grid (1fc512e) and no byte
  re-fetch on a cache hit (cb67b45), it is now 140–200 ms, so no Bun Worker. The cold path
  (upload plus first plan, about 5 s) still blocks the event loop once per file. The import
  takes 11.8 s, with about 7.7 s holding the lock.
- Q25 refined (a changed design no longer refuses the start), for the coordinator to confirm.
- Browser: Playwright covers each slice's Try-it, slice 7 included (Sam view-only, forced
  failure then Run again, 50,000 rows). A Browser-pane walk-through of slice 7 was not done:
  reading the seed password to sign in was refused by the permission check.
- Results: `bun test` 267 pass, 1 opt-in skip; `bun run test:e2e` 11 pass; `bun run trace`
  150 of 153 scenarios with a test (the 3 without are Automations), 0 tests naming no
  scenario; typecheck clean; a fresh clone installs, migrates, seeds, builds and passes both
  suites. One earlier trace run exited 1 once and did not recur in four later full runs.
- Housekeeping: no `fb2_elysia_t_` databases of mine remain; dev database migrated and seeded;
  servers I started are stopped.

## 2026-10-02/03 — Final checkpoint findings F22–F31, then V8 and V10 (about 1 h 35 min of work)

- Verifier: NOT YET at f525ed4 (runs/v2/elysia/VERIFY-3.md). Each finding fixed with a test that
  failed first: F22 and the pipeline split (3e92de3), F30 (64bba82), F23 with tests over HTTP
  (d03a1e4), F24 (7b843e0), F25/Q33 (d6a7f1c), F26 and F31 rules (a8fe94f), F27 and F31 rule codes
  (b0a0b7d), F28 (cc34ad6), docs (0c9d642). F29: sabotages S2, S5, S9 and S14 each fail a test now,
  checked by breaking the code and restoring it.
- **Found on the way:** in-process `app.handle` hid F23 (only a listening server threw), so the test
  harness now listens on a free port; undo during a running import was a 500 (fixed with V10).
- Coordinator decisions: V8, a date shows in its cells' order (681b409); V10, "Fixing while an
  import runs" (1c104aa). V9 (.xls) was cancelled, so .xls is unchanged.
- F30 proof, 10 full runs at 0c9d642: 9 exit 0 (276 pass); 1 exit 1 for one named failure, F11
  timing out at 5 s while two queued jobs ran, so it now has a 30 s budget (0eb96eb). No unnamed
  failures, no preload warnings, no database left behind. (An earlier run of 3 had two tests take
  250 s and 535 s; the machine stalled, and those were not repeated.)
- At 1c104aa: `bun test` 279 pass, 1 skip; `bun run test:e2e` 11 pass; typecheck clean;
  `bun run trace` 154 scenarios, 151 with a test (the 3 without are Automations), 0 naming none.
  A fresh clone set up from the README installed, migrated, seeded, typechecked, built, and passed
  both suites (279 pass; 11 pass).
- Housekeeping: dropped my leftover test databases fb2_elysia_t_26863_muqugr7x and
  fb2_elysia_t_61133_murscvin, and the clone's database; only fb2_elysia remains.

## 2026-10-03 — Spec sync to v2-rewrite 80c8cec, F32, F33 (09:22–10:15 IST, about 55 minutes)

- Verifier: ACCEPT at 3f616d3 (runs/v2/elysia/VERIFY-4.md). This round holds the build to the final spec.
- openspec/ from v2-rewrite 80c8cec (a0af1a6 onwards): 194 scenarios; trace found 44 without a test.
- Built test-first: How precisely times are shown, I show seconds, Editing isn't enough to add, Someone else
  changed the row, A file over 50 MB, Mostly numbers, Only formulas without values, A type I chose, Two
  columns with one name, A column name that is too long, The display column is chosen, I choose another
  display column, A mapped column is gone, Run again after a column is gone, Changing the table during an
  import, Two people edited the rows, Three or more people edited the rows; plus changed THENs (the
  "3 decimal places" note, null characters, reasons on every suggested type, the named conflict, the
  summary without zero counts, thousands separators) and V11's assignment rule.
- Named after scenarios, already behaving: Cells in General format, A column changed to Currency, Rs means
  rupees, A row that starts to fit, Typed text is read as the import read it, Skipped columns in the
  export, Only a one-column sheet, Empty rows don't count towards the limit, Samples as they will be stored,
  A name written without spaces, A blank key when adding, Each left-out case, Several counts, Waiting for
  another import, Adding isn't enough to download, A line from an earlier year, A restored table's
  imports, I own the table I create.
- Retagged: An .xls file → An .xls file, where .xls is read; F25 → Letter case and spaces in a key and The
  stored spelling of the key stays; F11 → Someone took the name first; S5 → Other rows link to added rows.
- Not applicable: An .xls file, where .xls isn't read (this build reads .xls); trace lists it with the reason.
- F32: the sweep fails a dead line's pg-boss job (migration 0008); Run again left Queued in seconds, not ~61 s.
- F33: a browser test keeps my edit after a 423; it fails when the keep-the-edit branch is removed.
- Migrations 0006 (rows_to_fix.updated_by), 0007 (imports.display_column), 0008 (imports.job_id).
- At df3317b: `bun test` 323 pass, 1 skip; e2e 12 pass; typecheck clean; trace 194 scenarios, 190 with a
  test, 1 not applicable, 3 without (Automations), 0 naming none; a fresh clone passed both suites.

## 2026-10-03 — VERIFY-5 findings F35–F38 (10:20–11:02 IST, about 40 minutes)

- Verifier: ACCEPT at 486b12e (runs/v2/elysia/VERIFY-5.md). Each finding test-first:
  - F38 (eddc604): "Letter case and spaces in a key" again asserts the update's history holds only Price;
    the verifier's sabotage I fails it.
  - F36 (f5b9fc3): every waiting-row write goes through `changeWaitingRows`, which records who changed it
    (edit, group fix, re-check, assign, discard, undo); four tests; the undo case was checked by sabotage.
  - F37 (391b116): slice 4 counts the saves per Enter and blur and matches the named conflict; removing the
    in-flight guard fails it (2 saves for 1).
  - F35 (3b4263e): the file step refuses over 50 MB before uploading; the server raises Bun's body limit to
    1 GB and answers an oversized upload with 413 and the sentence, draining the body so a kept-alive
    connection still works (found on the way: answering before reading broke the next request).
- At 3b4263e: `bun test` 328 pass, 1 skip; e2e 13 pass; typecheck clean; trace 194 scenarios, 190 with a
  test, 1 not applicable, 3 without (Automations), 0 naming none.

## 2026-10-03 — V14 (11:30–11:45 IST, about 15 minutes)

- openspec/ from v2-rewrite 2c1d679. "Other rows link to a table the import created" was not refused
  before: undo of a created table skipped the links check and sent the table to the trash. Built test-first
  (d04d3e5): the warning and undo share one check, which for a created table looks at all its rows.
- At d04d3e5: `bun test` 329 pass, 1 skip; e2e 13 pass; typecheck clean; trace 195 scenarios, 191 with a
  test, 1 not applicable, 3 without (Automations), 0 naming none.
