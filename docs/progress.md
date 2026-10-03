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
