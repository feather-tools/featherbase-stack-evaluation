# Progress

A dated log of this build, with timings.

## 2026-10-13: phase 1, design

- 11:33 started. Read the brief, the spec (config, conventions, proposal,
  data model, research, tasks, prototype, the three specs) and decisions
  V1–V16.
- Chose Django 6.1 over 5.2 LTS; checked the Tasks framework (development
  backends only in core) and chose Procrastinate; chose Django Ninja over
  DRF.
- Spike, in a scratch folder, now deleted (about 15 minutes, `uv add` of all
  candidate libraries took 2 s):
  - openpyxl reads percent, currency, `00000`, General, millisecond dates,
    booleans, error cells, hidden sheets; a formula without a saved value
    needs a second `data_only=False` pass; 50,000 × 6 cells read in 1.2 s
    per pass;
  - xlrd with `formatting_info=True` reads the same formats from .xls;
  - an encrypted workbook is an OLE file with an `EncryptedPackage` stream;
  - Procrastinate's Django connector defers on Django's own connection;
  - a second `DATABASES` alias is a separate connection to the same test
    database (test database `fb2_django_t_spike`, created and dropped by
    pytest-django in 0.5 s);
  - psycopg-composed SQL runs through Django's cursor;
  - phonenumbers gives "+91 44 2345 6789" and "+91 98000 40001", and treats
    the Sri Lanka case as invalid, so the spec's fallback applies;
  - the `ssf` formatter port fails on Python 3.14, so number formats are
    rendered by hand.
- Wrote `openspec/changes/import-excel-or-csv/design.md`,
  `FRAMEWORK-USAGE.md` and `docs/spec-questions.md` (Q1–Q9). Stopped for
  review.

## 2026-10-13: design review folded in

- Design approved with changes (DESIGN-REVIEW.md, items 1–29) and V17.
  Rewrote design.md with every item folded in, and §17 maps the
  slice-specific items to their slices. Main changes: session run lock on
  `progress` with an attempt token and conditional status writes; one
  liveness rule plus a sweep and stall rule; parse before the transaction,
  DDL after planning; one lock order; held cells, one-transaction fixes and
  after-commit rechecks for Rows to fix; link display labels; the signed
  preview snapshot; ownership, id and error-shape rules; per-checkout test
  databases; .xls refused (V17).
- One departure, raised as Q10: the key rule is computed only in Python and
  stored in `k_<id>` columns, instead of a Python rule plus an SQL copy.

## 2026-10-13: slice 1, a clean workbook becomes a table

- 12:01 started building; 12:44 slice done; checkpoint report 12:55.
- Set-up times: `uv add` of every Python dependency about 1 s; the Vite
  scaffold, front-end packages and shadcn/ui about 10 s; Playwright's Chromium
  26 s (99 MB, into the user cache).
- Test times: `pytest` 91 tests in 27 s (a 50,000 × 10 review test is 14 s of
  that); the Playwright suite 6 tests in 13 s, including starting Django, the
  worker and a fresh database; `scripts/check.sh` 53 s in all.
- Commits: scaffold 9d0e39b, then one per task: 1.1 c9b0808, 1.2 a21e78a,
  1.3 6b92d18, 1.4 ffbd822, 1.5 c1599a5, 1.6 ca184c6, 1.7 1986153, 1.8 7f8af77.
- Tried slice 1 in a real browser (Playwright tool, real clicks and a real file
  upload) on `scripts/dev.py`: sign in, upload, header row, destination,
  columns, preview, Queued → Done "40 added", Open table with 40 records.
- Found in the browser: sign-in through the Vite proxy failed Django's CSRF
  origin check; `scripts/dev.py` now passes the dev server's origin as
  trusted.
- Gotchas: shadcn's CLI rewrote imports to an unrelated npm package `cn`
  (removed; imports point at `@/lib/utils`); Procrastinate tasks must be
  registered through a Blueprint in `PROCRASTINATE_ON_APP_READY`;
  openapi-typescript needs `--default-non-nullable false` so defaulted request
  fields stay optional; Babel names Asia/Kolkata "GMT+05:30" unless the
  metazone is looked up through its old name.
- Known gaps until later slices: rows that don't fit are counted but not yet
  kept (Rows to fix is slice 4); a 50,000 × 10 upload takes about 12 s to parse
  (slice 7 looks at it).
- Next: checkpoint 1 review, then slice 2 (every value type).
