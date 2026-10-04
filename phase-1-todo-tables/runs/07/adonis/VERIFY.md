# AdonisJS change 07 (Tables from Excel or on screen): verification

- Date: 2026-09-29
- Source: `featherbase-stack-implementations/adonis`, branch `claude/adonis-tables`, HEAD **0bed47b** ("Change 07: progress entry, spreadsheet date decision recorded (gap 46)"). Confirmed on the branch ref and in the clone.
- Fresh clone: `scratchpad/verify-adonis-07` (did not exist before). Removed afterwards. A second short-lived clone at the same path was used at the end to open the failed-rows download, then removed too.
- Environment: Node 24.12.0, npm 11.6.2, Homebrew PostgreSQL 17 on :5432. Throwaway databases `todo_adonis_t_v07` and `todo_adonis_t_v07b`, both dropped. `todo_adonis_dev` was not touched.
- Ports: one OS-picked port (60568) for the dev server and the production start. The owner previews on 8101/8103/8113 and other sessions' processes were left alone.
- Browser: Playwright 1.63 + Chromium from `acceptance/node_modules`, driven by role and accessible name. axe from the clone's `@axe-core/playwright` with tags wcag2a/aa, 21a/aa, 22aa. Spreadsheets were generated independently with openpyxl (`evidence/gen.py`), and every download was opened with openpyxl.
- Specs: the branch's `openspec/changes/` 01–08 (without design.md and tasks.md) and `ENGINEERING.md` are **identical** to the canonical ones (`diff -r` is empty).

Two of my own slips, both harmless: (1) I passed a URL to `createdb`, which made a database named after the URL; I dropped it right away. (2) The first `npm run migrate` ran in a shell where I had sourced the admin env, so the shell's `DATABASE_URL` (the real `todo_adonis`) won over `.env`, as the README says it does. It reported "Already up to date" and changed nothing; the before/after comparison below confirms this. After that I never exported the admin URL again.

## Verdict: **NOT YET**

Every change-07 scenario works in a real browser, and several of Elysia's failures do **not** happen here: flagged values export as typed (F2), the Single choice editor keeps its value on Enter, Enter (F3), and the upload review passes contrast (F7). The time-zone claim holds under three TZ values. The retype rehearsal and removal count work as designed. Seven problems remain. Three are repeats of Elysia's (phones rewritten, NUL gives 500, silent rounding). Three are focus and interaction losses in the new UI. One is a gap in the published API document.

### FAIL 1: phone numbers are suggested as Whole number, "all 120 fit", and rewritten (Elysia F1, repeated)

My supplier sheet's Phone column holds `+91 98000 40001` and so on. The review suggests **Whole number** and says **"all 120 fit"** (`32-import-review.png`). If the suggestion is accepted, the column is `bigint` and holds `919800040002`: the `+` and the spaces are gone (checked in `m_lab.phones` from `phones.xlsx`; `phones.csv` infers the same). The cause is `parseNumber` stripping spaces and accepting a leading `+`. Inference tries Whole number before anything phone-like, and Phone isn't in the inference order at all. The unit test parses `+91 98400 12345` as a Phone *value* but never tests inference on it. Leading zeros are fine: `00001` codes and `00601` zips stay Text, noted "leading zeros kept as text".

### FAIL 2: NUL in record values, flagged text, choice options, comments, search and import files is a 500 (Elysia F5, repeated)

Each of these returns 500 `{"errors":[{"message":"Internal server error"}]}`:
- `POST` and `PATCH /api/tables/:id/records` with `"name":"Bolt\u0000"`;
- a NUL in `flagged`;
- a Single choice option name with a NUL (`POST /api/tables`);
- a comment body;
- `?search=a%00`;
- a filter value.

Uploading a CSV with a NUL in a cell (`evidence/nul.csv`) is also a 500: PostgreSQL rejects it when the import session is stored (`22P05 unsupported Unicode escape sequence`). Nothing internal leaks. Table, module and column names answer 422 (with the message "A name can't contain line breaks"), and todos still answer 422 for NUL (checklist #5).

### FAIL 3: numbers past about 15 significant digits are silently rounded (Elysia F6, repeated)

Number, Currency and Percent go through JavaScript `Number`:
- `12345678901234567.891` in Number is stored as `12345678901234568`;
- `1234567890123456.78` in Currency (fits `numeric(18,2)`) is stored as `1234567890123456.80`;
- Percent: the same.

All of these return 201 with no flag. It happens through the API, as `flagged` text (which is re-parsed and saved rounded instead of staying flagged), in the **record form** (Amount saved as `12345678901234568`) and in the **grid** (cell shows `…,456.8`). Only Whole number past 2^53 is handled well: it is refused in `fields` and kept flagged in `flagged`.

### FAIL 4: closing a dialog or panel drops focus to `<body>` (Elysia F4, repeated and wider)

Keyboard only, each checked after a 1.5 s settle:
- the record form closed with Escape;
- the record form closed with Close;
- New record, then Escape;
- the conflict notice's **Keep mine** and **Keep theirs**;
- on Change table: the retype rehearsal's **Cancel** and **Change type, keep 2 flagged**, and **Remove Joined and 5 values**.

In every case focus ends on `<body>`, so a keyboard user starts again at the top of the page. Opening the form from the row number by keyboard (arrow to the number, then Space or Enter) works. No test checks focus after these actions.

### FAIL 5: the conflict cell shows the other person's value twice, not mine

The requirement says "the conflict is shown on the cell with both values". Ann's grid was loaded, then Sam changed Coastal Supply's rating 5 → 4, and Ann typed 1. The **cell** reads **`4 · sam@example.com: 4`**. The notice above the grid is right: "sam@example.com changed it to **4**; yours is **1**", with Keep mine and Keep theirs (`20-conflict.png`). Keep mine saved 1 as Ann (v3), and Keep theirs kept Sam's 2. So the choice works, but the cell never shows my value. The builder's browser test pins this: after typing 5, it asserts the cell text is `'4\n· sam@example.com: 4'` (`tests/browser/tables.spec.ts`). The status line also still says "Saved" while the save was refused.

### FAIL 6: the import page loses the first click after an edit, and a quick second change undoes the first

The import page saves each choice with a `PATCH` when a field changes or loses focus.
- **Lost click.** Type a table name, then click **Import**: only the name's PATCH is sent. The import click is dropped. Nothing is imported and nothing says so. Reproduced on a fresh upload: no "Alpha contacts" table. **Check before importing** is dropped the same way. It also happens by keyboard when Enter lands within about 0.1 s of the save. Clicking a second time works. With no edit first, or 2 s after a change, the first click works (`b21`/`b23` timings: `click → PATCH`, no `dry-run` request).
- **Lost choice.** In update mode, choose **Match on: Code** and then quickly set **Note goes into: A new column**. The Match on choice is lost, on screen and after a reload. The dry run then says "Choose the column rows are matched on". The second PATCH is built from state that didn't yet include the first.

Nothing is written wrongly, but the page's primary actions silently do nothing on the first try.

### FAIL 7: the published document doesn't say how to filter or sort a table

The technical requirement is that list with filter, sort and paging is "described in the published API document". The per-table `GET /api/tables/{id}/records` lists `filters` and `sorts` only as `{"type":"string"}`, with no description. The operator ids (`eq`, `lt`, `gt`, `is`, `contains`…) appear nowhere in the document. The filter object shape (`columnId`, `operator`, `value`) appears only in other operations' schemas. The scenario itself passes: a client adds and lists rows using only the document, and it is valid by Hyperjump's OAS 3.1 `schema-base` and swagger-parser. But a client can't filter or sort from the document alone. On top of that, an unknown `columnId` in `filters` or `sorts` is silently ignored, so every row comes back.

### Elysia's probes re-run on AdonisJS

| Elysia finding | AdonisJS |
|---|---|
| F1 phones as Whole number, honest fit count | **Repeats** (FAIL 1) |
| F2 flagged values in export | **Passes.** "four", "n/a", "lots", "free", "half", "Nowhere", "31/02/2024", "soon" export as the typed text in .csv and as text cells in .xlsx (`evidence/f2-export*.{csv,xlsx}`) |
| F3 Single choice Enter, Enter | **Passes.** Enter opens a native select with **North** selected; a second Enter keeps North (API version unchanged) and moves down one row. It doesn't open a second editor. |
| F4 focus after closing the form | **Repeats**, wider (FAIL 4) |
| F5 NUL | **Repeats**, wider (FAIL 2) |
| F6 precision | **Repeats** (FAIL 3) |
| F7 upload review contrast | **Passes.** axe finds 0 in light and dark. Sample chips are oklch 0.46 on 0.97 (about 6.5:1) and 0.75 on 0.269 in dark (about 6.8:1) |

## 1. README from a fresh clone

| Step | Exit | Time |
|---|---|---|
| `npm ci` | 0 | 4 s |
| `npx playwright install chromium` | 0 | 0 s (already installed) |
| `cp .env.example .env` + `node ace generate:key` | 0 | 1 s |
| set `DATABASE_URL`, create the database | — | (throwaway `todo_adonis_t_v07`) |
| `npm run migrate` | 0 | <1 s (7 migrations, 143 ms) |
| `npm run check` | 0 | 13 s (tsc ×2, eslint, openspec 8 passed) |
| `npm test` | 0 | ~2 min, **252 passed (252)** |
| `npm run dev` | running | `/health/ready` 200 `{"ready":true}` |

- `git status --porcelain` was empty after the README steps, after the dev runs, after the sabotage runs and after `npm run build`. The suite left no `todo_adonis_t_*` databases behind.
- Change-07 test files: `tests/functional/tables_api.spec.ts`, `imports_api.spec.ts`, `tests/browser/tables.spec.ts`, `imports.spec.ts` (41 tests together), plus `tests/unit/field_types.spec.ts`.

## 2. Change-07 scenarios in the browser

| Scenario / point | Result | Evidence |
|---|---|---|
| *Design a table on screen*: Suppliers in new module Purchasing, Name (Text, required), Rating (Whole number), Active (Yes/No), plus Phone, Region (options), Email, Amount, Joined | PASS | sidebar "Tables › Purchasing › Suppliers", grid with those columns, "0 rows" (`03`) |
| Pasted header row `Code⇥Name⇥Price⇥Stock` + 3 rows → Products in new module Sales | PASS | "Use these columns" → Text, Text, Number, Whole number; Price retyped to Currency |
| File → sheet choice | PASS | "Choose a sheet…" preselected: Cover (2 rows), Suppliers (124 rows), "Old data (1 rows) (hidden)" |
| Header row under two title rows and a blank row | PASS | "Row 4: Code, Name, Active" detected; rows 1–10 selectable; "120 rows under the header" |
| Suggested types with samples and "N of M don't fit" | PASS except FAIL 1 | Code/Pin Text (leading zeros); Active Yes/No; Email Email; Rating Whole number "3 of 120 values don't fit"; Joined (DD/MM text) Date; Region Single choice (4 values); Since (date cells) Date; **Phone Whole number "all 120 fit"** |
| Override a suggestion | PASS | Rating → Text shows "Checked when you run the dry run" (no count until then) |
| Dry run, import good rows, failed rows by sheet row number | PASS | "117 will be added, 3 will fail": Rows 19, 64, 106 with "Rating: "n/a" isn't a number"; then "117 were added, 3 failed" |
| Download failed rows | PASS | UI link and API: sheet "Failed rows", `Row` 19/64/106, all 10 original columns and `Reason` (`evidence/failed-rows-*.xlsx`) |
| *Update prices* into Products, matching on Code | PASS | dry run "3 will be updated, 1 matched nothing; Rows that matched nothing: 5". After import: P001 price 120.50 with stock 50 **kept** (blank), P002 stock 40 with price kept, P003 both; Note → "A new column" added only by the real import, not by the dry run |
| *Change a column's type* Rating Text → Whole number with 2 × "n/a" | PASS | "3 values will convert; 2 won't", each named ("Row #2: n/a isn't a number"), Cancel / "Change type, keep 2 flagged". **Cancel puts the Type back to Text**. In the DB: `rating bigint`, rows 2 and 4 hold `flagged {"rating":"n/a"}` (`24`) |
| Rename keeps data; reorder; remove names the loss | PASS | Region → Area: same values. Move Joined up. "Remove Joined? 5 values in Joined will be lost", with the button "Remove Joined and 5 values" (`25`). API: remove needs `confirm` = the current count; a stale count gets 409 |
| Grid: arrows, Tab, Enter, type to replace, Escape, Enter edits keeping the value, Space on Yes/No | PASS | checked by `aria-activedescendant` row/column after each key and by the API |
| Flagged value stays visible | PASS | "four" in Rating: `aria-invalid`, description "Doesn't fit Whole number: kept as typed, fix it when you can" (`12`) |
| Undo | PASS | ⌘Z restored 3, saved (API v3) |
| Copy a range out | PASS | clipboard `"Acme Traders\t3\nBharat Metals\t20"` |
| *Paste from Excel*: 3×4 past the last row | PASS | "Add rows for the paste? The pasted cells run 1 row past the last row." with "Paste without adding rows" / "Add 1 row"; "four" flagged in place; the new record created (`13`, `14`) |
| Add row; one add creates one | PASS | Add row + Enter + name + Enter Enter, with and without a 1 s delayed POST: exactly one record each time. A row without its required Name stays a draft ("New") and isn't saved |
| Open a row → form | PASS | clicking the row number opens it; by keyboard, the arrow to the number then Space or Enter |
| *Two people edit one record* | PASS with FAIL 5 | notice with both values, Keep mine / Keep theirs work; the cell doesn't show mine |
| *Arrange a table* | PASS | toolbar "Filter (1) · Sort (2) · Hide fields (1) · 4 rows", in order Rating then Name; identical after reload; Sam sees his default (9 rows) |
| Filter operators per type | PASS | Yes/No: is yes/is no. Whole number: = ≠ < ≤ > ≥ empty/not. Choice: is, is not, is any of, empty/not. Date: is, before, after, on or before, on or after, empty/not. Phone/Text: contains, doesn't contain, is, is not, empty/not |
| Form: control per type, inline errors, create | PASS | switch, select, ₹/number inputs, date; a bad email gets `aria-invalid` + ""acme at mail" isn't an email address" and isn't saved; ID, Created and Modified shown |
| *Comment on a record* + history | PASS | "ann@example.com · 29 Sept 2026, 8:36 pm · Called about delays" above "Changed Rating four → 3" in one timeline (`23`) |
| *Export active suppliers* (.xlsx and .csv) | PASS | both hold exactly the 4 visible rows and 7 visible columns in view order, without Phone. xlsx: whole numbers `0`, booleans, text; csv: display text with a BOM |

## 3. Technical spec, API and Rules at a glance

- *Look in the database*: PASS. `m_purchasing.suppliers`: `name text` with `CHECK (name IS NOT NULL OR flagged ? 'name')`, `rating bigint`, `active boolean`, `phone/region/email text`, `amount numeric`, `joined date`. System columns: id (identity), version, created/updated at/by (FK users, SET NULL) and `flagged jsonb`. `m_purchasing.orders`: `numeric(18,2)`, `text[]`, `jsonb` (attachment), `timestamptz`, a UNIQUE index for a unique column, and a link `bigint` FK to `suppliers` `ON DELETE SET NULL`. There are no CHECKs for Email/Phone/choice patterns; those are enforced by the app only.
- *Use a new table through the API*: PASS for the scenario (FAIL 7 for filters). A new table is in `/api/openapi.json` (3.1.0) at once, with a `fields` schema per column (choice as `enum`). Add 201; list with a valid filter returns the right row. Errors: malformed JSON 400; unknown route, table or record 404; huge or 2^31 ids 404; unknown field 422 naming it; wrong type 422; required 422; duplicate unique 422 naming the column; duplicate table name 422; bad export format 422; not a spreadsheet 422; signed out 401; stale `version` 409; a `PATCH` without `version` overwrites (by design).
- **Dry run** = the real import in a transaction that is rolled back, with a savepoint per row. It leaves no rows, tables, columns, modules or schemas behind (table/column/module/history counts and `m_*` schemas identical before and after). It **does** advance sequences: `data_tables_id_seq`, `data_columns_id_seq`, `record_history_id_seq`, and **the target table's record id sequence**. After two dry runs of 30 rows into Phones, the real import's records got ids **90–119** (30–89 skipped). The ids are shown in the form ("ID 90"), so users see gaps. This is a UX point, not a FAIL.
- **Time zones**: PASS. `dates.xlsx` (date cells and date-time cells) was imported and exported under server `TZ=UTC`, `Asia/Kolkata` and `America/Los_Angeles`, each confirmed on the listening process. The API values, the CSV (`14/06/2024`, `14/06/2024 23:45 UTC`) and the xlsx date cells were identical in all three, and tables imported under UTC and Kolkata exported identically under LA. A date written through the API under LA is stored as the same day. The browser ran in Asia/Kolkata.
- Rules at a glance: rehearsal before commit PASS; business words PASS; comments, history, id and audit columns PASS; "never lose or silently change a value" **FAIL** (FAILs 1 and 3).

## 4. Regressions 01–06

The whole suite passes, earlier changes' tests included. By hand: a NUL todo title is 422, malformed JSON 400, bad ids 404. The sidebar, tabs and dark theme work with the Tables section.

## 5. axe (WCAG 2.2 AA), light and dark

| Page | Light | Dark |
|---|---|---|
| Designer | 0 | 0 |
| Grid with the Filter popover open; grid with the active cell on a flag; Probe grid with many flagged cells; grid with a conflict | 0 / 0 / 0 / 0 | 0 / 0 / 0 / — |
| Record form | 0 | 0 |
| Change table; retype rehearsal dialog | 0 / 0 | 0 / 0 |
| Upload review (open session; after import); import into existing after the dry run | 0 / 0 / 0 | 0 / 0 / 0 |

Dark was confirmed by pixel colours (background 10,10,10).

## 6. Break-the-behaviour (scratch clone, restored each time)

| # | Sabotage | Caught by | Result |
|---|---|---|---|
| 1 | a retype removes non-converting values from `flagged` (`designer.ts`, `CASE WHEN true`) | *Change a column's type* (functional and browser) | **caught**, 2 failed |
| 2 | the version check disabled (`records.ts`) | *Two people edit one record* (functional: 200 ≠ 409; browser: no notice) | **caught**, 2 failed |
| 3 | blank import cells overwrite in update mode (`imports.ts`) | *Update prices* | **caught**, 1 failed |

Baseline for the same four files: 41 passed.

## 7. Traceability

- **Scenarios → tests:** every change-07 scenario (9 user, 2 technical) has a test named after it, in the API suite, the browser suite or both, asserted by outcome: counts, row numbers, the opened download, DB column types, the document validated with Ajv, and whether the dry run keeps nothing.
- **MUSTs or probes with no test:**
  - phone-like numbers in inference (FAIL 1);
  - NUL in record values or imports (FAIL 2);
  - number precision (FAIL 3);
  - focus after closing the form, dialogs or the conflict notice (FAIL 4);
  - the conflict cell showing my value (FAIL 5; the test pins the wrong text);
  - the import page's lost click and lost choice (FAIL 6);
  - how filters are described in the document (FAIL 7);
  - exporting flagged values (passes, but untested);
  - sequences after a dry run.
- **Tests → spec:** tests are named after scenarios or requirement text. design.md has a **"Built beyond the spec"** list of 11 rows: header column menu, redo and Delete, draft rows, link titles on paste, title column, delete from the form, kept import sessions, new columns from an import, the CSV BOM, module/table/removal-count operations, and downloading and removing attachments.
- **Raised by the builder** (`docs/spec-changes-for-upstream.md` 07, items 34–46): Number vs Whole number in the import scenario; what "N of M" counts; which row number; update-mode edge cases; whether a flagged value is "there" for Required; undo scope; **Date & time shown and typed in UTC**; search scope; pasting into links; CSV format; renaming the DB column; who may change designs; spreadsheet dates without a time zone. These are for the owner, not FAILs.

## 8. Framework vs hand-rolled (FRAMEWORK-USAGE.md checked against imports)

The document matches the code:
- **Framework and ecosystem:**
  - Lucid migration and models for the metadata;
  - `db.transaction` / `trx.transaction()` savepoints and `rawQuery` DDL with `SET LOCAL lock_timeout = '5s'`;
  - `to_jsonb` / `jsonb_populate_record` for typed reads and writes;
  - VineJS (`vine.file({ size: '10mb', extnames })`, `vine.union` for the import destination);
  - `@adonisjs/drive` (`moveToDisk`, `getStream`, `delete`) for uploads;
  - Inertia pages;
  - shadcn/ui (alert-dialog, dropdown-menu, popover, sheet, switch, tabs, native-select…);
  - `@tanstack/react-virtual`;
  - SheetJS 0.20.3 from the vendor CDN tarball.
- **Hand-rolled:**
  - the field-type registry (`shared/field_types.ts`, 760 lines) and inference (`shared/infer.ts`);
  - filter SQL;
  - the retype rehearsal;
  - the per-table OpenAPI paths and response checks;
  - in the grid, keyboard, selection, TSV clipboard, undo, per-record save queue and conflicts (`inertia/tables/grid/`, about 1,900 lines).

  design.md explains why TanStack Table was dropped (v9's store API added more than it saved). FAILs 1 and 3 sit in the registry's parser, FAILs 4–5 in the hand-rolled grid and panels, FAIL 6 in the import page's save-on-change, and FAIL 7 in the hand-rolled document.

## 9. UX points (not FAILs)

- A dry run skips record ids (see §3).
- The retype doesn't bump record versions, so a grid loaded before the retype can still save to those records.
- While records load, the old rows and count stay with no busy state. When loading fails (500 or no network), the old rows and count stay with **no error**: a search for "Bharat" still shows "Acme Traders · 1 row" (`40-failed-load.png`). This is the open observation #17.
- If a write sends both a value and flagged text for the same column, the flagged text is silently dropped.
- The designer has no field for a column's **description** or choice **colours** (both are in the proposal's Data block); options are one comma-separated box.
- Copy: "Add a Email column", "Old data (1 rows) (hidden)".
- On *Upload a file*, the empty designer (Table name, Columns, Create table) still shows below the upload box.
- The import preview table shows only the first 8 of 10 columns; the review list has all 10.
- A real date cell gets the note "read as day/month/year", which only applies to text dates.
- In the failed-rows file, a date cell comes back as the text `2023-01-16`, not a date.
- **Match on** isn't preselected, even when a file column maps to a unique-looking column of the same name.
- Pasting `0123` into Phone flags it. Amount shows Indian grouping in the grid (`1,23,45,67,89,…`).
- Record writes don't take an `Idempotency-Key` (the todos API does); the grid's one-add-one-record holds anyway.
- Dev command: `npm run dev` (`ace serve --hmr`) **doesn't stop on SIGTERM**. The server child exits and `ace serve` starts a new one on the same port. Two of my own dev servers survived that way until SIGKILL. Ctrl+C (SIGINT) stops everything in 0.07 s. The production start (`node bin/server.js`) stops on SIGTERM in 0.14 s, frees the port, and after a restart on the same port the data is there (checklist #8 PASS on the documented path).

## 10. Screenshots and files

`scratchpad/screens-adonis-07/`:
- `01`–`41`: designer, grid, choice editor, flag, paste prompt, form, comment, conflict, arranged view, retype rehearsal, remove, import sheet/review/dry run/imported, update dry run, failed load;
- `axe-{light,dark}-*.png` for the 10 scanned states;
- `evidence/`: the generated `suppliers.xlsx`, `phones.xlsx/.csv`, `prices.xlsx`, `dates.xlsx`, `nul.csv` and `gen.py`, plus every download: flagged exports, UI exports, TZ exports and the failed-rows files.

## 11. Real database check

`todo_adonis` before and after: users 2, projects 2, todos 9, stars 0; `data_modules`, `data_tables`, `data_columns`, `import_sessions`, `record_comments`, `record_history` and `table_view_settings` all 0 rows; 7 migrations (last `…_create_data_tables_table`); schema `public` only (no `m_*`); md5 of every todo and user row identical. **Unchanged.** `todo_adonis_dev` was not opened.

## 12. Timeline (commit times, +0530)

| Event | Time |
|---|---|
| Canonical change 07 spec + prototype merged into the branch (a039299 / 4dc5170) | 17:19:46 / 17:19:57 |
| Change 06 accepted on the branch (105b71e) | 18:49:08 |
| 8385d2e design | 18:52:53 |
| 0ad0bda registry, real tables in module schemas, safe schema changes, records API | 19:10:58 |
| 9b48857 midpoint: designer, grid, arrange, form | 19:41:29 |
| 4a1b3fb import and export | 19:55:12 |
| 6325fe8 time-zone-free spreadsheet dates, flagged text wins over empty; docs | 20:10:11 |
| 0aec9db screenshots retaken | 20:11:28 |
| **0bed47b** progress entry | 20:16:26 |

That is about **1 h 24 min** from the first change-07 commit to ready (1 h 27 min after change 06 was accepted), for 120 files and +17,986 / −225 lines (screenshots included). No builder transcript was consulted, so output tokens and setup-versus-other time are not known.

## 13. Cleanup

My dev servers and the production start were stopped, and port 60568 was checked free. Two strays of my own from `ace serve` surviving SIGTERM were found and killed (§9). `todo_adonis_t_v07` and `todo_adonis_t_v07b` were dropped, and the accidental URL-named database was dropped straight away. Both clones were removed. Left in place as not mine: `ace serve`/server processes from 16:32–17:02 and 19:24, the Elysia session's Chromium, and an older URL-named database (oid 2856596) that predates this run.
