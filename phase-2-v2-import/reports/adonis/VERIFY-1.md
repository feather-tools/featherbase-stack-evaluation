# Verification 1: v2-adonis, slice 1 (a clean workbook becomes a table)

Checked: `featherbase-stack-implementations/v2-adonis`, branch `v2/adonis`, commit
**54984b4**, cloned fresh into a scratch folder (the builder's checkout was never
touched; it has since moved on to 7cada9d). Spec: the clone's `openspec/`
(tasks.md section 1). Context: design.md [R1]–[R12], FRAMEWORK-USAGE.md, the
design review, the owner's decisions, VERIFY-CHECKLIST.md. Date: 2026-10-02,
13:15–13:45 IST.

## Verdict: NOT YET

The happy path is solid: the "Try it" works end to end in a real browser, every
slice-1 scenario has a test that asserts its THEN, six sabotages each turned a
test red, the stored values read back exactly (milliseconds kept, 15 digits,
booleans, dates), a SIGKILLed worker left nothing behind and the import ended
Interrupted on the second delivery, and two sessions racing for the same table
name were serialised correctly. What stops a PASS:

1. the wizard's own error path is broken: a non-spreadsheet (or an expired
   upload) shows "Factory has thrown an error" (HTTP 500) instead of the spec's
   message (F1);
2. a number cell formatted `00000` is suggested as Whole number and stored as
   `43`, losing the leading zeros the spec and the design both say must survive
   (F2);
3. the API accepts and records `required`, `unique` and `key` for new columns
   but nothing enforces them: duplicate keys and blank required cells were
   imported, and no unique index exists (F3);
4. the [R1d] stalled-import sweep that design.md and FRAMEWORK-USAGE.md say
   exists is not in the code; `start/scheduler.ts` is the empty template (F6).

F1, F2 and F3 are each an hour's work; none changes the module map.

## Findings

Severity: High = wrong or lost data, or a slice-1 flow a person cannot complete;
Medium = a documented promise not kept, or a 500 where a 4xx belongs; Low =
cosmetic or advisory.

### F1 (High) Upload errors surface as "Factory has thrown an error" (500)

- **Steps:** sign in, Purchasing → Import a file, choose `photo.jpg` (16 bytes
  of text). Or over the API: `POST /imports/review` with the uploadId of a
  `.jpg`, an empty `.csv`, or an unknown uuid.
- **Expected:** "This file isn't a spreadsheet. Upload an .xlsx, .xls or .csv
  file." (422); "This upload has expired. Upload the file again." (404).
- **Actual:** the wizard shows the alert "Factory has thrown an error" with
  Next disabled; the API answers 500 `{"message":"Factory has thrown an
  error","name":"_FactoryError", …frames with absolute paths…}`.
- **Why:** `app/imports/parsed_upload.ts` parses inside
  `cache.getOrSet({ factory })`; bentocache wraps whatever the factory throws in
  its own `FactoryError`, so `NotASpreadsheet`, `PasswordProtected` and
  `UploadNotFound` lose their status and message. The scenarios "Not a
  spreadsheet" and "A password-protected workbook" are slice 3, but the plumbing
  is slice 1 and the design (FRAMEWORK-USAGE › Errors) says each exception
  "renders itself". Read and parse outside the cache (or unwrap `error.cause`).

### F2 (High) Leading zeros of a formatted number cell are lost

- **Steps:** a column whose cells hold the number 43 with number format
  `00000` (Excel shows `00043`); upload, go to Columns.
- **Expected:** per the spec ("A value with a leading zero, such as 00042, is
  never a number") and the design's own probe table ("42, `00000` → w '00042' →
  Text '00042'"): Text suggested, `00043` stored.
- **Actual:** "Whole number", samples `43 · 44 · 45`, and after Import the
  table holds `43`. The header-row preview shows `00043`, so the person sees
  the zeros and then silently loses them. Reading into Text does keep them
  (the unit case passes); the suggestion is what is wrong:
  `wholeNumber.looksLike` in `app/values/readers/numbers.ts` looks only at
  the held value, never at the shown text.
- The scenario "Codes with leading zeros" is listed under slice 2.3, but the
  rule sits in the requirement text slice 1.5 implements, and this is exactly
  the silent-change class the owner flagged.

### F3 (High, API only) `required` / `unique` / `key` are recorded but not enforced

- **Steps:** `POST /imports/review` then `POST /imports` with
  `columns: {"2": {"key": true}, "3": {"required": true}}` on a 4-row sheet
  whose Code holds `A1` twice and whose City and Name each have a blank.
- **Expected:** either 422 (the overrides are not offered in slice 1) or the
  rules applied: "1 repeated key", "1 blank in a required column", rows held
  back.
- **Actual:** preview "4 will be added", every column "all 4 fit"; the run
  creates the table with `key_column_id` set, Code `required=true, unique=true`,
  City `required=true`, and inserts all 4 rows: `A1` twice, City blank. No
  unique index is created ([R11] `normalizeKey` and `shared/keys.ts` do not
  exist yet; `TableCatalog.createTable` ignores `unique`).
- The slice-1 UI does not expose these controls, so a person cannot hit this,
  but `RecordStore` is "the one row-write path, applying the table's own
  rules" and already accepts the flags. Until slice 3/4 builds the rules,
  reject these overrides in `app/validators/import.ts`.

### F4 (Medium) Non-numeric ids return 500 with SQL and file paths

- `GET /imports/abc`, `GET /tables/abc`, `GET /modules/abc/import` → 500,
  body `select * from "imports" where "id" = $1 limit $2 - invalid input
  syntax for type integer: "abc"` plus a stack with absolute paths.
  `/imports/999999`, `/tables/999999`, `/modules/999/import`, `?page=abc` →
  404 (fine). Same class as the earlier Adonis build's bad-id 500s
  (checklist 5 and 7). Add a route `where('id', router.matchers.number())`
  or validate params.

### F5 (Medium) The review passes what the run or start cannot store

- A header cell of 120 characters: the preview says "3 will be added", then
  `POST /imports` → 500 `value too long for type character varying(100)`.
- Renaming Code to "Name" when a Name column exists: preview fine, the run
  ends `interrupted` with "The import failed. Nothing was saved." (the
  transaction did roll back cleanly: no table, no columns). The person gets
  no reason. Both belong in `review.blockers`.

### F6 (Medium) The [R1d] sweep and the "no progress since" line are not built

- design.md §2 and §5 and FRAMEWORK-USAGE › Scheduled jobs say
  `SweepStalledImports` runs every minute and the history line shows "no
  progress since <time>" after 2 minutes. `start/scheduler.ts` is the
  starter-kit template (`export {}`); nothing in `app/` references a sweep,
  and the daily cleanup of `pending/` uploads is absent too.
- Observed: with no worker attached to the database, import 12 sat at
  `importing` with its job `active` for over 3 minutes and the page said
  "Importing" with no hint. Once a worker was watching, stall recovery
  re-delivered the job in about 45 s and the import ended `interrupted` with
  "The import stopped before it finished (the worker restarted). Nothing was
  saved." (that part, [R1b], works). Either build the sweep now or move the
  claim in design.md to the slice that will.

### F7 (Medium) README from a fresh clone: lint fails and the tree is dirty

- After `node ace migration:run`, Lucid regenerates `database/schema.ts` in a
  format the repo's prettier rejects: `npm run lint` → 9 errors, exit 1.
  `git status` shows `database/schema.ts` and `.env.example` modified
  (`generate:key` rewrote `.env.example` without its trailing newline).
  Checklist 1 and 3. Either run prettier after generation (a hook) or commit
  the generated format.
- The README does not say to create `DB_DATABASE`; `migration:run` fails with
  `database "…" does not exist` until you do (the builder's own database
  pre-existed).

### F8 (Low) [R10] start re-runs the whole review in the web process

- `POST /imports` for a 50,000 × 30 sheet took 5.3 s (parse + analysis +
  check, blocking the event loop); the preview of 50,000 × 8 took 1.4 s cold.
  progress.md measured 8 columns only. Within the design's "about 1 s" bar for
  narrow sheets, over it for wide ones.

### F9 (Low) Review cosmetics

- A formula saved without a value lists misfits as "Row 2: " (empty) and the
  samples line renders "· ·". Say "(no saved value)".
- The time-zone select shows and stores `Asia/Calcutta` (the browser's
  `Intl.supportedValuesOf` alias) while the note says "India Standard Time";
  harmless, but the stored `import_columns.time_zone` is `Asia/Calcutta`.
- `Review.modules` falls back to the first module when `draft.moduleId` does
  not exist (the start still authorises on the real module, so no escalation).

### F10 (Low, advisory) Percent cells in slice 1

- A `0.0%` cell is suggested Text and stored as the text `12.5%` (Percent is
  slice 2). Changing the type to Number stores `0.125` (the held value, which
  is what decision 1 says). Not a bug today; flagging so slice 2 re-tests the
  same file.

### F11 (Low) Documentation drift

- FRAMEWORK-USAGE says Transformers serialise import lines (the controller
  builds the line inline), that `emitter` fires `import:finished` and
  `record:saved` (no emitter use in `app/`), and that tests use `drive.fake()`
  (they use the real disk). design.md has no "Built beyond the spec" list
  (checklist 12), though nothing built exceeds the spec.

## What passed

- **Try it (slice 1) in a real browser** (Playwright Chromium, the in-app
  pane turned out to be the builder's shared session and was left alone):
  sign in → Purchasing → Import a file → `tmp/try-it/suppliers.xlsx` → straight
  to the header step, row 1 selected as "Row 1 · header" → Next: "A new table"
  checked, name "Suppliers", module Purchasing → Next: Name/Code Text, Rating
  "Whole number / Whole numbers", Active "Yes/No / Only yes and no values",
  Since "Date / Dates", first three values and "all 40 fit" on each →
  Preview: "40 will be added", button "Import 40 rows" → Import: "40 added to
  “Suppliers”", Open table → heading "Suppliers", "40 records", 40 body rows,
  last row `Kochi Supplier 40 · SUP-040 · 1 · No · 13/05/2015`.
- **Real Excel cells** (my own openpyxl file): ₹ currency → "Currency /
  Currency cells", notes "₹, as most cells show" and "2 decimal places, as most
  cells show", stored `1235.50` in `numeric` with `currency=INR,
  decimal_places=2`; a date-time with milliseconds → "Date & time / Dates with
  times", "Times read as India Standard Time", stored `2024-06-14
  04:15:07.250+00` (`timestamptz(3)`), i.e. 09:45:07.250 IST; TRUE/FALSE cells →
  Yes/No; a formula with no saved value and `#N/A` → "10 of 10 don't fit" and
  the slice-1 blocker "10 rows don’t fit yet; fix them in the file first."
  (skipping both columns let the import through; `import_columns.action =
  skipped`). The percent and `00043` results are F10 and F2.
- **5,000 rows**: 0.45 s; too fast to see progress. **50,000 × 30**: the page
  showed "0 of 50,000 imported" → "8,000" → "25,000" → "43,000" → "50,000
  added to “Big wide”" in about 5 s, polling every second; 50,000 records,
  50,000 `import_added_records`, ids 1–50,000.
- **Closing the page**: import 13 ran with no page open at all (started over
  the API, the worker picked it up later); opening `/imports/13` afterwards
  showed "50,000 added".
- **Two sessions at once** (Siraj and Asha, same second): same new-table name
  "Race" → one `done` with its table, the other `interrupted` with "Stopped:
  Purchasing already has a table called Race." and no half table; different
  names "Par A"/"Par B" → both `done`, overlapping `started_at`, each owned by
  its importer (worker concurrency 2).
- **Kill the worker mid-import** (SIGKILL 2.6 s into a 50,000-row run): no
  table, no columns, no history rows; the import stayed `importing` while no
  worker watched the database (F6), then a worker's stall recovery
  re-delivered the job and `claimRun` refused it: `interrupted`, "The import
  stopped before it finished (the worker restarted). Nothing was saved."
- **Bad input** (beyond F4/F5): malformed JSON → 400; missing fields → 422
  with plain messages; non-uuid uploadId → 422 "must be a valid UUID"; no
  file → 422 "Choose a file to upload."; unknown route → 404.
- **Stored values read back (read-only psql)**: trimmed text, `00101` kept
  when the cell is text, booleans, `date` as `2024-06-14`, versions 1,
  `record_history` note `imported`, `import_columns.column_id` linked.

## Traceability

- `npm run trace`: "Scenarios with a test: 19 of 153"; every slice-1
  scenario (1.1, 1.2, 1.3, the 12 of 1.4, "Each suggested type" for 1.5, 1.6,
  1.7, 1.8) is on the list; one test names no scenario (the axe scan), and the
  script says so. Honest in both directions; it matches on test title only, so
  a `.todo` test would count — none exists today.
- Every slice-1 test asserts its THEN (read in full): the dataset tests
  compare stored and shown values case by case; the functional test checks
  the metadata, the 40 physical rows (trimmed name, `00101`, `2`, `false`,
  `2024-06-14`, `…04:15:07.250Z`), history and added-record rows; the browser
  tests check headings, radio/name/module, type per card, samples, fit counts,
  headline, button, "40 added", "40 records" and 41 table rows.
- `tests/support/read_cells.ts` writes real workbooks with SheetJS and reads
  them back through the app's own Workbook reader, so the unit cases exercise
  the parser, not hand-made cells. Good.

## Sabotage (each in a copy of the clone, restored after)

| # | Change | Result |
|---|---|---|
| S1 | `excel_dates.ts`: round serials to the second (drop ms) | 3 failed: two "Each date and time case" rows and the functional `…07.000Z` vs `…07.250Z` |
| S3 | `readers/text.ts`: a number cell into Text stores the held number | 1 failed: "Each Text case" `'42'` vs `'00042'` |
| S4 | `numbers_text.ts`: no 15-significant-digit cut | 1 failed: 0.1+0.2 case, `stored: '0.3'` |
| S5 | `values/main.ts`: Number ahead of Whole number in the order | 1 failed: "Each suggested type" `'number'` vs `'whole_number'` |
| S9 | `readers/dates.ts`: read date-times as UTC, ignoring the zone | 3 failed: unit cases and the functional `09:45:07.250Z` vs `04:15:07.250Z` |
| S8 | `tables_controller.ts`: 10 records per page | 1 failed (browser): `11` rows vs `41` |

Not sabotaged: "let a failed run commit a half table" and "let the preview
write a record" have no slice-1 test to catch them (the forced-failure and
"I cancel" scenarios are slices 7 and 4), so I tested them for real instead
(the kill test above; the preview is a pure `check` and the table does not
exist yet).

## Code quality

- **Deep modules, as designed.** `Importer` (4 methods; 230 lines) hides
  parse → header → destination → plan → check; `header_finder`,
  `column_planner`, `naming`, `parsed_upload`, `memo`, `person`, `status`,
  `uploads`, `workbook` are each small and single-purpose. `Values` is three
  functions over one `Reader` interface with `read` and the [R7] `looksLike`
  split (present and the reason S5 fails cleanly). `RecordStore` (153 lines)
  owns check/save, chunked multi-row inserts, history and added-record rows.
  `TableCatalog` owns metadata + DDL in the caller's transaction. Controllers
  are thin (validate, authorise, call one module).
- **[R1]–[R12] where slice 1 needs them:** [R1] claim/progress/Interrupted are
  three autocommit statements in `status.ts`; the transaction touches
  `imports` only in its last statement (`runner.ts`). [R1a] n/a (no Run again
  yet). [R1b] second delivery: present and observed. [R1c] stalled settings
  set in `config/queue.ts`. **[R1d] sweep: absent (F6).** [R2] lock order:
  advisory lock → check → DDL → rows, as written. [R3] `previewFailingRows`
  stored and `moreToFix` computed as a set difference. [R6] `draftRevision` +
  `AbortController` in `use_import_review.ts`, late replies dropped. [R7]
  present. [R10] cache capped at 3 entries / 15 min, per-column memo keyed by
  (rows, type, overrides, settings); the preview `check` runs only at the
  preview step. **[R11] `normalizeKey` and the unique index: absent** (needed
  the moment `key`/`unique` are accepted, F3). [R12] upload keys are
  `pending/<user id>/<uuid>`, built server-side; a uuid is validated before
  it touches Drive. [R4], [R5], [R8], [R9] belong to later slices.
- **Framework-native:** Lucid models over generated schema classes, VineJS
  validators with exact messages, Bouncer policies with `before` for admins and
  an `Actor` so the worker asks the same policies, Drive for files,
  `@adonisjs/queue` with `.dedup()`, Inertia `usePoll` with a partial reload,
  Tuyau client, `trx.schema.withSchema('data')` for runtime DDL, a `date` type
  parser in `start/pg_types.ts`. The hand-rolled parts (format sniffing,
  serial dates, number-format parsing) are the ones FRAMEWORK-USAGE says are
  hand-rolled, and each is a few dozen lines.
- **Duplication / shallowness:** none worth naming. `cellText` in
  `header_finder.ts` and `shownText` in `readers/text.ts` overlap (both "what
  Excel shows for a cell"); fold one into the other. The import page builds its
  `line` prop inline in the controller rather than through a transformer as
  FRAMEWORK-USAGE says.
- **Honesty:** the slice-1 blocker "n rows don’t fit yet; fix them in the file
  first." is a sensible stand-in until Rows to fix exists and is clearly
  labelled as such in `importer.ts`.

## Commands and timings (fresh clone, Node 24.12, PostgreSQL 17)

| Step | Command | Result | Time |
|---|---|---|---|
| clone | `git clone … && git checkout 54984b4` | ok | 1 s |
| install | `npm ci` | 855 packages, 0 vulnerabilities, exit 0 | 5.1 s (warm npm cache) |
| env | `cp .env.example .env` + fill DB_*, `node ace generate:key` | ok; rewrote `.env.example` | 0.2 s |
| migrate | `HOST=localhost node ace migration:run` | failed until the database was created by hand; then 4 migrations, exit 0 | 0.6 s |
| seed | `HOST=localhost node ace db:seed` | exit 0 | 0.6 s |
| browser | `npx playwright install chromium` | already present | 0.7 s |
| tests | `HOST=localhost npm test` | **55 passed**, exit 0 (own throwaway DB, OS port) | 16.5 s wall (Japa 13 s) |
| typecheck | `npm run typecheck` | exit 0 | 3.8 s |
| lint | `npm run lint` | **exit 1, 9 errors** in regenerated `database/schema.ts` | 3.7 s |
| trace | `npm run trace` | 19 of 153; 1 test names no scenario | 0.1 s |
| git | `git status --porcelain` | ` M .env.example`, ` M database/schema.ts` | — |
| run | `HOST=localhost PORT=8141 npm run dev` / `npm run worker` | 8141 was taken by another process; Adonis moved to 54170 | ready in 0.6 s |

Six sabotage runs: unit 2–3 s, unit+functional 6–8 s, browser 10 s each.

## Verifier's own mistakes (disclosed)

- Sourcing `secrets/fb2-adonis.env` into the same shell that ran `node ace`
  exported `DB_DATABASE=fb2_adonis`, and process.env beats `.env` in Adonis.
  As a result: (1) one `db:seed` ran against the builder's `fb2_adonis` at
  13:18:27 — the seeder is `updateOrCreate`, so the three users' `updated_at`
  moved and their password was re-hashed to the same value; no rows were
  added or changed otherwise, modules untouched; (2) a worker of mine was
  attached to `fb2_adonis` from 13:36:32 to 13:42:10, and a 40 s debug worker
  at 13:40:58; a read-only audit found no job, import or table touched in
  those windows (the builder's import 2 ran at 13:31, before). (3) That debug
  run printed the database config, including the password, into my
  transcript; it is not in this file, but the owner may want to rotate it.
  All three are why the kill test first looked like "no recovery"; the
  re-run with a correctly attached worker is what the report describes.
- The scratchpad was shared with another agent that removed my first
  `files/` folder mid-run; regenerated under a unique name. No effect on
  results.

## Cleanup

Stopped my server and worker; dropped `fb2_adonis_t_verify_dev` (only
`fb2_adonis` remains); removed both clones, my generated workbooks, cookie
jars, logs and the Playwright upload copies and screenshots. The builder's
checkout and `fb2_adonis` data were not modified beyond the seed note above.
