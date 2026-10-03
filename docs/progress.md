# Progress (Loco build)

## 2026-10-03 — phase 1: design
- Read the spec, decisions V1–V8, Loco's agent skill, and the released
  `loco-rs 1.2.0` / `loco 1.2.0` sources (queue, storage, db reset, template).
- Spiked calamine 0.36 + rust_xlsxwriter + ssfmt in a scratch crate (deleted):
  calamine reads values, errors, formulas, hidden sheets and ms-rounded dates,
  but not number formats; a styles.xml sidecar + ssfmt recovers them.
- Wrote `openspec/changes/import-excel-or-csv/design.md`,
  `FRAMEWORK-USAGE.md`, `docs/spec-questions.md` (L1–L5).
- Spike compile (calamine + rust_xlsxwriter + ssfmt + sea-orm fetch): about a
  minute cold; spike target 364 MB, cleaned.
- Time: about 40 minutes. Stopped for design review; no product code yet.

## 2026-10-03 — design review folded; slice 1 built
- Merged spec ecb0728 / 80c8cec (V9 revised, V10) into v2/loco; folded the
  design review's required items 1–11 into design.md (7fadb68).
- Generated the app (`loco new`, Postgres queue, clientside), then models,
  worker, controllers and task with Loco's generators. Installed `loco` 1.2.0
  and `sea-orm-cli` 2.0.4 (`cargo install`), and the rustfmt/clippy
  components.
- Built the foundation and slice 1 (tasks 1.1–1.8): upload → header →
  destination → columns → preview → import as a job → table view.
- Tests: `./scripts/test.sh` → 45 integration tests + 28 unit tests, all
  passing, ~7 s run after build; clippy `-D warnings` clean.
- Browser (Playwright, real server with `--all` and the Postgres queue):
  the slice 1 Try it end to end; Sam sees no tables and no import; Asha only
  Purchasing.
- Timings: first `cargo build` 1 min 14 s; incremental test build ~30–45 s;
  `target/` ~4 GB.
- Note: in this slice most implementation was written before its scenario
  tests (the tests then passed); from slice 2 on, tests go first.
- Next: slice 2 (every value type).

## 2026-10-03 — VERIFY-1 fixes; slices 2, 3, 4
- VERIFY-1 (ACCEPT) fixes, test-first with each test seen red: K1 (interim
  block, later removed in 4.1), K2/V13, K4, K5 (both weak tests confirmed by
  sabotage), K6, K7, K8 (phase column), K9 (sidecar keeps only valued cells,
  up to the row cap), K11 (drop guard, sentences for database errors, DDL
  retried once inside a savepoint). K3 (CSV) in 3.1; K10 rechecked in 2.1.
- Slice 2 (2.1–2.3): every value type. Slice 3 (3.1–3.5): CSV, sheets,
  header choices, destinations (ranking, search, name taken), the column
  review, links. Slice 4 (4.1–4.6): Rows to fix.
- Test-first: for slice 3 the new tests were run red against stubs (10
  failures) before the code; for slices 2 and 4 the tests were written first
  but the code was written before running them, so I proved them by
  sabotage instead: 8 + 8 + 6 sabotages, every one caught (one each only
  after strengthening a test: the quarter rule and the hidden-first sheet).
- Browser (real clicks, Playwright): slice 2, 3 and 4 Try its, plus the
  item-20 check (editor open, another session saves, Enter → "Siraj changed
  this row while you were editing it. Your change wasn't saved.", typed text
  kept). Found and fixed in the browser: "Keep them apart" kept the options
  but stored "chennai" as "Chennai".
- `./scripts/test.sh`: 41 unit + 137 integration tests, ~45 s run (the
  50,000-row tests dominate); clippy -D warnings clean.
- target/ reached 16 GB; removed target/debug/incremental (back to 13 GB).
- Next: slice 5 (into an existing table), then 6, 7.

## 2026-10-03 — VERIFY-2 fixes; slice 5
- VERIFY-2 (NOT YET) fixes, each test written first and seen red, or proved
  by sabotage where it guards code that already existed:
  - K12 structurally: waiting rows keep held values (value plus format
    code) and only typed text; one reader (`cell_values::read`) and one rule
    checker (`table_rules`) shared by import and Rows to fix.
  - K15: the link target is stored, FK ON DELETE RESTRICT, matched ids.
  - K13 (discard needs a reason and an open row; a dialog whose Cancel
    doesn't discard), K14 (saved keys re-check the table's waiting rows),
    K16 (UTF-8 with or without BOM, UTF-16, Windows-1252; comma, semicolon
    or tab), K17 (255/256, row version, edit-only; a Playwright suite run by
    `scripts/e2e.sh`), K9 (sidecar streams and stops at the last kept row;
    the probe reads no formats), K18 cheap fixes, item 9 (group fixes that
    change a column go through `table_design`).
- Slice 5 (5.1–5.7): mapping, add/update modes with matching through
  `table_rules::decide` (V7, review item 14), the preview's counts, warning
  and typed confirmation, update rows in Rows to fix, and the Try it as
  browser tests (`frontend/e2e/slice-5-existing-table.spec.ts`).
- Browser: `scripts/e2e.sh` (6 tests, real clicks in Chromium) found two UI
  bugs, both fixed: a null confirm count disabled Import; "Import a file…"
  from a finished import didn't start a new one.
- target/ reached 17 GB; removed the crate's own stale artefacts (6 GB).
- Next: slice 6 (history and undo), then 7.

## 2026-10-03 — slices 6 and 7
- Slice 6: history (table Imports tab, admin Imports page, download the
  original, undone and removed-table marks), undo through records with
  history and V14 link refusals across every table (review item 18), the
  trash and restore, "4 of 18 left to fix". S15 is now caught by six tests.
- Slice 7: who can import, assign and discuss (row_comments), who can fix,
  the table changing under an import, a column API, waiting, size, crashes,
  Run again (review item 22), the job's rights re-check (S18). 7.3 left open
  (no automations). Head-of-line (item 23): `num_workers: 4`, documented,
  not tested (jobs run inline in tests).
- Browser: `scripts/e2e.sh` runs 10 tests; the interrupted import and Run
  again were also tried by hand on a dev server started with
  FAIL_IMPORT_AFTER_ROW=5000 ("Interrupted", "Run again", then "50,000
  added" and the line on the Imports page).
- `./scripts/test.sh`: 49 unit + 220 integration tests (~110 s).
- Next: the final check.

## 2026-10-03 — VERIFY-3 fixes
- K19: edit, re-check and save in one transaction locking the waiting row
  (version and open checked); deadlocks answer 409; races.rs.
- K20: a trashed table's rows refuse fixes. K21: links show the linked
  record. K22: attempt-guarded status writes; idle timeouts and a heartbeat
  (IMPORT_STALL_SECONDS, default 120) so a frozen worker's line becomes
  Interrupted; checked by hand with SIGSTOP. K23: background jobs try their
  table locks and are queued again 2 s later. K24: X2 and X4 fail named
  tests; reason sentences asserted. K25 rough edges; V15 (repeated key in an
  update file keeps its reason); updates check the record's version.
- Built with CARGO_INCREMENTAL=0 and no debug info to keep target/ small
  (about 2.5 GB).
- `./scripts/test.sh`: 49 unit + 234 integration; e2e 10; clippy clean.

## 2026-10-03 — VERIFY-4 fixes
- K29: the row editor takes its own save's new version. K31: the K19 row
  lock, the K22 status-write guard and K23's try-lock each fail a named test
  when removed. K27: one table's queued imports run in start order. K26:
  re-checks after a save read only rows it can change; the Rows to fix list
  is paged (a fix stays under 1 s with 50,000 waiting rows). K28: no-op
  fixes are "unchanged". K30: Imports pages poll running lines; undo waits
  for imports into or linking to the table.
