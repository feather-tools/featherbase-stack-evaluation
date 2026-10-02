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
