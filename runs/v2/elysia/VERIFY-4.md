# Elysia v2 Import, after the final-checkpoint fixes: independent verification (VERIFY-4)

Commit **3f616d3** on `v2/elysia`, verified 2026-10-03 from a fresh clone in a scratch folder of my
own (`/private/tmp/claude-501/v4chk-elysia`), against a throwaway database `fb2_elysia_t_v4chk`
created with the fb2_elysia login and dropped afterwards. The env file was copied with `cp` and only
the database name rewritten with sed; no credential was printed. The builder's checkout and
`fb2_elysia` were not touched. My people were signed up through the auth API with passwords I
generated: **Vera** (admin, India, day/month), **Ed** (add and edit on Products, creates tables in
Purchasing), **Vi** (viewer of Products), **Mo** (New York, month/day, viewer). Rights were granted
with SQL in my database (there is no access screen). My files were written with openpyxl; the one
.xls was written from my openpyxl file with SheetJS's biff8 writer (no Excel automation was
available), so it is the same library on both sides; note that when weighing the .xls result.

Method: README from scratch; every F22–F31, V8 and V10 re-tested over HTTP against a production
build on port 50841 and in my own headless Chromium (Playwright from the clone's
`node_modules`, my saved session cookies, not the shared MCP browser); the hard parts swept again;
six sabotages in a separate copy of the clone; the spec compared with v2-rewrite `80c8cec`.

## Verdict: ACCEPT

Every finding from VERIFY-3 is fixed, each with a test that fails when the fix is broken (I broke
six of them and each was caught). V8 and V10 behave as decided, in the browser as well as over HTTP.
The README works from a fresh clone; `bun test` (279 pass), e2e (11 pass) and trace (151 of 154
scenarios, the 3 without being Automations) all exit 0, and across 8 full test runs the F30 flake
did not appear.

Two new low findings, neither blocking: after a `kill -9`, **Run again** waits about a minute in
"Queued" (F32), and the "my edit is kept" half of V10 has no test (F33).

One thing for the coordinator, not counted against this build (F34): the spec in the clone is
`e6c0fd4` plus a hand-added V10 scenario. v2-rewrite `80c8cec` also has the 1e3e66e fold and the
.xls wording, which bring **40 scenarios the clone's spec doesn't have**, and none of them has a
test named after it. I verified against the spec the builder was given. If 80c8cec is now the
binding spec, that is a new round of work, not something a fix round covers.

## F22–F31, V8 and V10

| # | What | Now | Evidence |
|---|---|---|---|
| F22 | Import into an existing table with a Link column | **fixed** | API: `v4-orders-more.xlsx` planned into "Orders V4" (Supplier → Link to Suppliers V4): 200, "Supplier · Link to Suppliers V4 · Goes into Supplier". As "Update matching rows and add the rest": "3 will be added · 1 will go to Rows to fix", "Supplier: matches no row in Suppliers V4 (1)". O-10 got Supplier 2, `s-003 ` (other case, trailing space) got Supplier 3, a blank supplier stayed blank, S-999 waited. An update re-linked O-1 → S-020, and `o-2` → "supplier 7" (matched on the display column). **Browser**: the wizard picked Orders V4 ("3 of 3 columns match"), Map and mode showed "Goes into Supplier · Supplier 4 · Supplier 9 · S-777 · 1 of 3 don't fit", the preview read "2 will be added · 1 will go to Rows to fix", the summary "2 added · 1 sent to Rows to fix", and the table shows `O-20 Supplier 4`, `O-21 Supplier 9`. Sabotage S16 is caught. |
| F23 | Bad ids on every id route | **fixed** | 17 routes × 9 bad ids (`abc`, `1.5`, `-1`, `0`, `99999999999`, `1e3`, `%20`, `0x10`, `NaN`) = 153 requests: 84 × 422 ("Check the request: importId must be a whole number." and so on), 63 × 404 (`/api/tables/abc/…`, where the table macro answers), and **no 500s**. Six 200s were `1e3` and `0x10` on the staged-file delete and the rows-to-fix filter and export: they are coerced to 1000 and 16, which are valid ids (info only). Server log: no errors. |
| F24 | Undo with a trashed linking table | **fixed** | Import X (5 rows) into Suppliers V4; "Orders More V4" links 3 rows to them. Undo warning: `canUndo false`, "3 rows of Orders More V4 link to rows this import added.", and the POST answers 422 with the same sentence. After "Remove table" on Orders More V4: "3 rows of Orders More V4 (in the trash) link to rows this import added.", 422, and X is still Done with 25 rows. Sabotage S5 is caught by two tests. |
| F25 | Key spelling on update | **fixed** (Q33) | `v4-price-mixed.xlsx` (`p-101`, `P-102 `, P-900, blank, P-103 twice) as "Update matching rows": "3 will be updated · 3 will go to Rows to fix". Stored codes stay `P-101`, `P-102`, `P-103`, and `record_history` holds only the price change. Rows to fix shows action `update` for all three (no more "to be added"). A file differing only in key case or spaces previews "2 unchanged". Sabotage S2 is caught. |
| F26 | Run again appears at once | **fixed** | Line page open in the browser; `kill -9` at "14,000 of 50,000 imported"; restarted after 1.5 s. The page showed "Failed to fetch", then "15,000 of 50,000", then at **+10.13 s** "Interrupted · The server stopped during the import. Nothing was saved." **with the Run again button, no reload**. The stored status was still `importing` at that moment, so the page now reads the computed state. Run again then finished: "50,000 added", attempt 2, 50,000 records, and the button was gone afterwards. But see F32 for how long it queued. |
| F27 | "1 rows" | **fixed** | "1 row will be updated. Undo can't restore its old values." Undo warning: "This removes the 1 row this import added." and "1 row was updated; undo can't restore its old values" (matches the spec's form, which has no full stop). |
| F28 | Nonsense fix code | **fixed** | `code: 'nonsense'` → 422 "Check the request: fix.code isn't one of the allowed values." |
| F29 | Test gaps (S2, S5, S9, S14) | **fixed** | Each sabotage was re-run in a separate copy, one at a time, with the full `bun test`. S2 fails "F25, S2: a key in another case or with spaces matches…". S5 fails "S5: undo is refused while rows link…" and "F24: …". S9 fails "S9: a worker whose attempt was taken over by Run again saves nothing". S14 fails "The table's owner undoes it". `git status` was clean after each. |
| F30 | Flaky `drop database … with (force)` | **fixed** | 8 full runs (1 `bun test`, 1 `trace`, 6 sabotages): no "(unnamed)" failure and no "permission denied to terminate". Only `fb2_elysia` and my `fb2_elysia_t_v4chk` existed at the end, so no test database was left behind. |
| F31 | Rules written twice | **fixed** | `rules.ts` holds `mayUndo`, `mayDownload` and `mayRunAgain`, used by both the line's flags and the actions (history.ts:63–66, 107, 117; job.ts:106). `RULE_CODES` is defined once, in `shared/wording.ts:50`. |
| V8 | Dates in dd/mm format seen by a month/day user | **holds** | `v4-dates.xlsx` with `dd/mm/yyyy`, `mm/dd/yyyy`, `yyyy-mm-dd` and `dd/mm/yyyy hh:mm:ss.000` columns. Review samples are the same for Vera (day/month) and Mo (month/day): `14/06/2024`, `06/14/2024`, `2024-06-14`, `14/06/2024 09:45:07.250`. The table in the browser for Mo (en-US, New York) shows Due DMY `14/06/2024`, Due MDY `06/14/2024`, Due ISO `2024-06-14`. Stamp is `14/06/2024 00:15:07.250`: the order comes from the format and the time from Mo's zone (L3), with the milliseconds kept. For Vera it shows `09:45:07.250`. Sabotage S15 (display by the viewer's order) is caught by "V8: dates show in their cells' order, not the viewer's". |
| V10 | Fix during a running 50,000-row import | **holds** | **API**: a 50,000-row "Add every row" import into "Fix3 V4". With `pg_locks` showing the import's advisory lock held, a PATCH of the waiting row answered **423 "An import into Fix3 V4 is running; try again in a moment."** after 3.15 s, and the row stayed open. **Browser** ("Fix4 V4"): I typed 3 into Row 4's Rating before the import and pressed Enter once it held the table. After 3.31 s the toast said "An import into Fix4 V4 is running; try again in a moment.", **the field still held "3"**, and the row was open. When the import finished (7.3 s), the field still held "3". Enter again gave "Row 4 added." and status `added`. The "saved as soon as the import lets it" half is covered by the builder's test (the second PATCH resolves once the hold is let go). |
| V10 | Undo during an import | **holds** | API: undo POST during the run answered 423 with the same sentence after 3.16 s. **Browser**: in the Imports tab's dialog, "Undo the import" pressed while a 50,000-row import held "Fix5 V4" showed "An import into Fix5 V4 is running; try again in a moment." after 3.6 s, and the first import stayed Done. |

(A first browser attempt at V10 pressed Enter only after the import had let go, so it saved at
once. That run proved nothing; the runs above wait for the lock in `pg_locks` before acting.)

## New findings

Severity: **high** loses or changes data; **medium** a dead end or a leak of internals; **low** a
rough edge, wording, or a test gap; **info** worth knowing.

### F32 (low) After a `kill -9`, Run again sits in "Queued" for about a minute
- Steps: start a 50,000-row import into a new table ("Killed V4") with the line page open;
  `kill -9` the server at "14,000 of 50,000"; restart it; when the page shows Interrupted with Run
  again (+10 s), press Run again.
- Expected: Run again starts shortly. The line says Interrupted within 10 s, and VERIFY-3's Run
  again (pressed later, after a reload) finished in 5.3 s.
- Actual: "Queued" for **60.7 s**, then 50,000 rows in 5.3 s. `pgboss.job` shows why: the
  killed attempt-1 job stayed `active` until 03:29:30, about 62 s after the kill, when pg-boss's own
  heartbeat monitor failed it. The attempt-2 job, created at 03:28:38, started at 03:29:38.
  `groupConcurrency: 1` per table (or per new-table name) keeps the new job waiting behind the
  dead one. Any other import into that table waits the same way. Nothing is lost and "Queued" is
  honest, but the app knows the worker is dead 50 s before the queue does. A fix could fail the old
  job when the sweep marks the line Interrupted (`boss.fail` on its id), or have Run again do it.
  No test covers Run again after a real process death; the builder's tests use a forced failure,
  which fails the job at once.

### F33 (low, test gap) "My edit is kept" (V10) has no test
- The server half of "Fixing while an import runs" is well tested (`fix-a-row.test.ts:63`: the 423
  and its sentence, the row still open, and the save once the import lets go). The UI half, where
  the field keeps the typed value on a 423 and is cleared on any other error, is the
  `ApiError.status === 423` branch in `RowsToFix.tsx`. No bun or e2e test touches it, so
  removing that branch would pass every suite. It works (see V10 above).

### F34 (info, for the coordinator) The clone's spec is behind v2-rewrite 80c8cec
- The clone's `openspec/changes/import-excel-or-csv/` is v2-rewrite `e6c0fd4` plus the builder's
  hand edit (1c104aa). v2-rewrite moved on with `1e3e66e` (V1–V7 and the builders' decided
  answers), `dc8d9dc`/`ecb0728` (.xls optional) and `80c8cec` (V10).
- **V10 edit vs 80c8cec:** the scenario's name, WHEN and quoted sentence are identical. The THEN's
  joining differs only in punctuation: "…as soon as the import lets it; if that takes…" (clone)
  vs "…as soon as the import lets it, or, if that takes…" (80c8cec). tasks.md 4.4 was not updated
  in the clone to list "Fixing while an import runs" (80c8cec did). No behaviour drift.
- **The rest:** 80c8cec has 194 scenarios, the clone 154. Present only in 80c8cec are 40,
  including "A row that starts to fit", "Typed text is read as the import read it", "Someone else
  changed the row", "Editing isn't enough to add", "Skipped columns in the export", "Cells in
  General format", "A column changed to Currency", "Rs means rupees", "How precisely times are
  shown", "I show seconds", "The stored spelling of the key stays", "Letter case and spaces in a
  key", "Other rows link to added rows", "A file over 50 MB", "Empty rows don't count towards the
  limit", "Changing the table during an import", "Waiting for another import", "Run again after a
  column is gone", "A restored table's imports", "Adding isn't enough to download", "An .xls file,
  where .xls is read", "Only formulas without values", "The display column is chosen", "I own the
  table I create", and others. Present only in the clone: "An .xls file" (renamed in 80c8cec).
  None of the 40 names appears in the clone's tests or e2e. Many are behaviours the build already
  has under other test names (F25/Q33 is "The stored spelling of the key stays"; F24 is "Other rows
  link to added rows"; Q13 is "Someone else changed the row"), but trace can't show that.
- One observed divergence from 80c8cec: a column holding only formulas without saved values is
  suggested as **Single choice** with no options (`v4-cells.xlsx`, "Twice"). 80c8cec's "Only
  formulas without values" says Text with "No saved values". The clone's spec doesn't say either
  way, so this is not a defect against the spec the build was given.

### Also noted, not findings
- Mo's review note reads "Times read as Eastern Standard Time" for June dates, which New York keeps
  in EDT. The reading itself is right (09:45 New York → 13:45Z); only the zone's name is the
  standard-time one.
- An import may add a **required** column to a table that already has 8,000 rows with no value in
  it. Ed's later update rows kept their blank (blank keeps the stored value), and his one add row
  waited with "Grade: is blank". Whether a required column may be added over existing blanks is a
  spec question, not settled here.
- The undo dialog's "Undo the import" is clickable once the warning has loaded. Pressing it as
  "Checking…" clears worked, with Playwright waiting for it to be enabled.

## Regression sweep

- **Two imports at once.** Vera and Ed each started a 4,000-row "Add every row" into Products in one
  `Promise.all`. At 0.17 s Vera's was "Importing" and Ed's "Queued". Vera's was Done at 0.64 s, Ed's
  started at 0.75 s and was Done at 1.25 s. Both said "4,000 added"; Products went from 11 to 8,011 rows.
- **A table changed after the preview.** Ed previewed `v4-ed-prices.xlsx` ("1 will be added · 5 will
  be updated", design 1). Vera then imported a file that added a required column Grade to
  Products (design 2). Ed's start was accepted (Q25), and his line read "5 updated · 1 sent to Rows to
  fix" with "1 more row went to Rows to fix because the table changed after the preview". The
  waiting row was "Grade: is blank", to be added.
- **`kill -9` mid-import → Interrupted → Run again.** See F26 and F32. No table "Killed V4" and no
  rows to fix after the kill; after Run again, attempt 2 and exactly 50,000 records.
- **Real Excel cells (.xlsx, openpyxl).** Rate `0.0%` → Percent `12.5%` (stored 12.5); `[$₹-4009]
  #,##0.00` → Currency ₹ "₹, as most cells show", `₹1,012.50`; `"$"#,##0.00` → Currency $ `$3.50`;
  `dd/mm/yyyy hh:mm:ss.000` → Date & time to milliseconds, `01/06/2024 09:45:07.250`, stored
  `…T04:15:07.250Z` (IST); `#N/A` → "Bad: “#N/A” is an Excel error" waits; formulas without saved
  values → "has no saved value" for every row (F34 on the suggested type). With that column
  skipped: "4 added · 1 sent to Rows to fix".
- **The same as .xls.** Every number format read the same way. The formula column, given
  cached values in the .xls, became Whole number `2025 · 4050 · 6075`. `#N/A` waited the same way.
  "4 added · 1 sent to Rows to fix".
- **Rights** (HTTP; the browser walk for each person was done in VERIFY-3 and the code paths are
  unchanged except `rules.ts`):

| | Vi (viewer) | Ed (editor) | Vera (admin) |
|---|---|---|---|
| Products' Imports tab | 6 lines; no Undo, no Download | Download on all; Undo only on his own line | Undo and Download on all |
| Plan into Products | 422 "You can't import into this table." | 200; three modes; `canAddColumns false` | 200; `canAddColumns true` |
| "Add as a new column" | — | 422 "You can't change the columns of Products." | 200 |
| Download Vera's file / undo warning on it | 403 / 403 | 200 / 403 | 200 / 200 |
| Edit a waiting row / comment / assignees | 403 / 200 / 403 | 200 / 200 / 200 | (409 stale version, as designed) / 200 / 200 |
| App Imports page / remove Products | 403 / 403 | 403 / 403 | 200 / not tried |

## Code quality (codebase-design vocabulary)

**Score: 8 / 10** (7 at VERIFY-3).

- **The F22 split kept `imports` deep.** Callers still see one small interface (`imports/index.ts`:
  `upload`, `plan`, `start`, `get`, `undo`, `undoWarning`, `runAgain`, `searchDestinations`), and
  `plan()` and the job share one `prepare()`, so the wizard and the job can't disagree. Inside,
  the old 516-line `pipeline.ts` became `prepare.ts` (153, the sequence), `columns.ts` (202,
  settle choices → link indexes → read every column, in that fixed order), `mode.ts` (41) and
  `views.ts` (114, pure). That is the right seam: F22 happened because link indexes were built from
  the choices while the type came from the table, and `settleColumns` now does both in one
  function, so the two can't drift apart (S16 is caught). `pipeline.ts` is left as a 7-line barrel
  that re-exports; it is a shallow pass-through that adds nothing to the interface, and importing
  `prepare` and `views` directly would be one less file to read.
- **Rules written once.** `rules.ts` gives the undo, download and run-again rules one home each, so a
  line never offers what the action refuses (S14 is caught). `RULE_CODES` and the problem order
  live in `shared/wording.ts`. `inTableTransaction` (designs) is the one "wait 3 s for the table,
  else Busy" path, used by undo and by every rows-to-fix write. It replaced the private
  `requestTx` copy in rows-to-fix (and its 409 became a 423 the page can act on). The one inline
  rule left is who may *see* a line (history.ts:84), which is a different rule.
- **Error mapping can't throw now.** `.onError` wraps its own work, so F23's Elysia fallback can't
  recur from inside it, and the test harness listens on a real port, which was what hid F23.
- **Still worth watching:** `rows-to-fix/index.ts` is 422 lines in one file (the list and views, the
  fixes, the save path, people); `applyFix`, `listRows` and `recheckAffected` still load every
  open row of a table and filter in memory; and the job's "known dead" path is now four
  mechanisms (tick, sweep, pg-boss heartbeat, attempt guard). They agree on the outcome but not
  on timing, which is F32.

## Commands and timings (fresh clone, README order, run one at a time)

| Step | Result | Time |
|---|---|---|
| `git clone` + `git checkout 3f616d3` | ok, clean | — |
| `.env`: secrets file `cp`'d, database name rewritten with sed (URL and `DB_DATABASE`), `BETTER_AUTH_SECRET` appended; database created as fb2_elysia | ok | — |
| `bun install` | 309 packages | 1.0 s |
| `bun run db:migrate` | "Migrations applied." | 0.16 s |
| `bun run seed` | `SEED_PASSWORD` generated into `.env`; Siraj, Asha, Sam; Purchasing (Products), Sales | 0.41 s |
| `bun run typecheck` | exit 0, no output | 1.3 s |
| `bun run build` | exit 0 ("built in 541ms") | 2.0 s |
| `bun test` | exit 0; **279 pass, 1 skip (opt-in speed test), 0 fail**, 546 expect() calls, 37 files | 95 s |
| `bun run test:e2e` | exit 0; **11 passed** | 32 s (Playwright 29.7 s) |
| `bun run trace --verbose` | exit 0; **154 scenarios, 151 with a test, 3 without** (the three Automations); 280 tests, 38 technical, 0 naming no scenario | 93 s |
| `git status --porcelain` after all of the above | empty | — |
| `NODE_ENV=production PORT=50841 bun src/server/index.ts` | answering in about 1 s; after `kill -9`, answering again 1.5 s after restart | — |
| sabotage runs (S2, S5, S9, S14, S15, S16), full `bun test` each | each exit 1 with the named tests above; restored with git, clean | 92–94 s each |
| 50,000-row new table, `kill -9` → Interrupted with Run again on the page | — | 10.1 s |
| Run again after the kill: Queued → Importing → Done | F32 | 60.7 s queued + 5.3 s |
| 50,000-row import into an existing table (V10 runs) | Done | 6.5–7.3 s |
| Fix or undo against a held table | 423 with the sentence | 3.15–3.6 s |
| 2 × 4,000 rows into Products at once | serialised, both Done | 1.25 s overall |

## Cleanup

My production server (and its restart after the kill) stopped; database `fb2_elysia_t_v4chk`
dropped; my headless Chromium instances closed by their scripts; the scratch folder
`/private/tmp/claude-501/v4chk-elysia` (the clone, the sabotage copy, my files, scripts,
screenshots, cookies, generated passwords and logs) deleted. No other server, preview or database
was touched. Only this file was written in the evaluation repo.
