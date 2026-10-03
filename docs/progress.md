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
