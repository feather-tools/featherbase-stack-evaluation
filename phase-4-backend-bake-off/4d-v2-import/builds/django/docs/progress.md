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

## 2026-10-13: slice 1, Codex review rounds and takeover

- 12:58 to 15:21: 22 rounds of Codex review, one commit each (8e4d7e2 to
  803a2ec), about 2,070 lines added across 46 files, most of it tests. A 23rd
  round was left uncommitted when the previous builder stopped.
- Codex reviews are off for the rest of this build (V18); the independent
  verifiers are the quality gate.
- 16:57 a new builder took over. Each of the three round-23 fixes had a test
  that fails on 803a2ec (the `0.00E+000` exponent width, an OverflowError on
  9999-12-31 23:00 in New York, rows past the kept limit skipping the budget),
  so they were kept and committed with their tests (fb04288).
- `scripts/check.sh` all green in 68 s: openspec 1 passed; trace OK (195
  scenarios, 29 with a test, 86 technical tests, tasks 1.1 to 1.8); no missing
  migration; pytest 155 passed in 38 s; API client up to date; tsc clean;
  Playwright 10 passed in 17 s.
- No Python type checker is configured. An ad hoc `uv run --with mypy==1.18.2
  mypy --ignore-missing-imports .` reports 23 errors in 10 files: missing
  annotations, and false positives from missing Django stubs (TextChoices read
  as tuples). None is a behaviour bug. Nothing changed for it.
- Tried slice 1 in a real browser (Playwright tool, real clicks and upload) on
  `scripts/dev.py`: sign in as siraj, upload the 40-row suppliers.xlsx, header
  row 1, destination, columns ("all 40 fit"; Rating as Yes/No gave "32 of 40
  don't fit" and "Chosen by you", then back to Whole number), preview "40 will
  be added", Import 40 rows, Queued then Done "40 added", Open table with 40
  records.
- Seen in the browser, both for slice 3 (task 3.3): the dev database already
  held a "Suppliers" table, and nothing flagged the taken name before Import
  (the job then stopped with "Purchasing already has a table called
  Suppliers."; the scenario "The name is taken" is task 3.3). After a rename,
  the line "The new table “Suppliers” will be in Purchasing." keeps the old
  name until the field loses focus.
- Next: checkpoint 1 verification, then slice 2.

## 2026-10-13/14: VERIFY-1 fixes, slices 2–4 (checkpoint 2)

- VERIFY-1 (NOT YET on f296458) fixed first, test-first, 18:02–18:33 on 13 Oct:
  D1 f2ddc5b (block until Rows to fix; removed again in 4.2 3d0538d), D2/D6
  3fc13a6 (sweep, stall rule, Run again; tests SIGKILL and SIGSTOP a real worker
  process), D3 7b46c6e, D4 c74348c, D5 2c9a941 (CSV built), D9–D11 65f4aa3, D8
  8b4befc (each sabotage now caught), D7 7e25d3d (upload cleanup and DDL retry
  built; docs aligned). D12's items landed in slice 2 (9a68a56, 39fa275).
- Slice 2 (every value type): 2.1 9a68a56, 2.2 97b7f34, 2.3 39fa275; Try it
  85bb12b and a fix it found, 74d660d (text dates shown in their read order).
- Slice 3 (messy files and the review): 3.1 54fa969, 3.2 7c2f157 (both already
  built; tests checked by sabotage), 3.3 0a06345, 3.4 b8195d4 + 92c9de2, 3.5
  92c9de2; Try it bb156e5 and a fix it found, 2904cf7 (the block alert waits for
  the destination step).
- Slice 4 (rows to fix): 4.1 991a38d, 4.2 3d0538d, 4.3–4.6 83a4218 (server) and
  15b11a1 (screens, Try it).
- Work was stopped twice by network errors (13 Oct 18:40 to 14 Oct about 06:00,
  and 07:05 to 10:40); a browser-test run that spanned the machine's sleep showed
  18-minute timeouts and was rerun.
- `scripts/check.sh` all green in 3m10s at 11:17 on 14 Oct: openspec 1 passed;
  trace OK (195 scenarios, 111 with a test, 1 n/a; tasks 1.1–4.6); no missing
  migration; pytest 383 passed in 142 s; API client up to date; tsc clean;
  Playwright 15 passed in 30 s.
- Tried slices 2, 3 and 4 in a real browser on `scripts/dev.py` (details in the
  checkpoint 2 report).
- Next: checkpoint 2 verification, then slice 5 (into an existing table), which
  also removes Q18's block.

## 2026-10-14: VERIFY-2 fixes, slices 5–7 (final check)

- VERIFY-2 (NOT YET on 8821b10) fixed first, test-first, each test seen failing:
  D13 c6a3207; D14, D15, D16, D21 7d7e485 (Rows to fix paged and set-based:
  20,000 waiting rows list in 0.11 s, Fill all 4.4 s); D20 d44099c; D17, D18,
  D19, D21 77914e2 (browser tests that failed on the old editor); D22 1078fde;
  D23 and X22 bc622a4. README's check time corrected.
- Slice 5 (into an existing table): records dbcbe0f; 5.1–5.4 06a77bb; 5.5–5.6
  736de58; 5.7 and Try it 1b9ee7e.
- Slice 6 (history and undo): 6.1–6.2 server 9a16718; the fix path's FOR SHARE
  on its import f0b7843 (item 26); 6.1–6.3 screens and Try it 651e387.
- Slice 7 (people, rules, size): 7.1 a576bf6; 7.2 e195372; a fix the Try it
  found, c6551cf ("A new table" offered to someone who can't create tables).
  7.3 waits for automations (Q23).
- Tried slices 5, 6 and 7 in a real browser on `scripts/dev.py`: price list into
  Products; undo a created table, restore it from the trash; remove a table and
  find its imports marked "table removed"; Sam (view only) not offered Products 7
  or "A new table"; 50,000 rows counted up to "50,000 added" in about 12 s; a
  forced failure after row 5,000 showed Interrupted, and Run again added 10,000.
- Gotchas: a full browser run had two specs creating "Big suppliers" (slice 1's
  file name); slice 7's table was renamed. A `timeout` around check.sh kills
  only the shell, leaving pytest running; a second pytest then collides on the
  test database ("already exists"). Run check.sh without a wrapping timeout.
- `scripts/check.sh` all green in 350 s at 17:31 on 14 Oct: openspec 1 passed;
  trace OK (195 scenarios, 191 with a test, 1 n/a; tasks 1.1–7.2, 7.3 waits);
  no missing migration; pytest 487 passed in 232 s; API client up to date; tsc
  clean; Playwright 27 passed in 1.7 min.
- Next: the final check.

## 2026-10-14: VERIFY-3 fixes (D24–D33, sabotage gaps)

- D24, D25 e75a332: the review signs every default it resolved into the
  snapshot (destination, table, module, name, mode, match column, each column's
  mapping); Start applies them and never chooses again.
- D26 ff9b4ce, D27 aba76f1, D28 f01398f (export 50,000 rows in 2.4 s), D29
  0112030, D30 8dee2c7 (also locks the targets of an existing table's link
  columns), D31 42eef9d, D32 e2e40ae, D33 28d56c0 and 382f361.
- Sabotage gaps, each proven by breaking the code and watching the named test
  fail: X2 (`test_edit_lost_while_queued_interrupts`), X3
  (`test_an_update_keeps_the_keys_spelling`,
  `test_a_fixed_update_row_keeps_the_keys_spelling`), X10
  (`test_import_into_needs_the_view_right`), X15
  (`test_updated_count_leaves_out_added_records`), X17 (verify-3.spec.ts, a real
  refetch by reconnect under the open editor), 98825ce and 869007b.
- `scripts/check.sh` all green in 407 s at 19:55: trace OK (195, 191 with a
  test, 1 n/a); pytest 509 passed in 278 s; Playwright 30 passed in 1.9 min.
- Next: VERIFY-4.
