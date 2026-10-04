# Elysia v2 Import, checkpoint 2 (slices 1–4): independent verification

Commit **662755a** on `v2/elysia`, verified 2026-10-02 from a fresh clone in a scratch folder,
against a throwaway database `fb2_elysia_t_v2chk` (dropped afterwards). The builder's checkout
and `fb2_elysia` were not touched. My own files were written with openpyxl, not the builder's
SheetJS writer, so the "real Excel cells" come from a second producer.

## Verdict: NOT YET

Slices 2–4 do what they promise, and do it exactly: every value type reaches Postgres with the
held value (12.5 for a 12.5% cell, 1234.50, the instant 04:15:07.250Z for 09:45:07.250 IST,
`00043` kept as text, `+91 44 2345 6789`, `https://acme.in`, `["Blue"]`), the messy-file review
picks the right sheet, header and names, and Rows to fix works by hand, in groups, for selected
rows, for discard, export, two people at once, and across a reload. All 91 scenarios of
slices 1–4 have tests that assert their THENs, 12 of 14 sabotages were caught, and every bad
input I sent answered a 4xx with a plain sentence. F1–F7, F9–F12 from checkpoint 1 are fixed.

Two small things keep it from PASS, both in the value path the brief cares most about:

- **F16:** a formula cell saved without a cached value, as openpyxl (and so pandas) writes it,
  is read as **blank**, so the row is added with the cell empty instead of waiting with "has no
  saved value" (spec: Formulas; "Never lose or silently change a value").
- **F15:** a profile time zone or country the API accepts but can't use makes **every** plan of
  a file with a Date & time or Phone column answer 500 (no internals leak, but a dead end that
  Run again and every re-check inherit, because the defaults are stored on the import).

And F8 from checkpoint 1 is only half fixed: a crashed import now gets a reason, but the line
still shows frozen progress for a minute first.

## Findings

Severity: **high** loses or changes data; **medium** a person hits a dead end or the server
leaks internals; **low** a rough edge the UI already avoids, or wording; **info** worth knowing.

### F15 (medium) A profile time zone or country the code can't read turns every plan into a 500
- Steps: `PATCH /api/me/settings {"timeZone": "Mars/Olympus"}` (200), then plan any file with
  a Date & time column. Same with `{"country": "ZZ"}` and a Phone column.
- Expected: 422 `"Mars/Olympus" isn't a time zone.`, as F5 now does for the per-column choice
  and as `access.readingDefaults` already does for the browser's `x-time-zone` hint (`validZone`).
- Actual: `500 {"message":"Something went wrong on our side…"}` (server log: `RangeError:
  Invalid Date` in `datetime` reader; for the country, libphonenumber throws). No SQL leaks.
  The person can't import such a file again until the profile is fixed, and an import started
  with that profile stores it in `imports.reading_defaults`, so its Run again and its waiting
  rows' re-checks fail the same way. The Settings page offers fixed lists, so this is API-only.
- Cause: `readingDefaults` validates the header hint but trusts `actor.timeZone` and
  `actor.country`; `PATCH /api/me/settings` only checks the country's length.

### F16 (medium) A formula with no saved value, as openpyxl writes it, is read as blank
- Steps: in openpyxl, `cell.value = '=C2*2'` (it writes `<c r="M2"><f>C2*2</f><v /></c>`),
  save, upload, review the column.
- Expected (spec, Formulas): the cell "doesn't fit" with "has no saved value"; its row goes to
  Rows to fix.
- Actual: the review says "All blank · all blank · all 20 fit"; after Import the 19 rows are
  added with the cell `null` (read back from `t_2.c_18`). With the column marked required the
  row would wait with the wrong reason, "is blank".
- Cause: SheetJS returns no cell at all for `<f>…</f><v/>` (`raw.Sheets.Values.M2 ===
  undefined`), so `spreadsheet` never sees a formula to map to `no-saved-value` (its check at
  `index.ts:138` only fires when SheetJS keeps the cell, which it does for its own writer's
  output, the form the test uses). SheetJS's `sheetStubs: true` keeps such cells as stubs with
  their `f`, which would let the mapping fire; the builder should confirm on a real openpyxl
  file rather than one written by SheetJS.

### F8 (low; carried from checkpoint 1) After a crash the line shows stale progress for a minute
- Steps: start a 50,000-row import through the API, `kill -9` the server at "5,000 of 50,000
  imported", restart it on the same port (it answered 200 in 1.5 s), poll the line.
- Expected (design.md §15: "heartbeat and monitor are 10 s"): Interrupted within ~20 s.
- Actual: "Importing · 5,000 of 50,000 imported", unchanged, until **+61.8 s** after the kill,
  then "Interrupted" with "The server stopped during the import. Nothing was saved." Nothing
  half-done: no `tables` row named Killed, no `t_*` table, no `rows_to_fix`, status
  `interrupted` with the reason. So the reason is fixed; the delay is as at checkpoint 1
  (60 s then). Slice 7 proves this path; flagged so it isn't lost.

### F17 (low, test gap) Two Q13 and undo behaviours have no test
- Sabotage S7 (the version check in `editRow` removed, so a stale edit overwrites someone
  else's) and S9 (a row fixed from Rows to fix no longer recorded in `added_records`) passed
  all 195 tests. Q13 is "built beyond the spec" (design.md §16) and undo is slice 6, but the
  conflict is user-visible today (I hit it in two browsers, see Real use) and is one of the
  design's named guarantees (§6), so it deserves a test now.

### F18 (low) A record added from Rows to fix has no import on its history row
- `record_history` for the row I fixed by hand: `kind added, version 1, import_id null`;
  `added_records` does carry the import. `saveWaiting` calls `saveRows(…, {})` without the
  import id. The spec's history line (slice 6) counts these rows as the import's.

### F19 (low) Validation wording names "the request" for path and query parameters
- `GET /api/imports/-1` and `/0` → "Check the request: the request must be a whole number."
  (`fileId must be…` works for bodies); `?limit=0` → "the request must be a whole number"
  (it is too small); `type: "banana"` → "columns.1.type expected kind 'UnionEnum'."; a 101-char
  `q` → "q must be text". All 422, nothing leaks; wording only.

### F20 (info) "Fill all with… the column's default" is not offered
- The spec's Fix a group table offers "the column's default or a value I type"; only a typed
  value is offered (`applyFix` refuses an empty value). Columns have no defaults yet, so nothing
  is wrong today; note for when defaults arrive.

### F21 (info) Column choices are silently ignored once an existing table is chosen for me
- A file whose columns match a table I can import into (half or more) resolves to that table,
  and any `columns.<n>.name/type` in the request are dropped without a word (an existing table
  keeps its own columns). Right by the spec for slice 5, and the wizard shows the destination,
  but it made my own API probes misread the review until I sent `destination: {kind: "new"}`.
  Worth a `problem` or a note in the plan when a choice was ignored.

### Also noted, not findings
- A tie between two spellings of a choice value ("Chennai" ×7, "chennai" ×7 in my file) is
  merged as the first one seen ("Chennai and chennai merged as chennai"); the spec says "the
  most common spelling" and is silent on ties. The builder hit the same tie in their fixture.
- The pane's accessibility tree names the sheet radios and the rule checkboxes "on"; Playwright
  resolves their wrapping labels ("Key", "Required"), so this is the pane's tree, not the page.

## Status of F1–F14

| # | Checkpoint 1 | Now |
|---|---|---|
| F1 | 500 with the id for an unknown or someone else's file | **fixed**: 404 "Not found." for plan and start, for 999999 and for Sam using Siraj's file |
| F2 | 500 with the SQL for an id past int4 | **fixed**: 422 "must be a whole number"; the technical test proves a failing database gives the generic 500 body |
| F3 | 500 with the INSERT for an empty upload | **fixed**: 422 "This file is empty." |
| F4 | 500 "No reader for percent" | **fixed**: percent, email, link… all read; `banana` → 422; `link` without a table → 422 "Choose the table Supplier name links to."; link to table 999999 → 422 "You can't link to that table." |
| F5 | 500 "Invalid Date" for a bad per-column time zone | **fixed** for the column choice (422); **reopened as F15** for the profile |
| F6 | repeated header passed the preview and killed the job | **fixed**: `Name, (blank), Name` → "Name", "Column 2", "Name (2)" (browser and database); a rename to " CODE " beside "Code" → "Two columns are called Code. Give each column its own name.", Next disabled; a job that fails leaves a reason |
| F7 | a table named `""` | **fixed**: "Give the table a name." / "Give every column a name.", plan `canImport: false`, start 422 |
| F8 | stale progress 60 s, no reason | **half**: reason yes; delay still 62 s (see above) |
| F9 | any currency code | **fixed**: `XYZ` → 422 `"XYZ" isn't a currency.` |
| F10 | validation errors carried no message | **fixed**: "Check the request: fileId must be a whole number." (wording gaps in F19) |
| F11 | race wording | **fixed**: loser says "Purchasing already has a table called Race name." and carries `offer: {tableId, label: "Import into Race name"}`; winner Done |
| F12 | preview writes not tested | **fixed**: `F12` technical test snapshots eight counts; sabotage not repeated, the test reads as a real guard |
| F13 | percent stored as text | **fixed**: 0.125 @ `0.0%` → `12.5`, shown 12.5% |
| F14 | docs vs code | **fixed**: `.model({'Imports.Choices', …})` is in `http/imports.ts`; no `guard` and the file says so; §15 and §16 ("Built beyond the spec") added; the job reads `fresh: true`; `imports.reading_defaults` stored (migration 0004); hourly clean-up scheduled and tested |

## Traceability (slices 2–4)

- `bun run trace --verbose`: 153 scenarios, 91 with a test, 62 without, 195 tests (17
  `[technical]`, 0 naming no scenario). The 62 without are all slices 5–7 (existing tables, add
  or update, history, undo, who can import, assign and discuss, who can fix, each import's
  share, automations). Nothing in tasks.md sections 1–4 is uncovered.
- Read in full: the eleven `test/reading-cell-values/*` files, the four `test/rows-to-fix/*`,
  the eight `test/spreadsheet-import/*`, the four technical files and the e2e specs. Each
  scenario's THEN is asserted, not just reached: stored strings and shown text per table row
  (`'12.5'`/`'12.5%'`, `'2021-11-02'`, `['Red','Blue']`, `'+94 44 2345 6789'`), the exact note
  objects and their sentences (`'chennai and Chennai merged as Chennai'`/`'Keep them apart'`,
  `'https:// added to 14 links'`, `'Phones without a code read as India (+91)'`), the reason
  table one case per row plus the two problem formats and the grouped form, link ids compared
  with the record ids `tableNamed` returned (the "key wins" case uses two records), header rows
  and names, destination ranking with the module tie-break, the `Import into Suppliers` offer,
  `'Rows 1–2 above the header and 3 empty rows are not imported'`, the Rows to fix view's
  status/action/cells/problem text, `original: 'n/a'` after an edit, `{saved: 3, stillOpen: 0}`
  plus the three history notes for Round all, `{saved: 2, stillOpen: 3}` for the selection,
  the column's options after Add as an option, `long_text` after Make Long text, a 403 for Asha,
  the discarded row's reason, and the export's cells read back with the real parser.
- Nothing passes vacuously: no describe named after a scenario holds an empty test; the
  wording-only tests sit under their scenario as a second `describe` and assert the sentence.
- One honest limit: `test/harness.ts#tableNamed` calls `records.saveRows` directly (a helper,
  not product code), so "only `saveIntoTable` calls `saveRows`" is true of `src/` only.

## Sabotage (in a separate copy of the clone, one at a time, `bun test` after each, restored with git; `git status` clean after)

| # | One-line break | Caught? | Tests that failed |
|---|---|---|---|
| S1 | Percent: an Excel percent cell not ×100 | yes | 3 "Each Percent case" rows; [technical] every type |
| S2 | Text dates: inferred order swapped | yes | 3 text-date cases; "I see the order"; every type |
| S3 | Choices: spellings never merged | yes | "I'm told about merged spellings"; every type |
| S4 | Links: display column matched before the key | yes | "P-104 … the key wins" |
| S5 | Rows to fix: no re-check of other waiting rows after a save | yes | "A repeated key is checked against the table" |
| S6 | Round all rounds down | yes | "Round all" |
| S7 | A stale edit overwrites another person's (version check removed) | **no** (195 pass) | see F17 |
| S8 | A group fix ignores the selected rows | yes | "Fill only the selected rows" |
| S9 | A fixed row not recorded in `added_records` | **no** (195 pass) | see F17 (slice 6) |
| S10 | Header detection: row 1 always | yes | "A title above the header"; "Rows left out" |
| S11 | Phones never tidied | yes | 3 phone cases; every type |
| S12 | Export drops the Reason column | yes | "Export rows from one import" |
| S13 | Discard drops the reason | yes | "Discard a row" |
| S14 | Repeated headers not renamed | yes | "Blank or repeated headers"; [technical] F6 |

Not sabotaged: "a fixed update row being added instead of updated", because updates arrive in
slice 5 (`records.check` resolves every action to `add` today, and `start` refuses an existing
destination with "Importing into an existing table arrives in slice 5.").

## Real use (production build on port 58046; Siraj in the built-in pane, Asha in Playwright Chromium; my own openpyxl files)

- **Messy workbook** (`messy-vendors.xlsx`: a one-column "Read me" sheet first, "Vendors" with
  a title row, a blank row, headers `Name, (blank), Name, Code, City`, two empty rows among the
  data, V-003 at rows 6 and 10, "Chennai"/"chennai", and a hidden "Archive"): the sheet step
  chose Vendors (32 rows) over the notes sheet and listed Archive "hidden"; the header step said
  "Row 3 is the first row with at least two filled cells", struck rows 1–2 through, clicking
  row 4 gave "Rows 1–3 above the header are not imported. 29 rows of data", row 3 again gave
  1–2 and 30; the destination was "Messy vendors" in Purchasing, renamed Vendors; the columns
  were Name, Column 2, Name (2), Code, City (Single choice, "3 different values", "Chennai and
  chennai merged as chennai" with Keep them apart); ticking Key on Code showed "1 repeated key";
  the preview said "29 will be added · 1 will go to Rows to fix", "Code: is also in row 6 (1)",
  "Rows 1–2 above the header and 2 empty rows are not imported"; Import 29 rows → "29 added ·
  1 sent to Rows to fix"; the table "Rows (29)" with those five column names; row 10 waited and
  already read "Code: “V-003” already exists" (re-checked against the table the moment row 6
  was in). Fixed by hand (Code → V-007, Enter): toast "Row 10 added", "Rows (30)", "Rows to
  fix (0)"; in the database `t_1` row 30 = Vendor 7 / V-007, `rows_to_fix` status added with
  `record_id 30`, 30 `added_records`, and the column design (Code required+unique as the key,
  City options `["Mumbai","Pune","chennai"]`).
- **Every value type** (`every-type.xlsx`, 20 rows written by openpyxl with number formats):
  the review suggested Percent ("Excel percent cells", samples 8.0% · 10.0% · 12.5%), Currency
  ("₹, as most cells show", "1 of 20 don't fit" for the one $ cell), Date for text dates ("Dates
  read as day/month" / Change, decided by 25/12/2020), Date & time ("Times read as India
  Standard Time" / Change, samples to the millisecond), Single choice ("chennai and Chennai
  merged as Chennai"), Multiple choice, URL ("https:// added to 10 links"), Phone ("Phones
  without a code read as India (+91)", "10 phone numbers tidied"), Email, Yes/No, Text with
  "Leading zeros, so Text" for `00043`, and "3 values had spaces around them; trimmed" / Keep
  them for `"  Supplier 1 "`. Plain numbers set to Percent: "Plain numbers read as percentages
  (12.5 = 12.5%)" with Read as fractions; clicking it showed 1250% and "Plain numbers read as
  fractions (0.125 = 12.5%)" with the way back. Preview "19 will be added · 1 will go to Rows
  to fix", "Amount: is in $, not ₹ (1)"; the table showed 8.0% / ₹1,012.50 / 25/12/2020 /
  14/06/2024 09:45:07.250 / Mumbai / Blue / https://acme.in / +91 44 2345 6789 / No / 12.5% /
  00043. Stored (`t_2`): `8`, `1012.50`, `2020-12-25`, `2024-06-14T04:15:07.250Z`, `Chennai`
  for the "chennai" row, `["Blue"]`, `+91 44 2345 6789`, `false`, `12.5`, `00043`; settings
  `decimals 1`, `INR/2`, `timeShownTo milliseconds`, options `["Mumbai","Pune","Chennai"]` and
  `["Blue","Red","Green"]`. The formula column: F16.
- **Rows to fix** (`suppliers-to-fix.xlsx`: n/a and "twelve" ratings, three blank names, 3.5 /
  2.5 / 4.25 quantities, a 300-character note, "Pune" twice; City given fixed options Chennai
  and Mumbai through the wizard's URL state): preview "8 will be added · 12 will go to Rows to
  fix" with five grouped reasons, value reasons before "is blank"; after Import, the tab "Rows
  to fix (12)" offered "Round all 3", "Add Pune as an option", "Fill all with…" and "Make Notes
  Long text". Round all → toast, (9), quantities 4/3/4 stored and three history notes "Quantity
  rounded from …"; Add Pune as an option → "2 saved.", (7), City options now include Pune;
  selecting rows 7 and 12 and "Fill selected" with Unknown → "2 saved, 1 still open.", (5), row
  17 left; "Fill all" → (4); Make Notes Long text → (3), Notes is `long_text`; Discard row 15
  with "not a rating" → (2), the Discarded filter lists row 15 with "twelve" and the reason;
  Export these rows (one import) → `Suppliers to fix - rows to fix.xlsx`, sheet "Rows to fix",
  `Row, Reason, Supplier name, Rating, Quantity, Notes, City` with the two open rows' current
  values; the all-imports export adds `File`. `t_3` ended with 17 rows, every `rows_to_fix`
  status right. The problem/original hover reads "Rating: “three” isn't a whole number / In
  the file: n/a".
- **Two people on one waiting row.** Asha (granted add+edit) changed row 5's Rating to "three"
  in Playwright; Siraj, still holding version 1 in the pane, changed it to 3 and got the toast
  "Someone else changed this row while you were editing it. Your change wasn't saved." and the
  list refreshed to "three". Then both PATCHed row 10 with version 1 in the same 41 ms through
  the API: one 200 (version 2, "abc"), one 409 with that sentence, the stored value the
  winner's.
- **Reload while editing.** A draft "4" typed without Enter and then a reload: gone, "abc"
  still stored, row still open. "4", Enter, and `location.reload()` 60 ms later: after the
  reload the row was gone, "Rows (18)", exactly one "Supplier 9" record, `rows_to_fix`
  version 3 with `record_id 18` (one save, no duplicate).
- **Cancel.** Picked `codes.csv` in the Sales wizard, pressed Cancel: back at Modules, the staged
  file row deleted, no table or import created.
- **CSV leading zeros:** `00042` suggested Text "Leading zeros, so Text", sample `00042`.
- **Same-name race through the API** (two starts into "Race name" at once): one Done, the other
  Interrupted in the same second with the Q14 wording and the "Import into Race name" offer.
- **Dev path:** `bun run dev` on the README's fixed ports (8104/5204, both free at the time):
  Vite ready in 139 ms, `/` 200, `/api/me` through the proxy 401; stopped cleanly.
- Not in slices 1–4 and not built, so not tested: assign and comment (slice 7, no route or UI
  exists; `assignee` is only a filter field), "Add as an option" from the wizard (V5: API test
  and slice 5).

## Bad input (all signed in unless stated; every answer a 4xx with a plain sentence, no 500 except F15)

| Request | Result |
|---|---|
| plan / start with file id 999999; Sam with Siraj's file | 404 "Not found." |
| `GET /api/imports/99999999999`, `/abc`, `/-1`, `/0` | 422 (F19 wording) |
| `GET /api/tables/99999999999` | 404 |
| `PATCH …/rows-to-fix/99999999999` | 422 |
| upload 0-byte `.xlsx`; `.txt`; JPEG bytes as `.xlsx`; no `file` field | 422 "This file is empty." / "This file isn't a spreadsheet…" ×2 / "file must be a file" |
| plan type `banana`; `link` without a table; link to table 999999 | 422 ×3 |
| time zone `Mars/Olympus`; country `ZZ`; currency `XYZ`; `dateOrder: year/day`; `decimals: 11`; `options: [1,2]` | 422 ×6 |
| table name `"   "`; column name `"   "` (plan and start) | plan problem + `canImport false`; start 422 |
| body `not json`; `{}`; `fileId: "abc"`; unauthenticated | 422 "fileId is missing" ×2; 422; 401 "Sign in first." |
| header row 99999 | 200, button disabled; row 2,000,000 → 422 |
| unknown sheet; `columns` keyed `0`, `99`, `abc`; destination existing 999999 | fallback ×4 (999999 → 422 "You can't import into this table.") |
| stamp `designVersion: "x"`; `designVersion: 5` for a new table | 422; 422 "The table changed since your preview; check the preview again." |
| rows-to-fix of table 999999; status `bogus`; fix kind `explode`; discard `rowIds: []`; export of 999999 | 404; 422; 422; 422; 404 |
| `records?limit=0`; `offset=-1`; destinations `q` of 101 chars; `q=%` | 422; 422; 422; 200 `[]` |
| settings `country: ZZZ` | 422; `timeZone: Mars/Olympus` → **200, then F15** |

## Code quality

- **Deep modules, kept.** `cells` (one `readColumn` settles decimals, currency, date order,
  time zone, phone country, percent reading and merged options, then one reader per type;
  `suggestColumn` is the spec's ordered table as data), `spreadsheet` (SheetJS, sniffing, dates,
  CSV hidden; `writeWorkbook` added for exports and tests), `records` (`checkRows`/`saveRows`
  with one seen-keys map over the whole set and `= any($1)` on `fb_norm`), `rows-to-fix`
  (`saveIntoTable`, `editRow`, `applyFix`, `discard`, `exportList`, `listRows`), `imports`
  (`upload`/`plan`/`start`/`get`, with `evaluate` now shared by plan and start and `prepare`
  shared with the job, so the wizard and the job cannot disagree). `http/*` stay thin.
- **The single save path.** In `src/`, `records.saveRows` has exactly two callers, both in
  `rows-to-fix/index.ts`: `saveIntoTable` (imports) and `saveWaiting` (every fix: hand edits
  and group fixes). Both re-read with `readColumn` under the import's stored settings
  (`intentsFor` → `readingRules` + `imports.reading_defaults`), both record `added_records`,
  both call `recheckAffected`. That is one rule set, but two entry points rather than the one
  `saveIntoTable` design.md §2.7 names; the duplication is small (the `added_records` insert
  and the `recheckAffected` call) and the import-id gap in F18 is where it shows. Folding the
  fix path into `saveIntoTable` (the signature already has `{ fixing: rowToFixIds }` in the
  design) would close both.
- **No duplicated rules found.** Reasons, notes, counts and labels all come from
  `shared/wording.ts`; the browser renders what the plan returns and re-implements nothing (the
  wizard is the `ImportChoices` object in the URL, which is why I could drive it by URL).
  `normalise` has its SQL twin and the agreement test. The `RULE_CODES` set exists twice
  (`pipeline.ts` and `rows-to-fix/index.ts`), worth one export.
- **Framework-native.** Named models (`.model`, `t.Ref`) for the two big bodies, `t` on every
  body/params/query with bounded `Id`, three macros, one `.onError` with a friendly validation
  mapper and a generic 500, pg-boss with `fromDrizzle(tx, sql)`, a scheduled clean-up, Eden with
  `parseDate: false`, Drizzle `sql.identifier` for every runtime table. Departures are written
  down and match the code.
- **Worth tightening** (none blocks):
  - `readingDefaults` trusts the profile (F15); validate at `PATCH /api/me/settings` and fall
    back in `readingDefaults` as it does for the header.
  - `spreadsheet` depends on SheetJS keeping formula cells (F16).
  - `applyFix` loads every open row of the table and filters in memory, and `listRows` filters
    the import/problem/assignee in memory too; fine at hundreds of rows, a query later.
  - `recheckAffected` loads every open row of the table and scans their cells on each save.
  - `job.ts` rebuilds `ImportChoices` from `import_columns` by hand (`rule as ResolvedColumn`);
    the stored `rule` is the resolved choice, so this is sound, but a `choicesOf(importId)` in
    `imports/` would give Run again (slice 7) one place to read them.
  - `start` compares only `designVersion` (null for a new table) with the stamp; `toFix` and
    `updated` are carried but unused until slice 5.
  - `exportList` reads `originalCells` for skipped file columns with one extra query per
    export; fine.

## Commands and timings (fresh clone, README order)

| Step | Result | Time |
|---|---|---|
| `git clone` + `git checkout 662755a` | ok, `git status` clean | — |
| `bun install` | exit 0, 309 packages | 1.1 s |
| `.env` from the secrets file, database name rewritten to `fb2_elysia_t_v2chk`; `BETTER_AUTH_SECRET` appended; database created | ok | — |
| `bun run db:migrate` | exit 0 | 0.14 s |
| `bun run seed` | exit 0; `SEED_PASSWORD` generated into `.env` | 0.34 s |
| `bun test` | exit 0; **195 pass, 0 fail**, 344 expect() calls, 28 files | 11.4 s |
| `bun run typecheck` | exit 0 | 1.3 s |
| `bun run test:e2e` | exit 0; **7 passed** (sign-in setup ×3, slices 1–4) on a free port with its own database | 14.0 s |
| `bun run trace --verbose` | exit 0; 153 / 91 / 62; 0 orphan tests | 11.4 s |
| `bun run build` | exit 0 | 0.3 s (Vite "built in 150 ms") |
| `bun run dev` | Vite ready 139 ms; UI 200, proxy 401 | — |
| `git status --porcelain` after all of the above | empty | — |
| `NODE_ENV=production PORT=58046 bun src/server/index.ts` | answering in under 2 s; restart after `kill -9` answered in 1.5 s | — |
| 50,000-row plan (API) | "50,000 will be added" | 414 ms |
| sabotage runs (14 × `bun test`) | 11.3–11.6 s each | — |

(The four check commands ran concurrently.)

## Cleanup

Database `fb2_elysia_t_v2chk` dropped; my production server (pids 8028, then 18719 after the
kill test), the CORS file server for my test files, the brief `bun run dev` pair and a second
production server used for one probe were stopped; the Playwright browser closed; the scratch
clone, its sabotage copy and my generated files deleted (everything lived under one scratch
folder of my own, `scratchpad/v2verify`, so nothing outside it was touched). Only this file is
committed.
