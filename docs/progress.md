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
