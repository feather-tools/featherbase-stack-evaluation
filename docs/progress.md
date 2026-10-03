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
