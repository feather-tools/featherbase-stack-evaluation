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
