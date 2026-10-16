# Elysia change 07 (Tables from Excel or on screen): verification

- Date: 2026-09-29
- Source: `featherbase-stack-implementations/elysia`, branch `claude/elysia-tables`, HEAD **068b982** ("Change 07: progress entry and checklist results"). Confirmed on the branch ref and in the clone.
- Fresh clone: `scratchpad/verify-elysia-07` (did not exist before). Removed afterwards.
- Environment: Bun 1.3.9, Homebrew PostgreSQL 17 on :5432. The verifier's own throwaway database was `todo_elysia_t_v07` (dropped at the end). `todo_elysia`, `todo_elysia_dev` and `todo_elysia_t_preview07` were not touched.
- Ports: all OS-picked (56132 production start; 63482/63483 dev API and Vite). All were checked free at the end. The owner preview on 8113 (someone else's `bun`) was left alone.
- Browser: Playwright 1.63 + Chromium from `acceptance/node_modules`, driven by role and name. axe from the clone's `@axe-core/playwright` with tags wcag2a/aa, 21a/aa, 22aa. The spreadsheets were generated independently with openpyxl, and every download was opened with openpyxl.
- Specs: the branch's `openspec/changes/07-tables/` (without design.md and tasks.md), changes 01–06 and `ENGINEERING.md` are **identical** to the canonical ones (`diff -r` is empty).

## Verdict: **NOT YET**

Every change-07 scenario works in a real browser, and the build is broad and solid: one designer with three ways in, real typed tables per module schema, rehearsed retypes, a real ARIA grid, per-person views, a valid per-table OpenAPI document. The blockers are four breaks of the change's own rule, *never lose or silently change a value* (F1, F2, F3, F6), plus a focus loss (F4), a 500 on NUL (F5) and one contrast failure (F7).

### F1: phone numbers are imported as Whole numbers and rewritten, with "All 120 fit"

My supplier sheet's Phone column holds values such as `+91 98000 40000`. The review suggests **Whole number** and says **"All 120 fit"**. If the suggestion is accepted, the table stores `919800040000`: the `+` and the spaces are gone. Checked in `purchasing.phone_check`, ids 1–2. The Whole number parser accepts a leading `+` and space-grouped digits, and inference tries Whole number before Phone. The builder's inference test only uses hyphenated numbers (`044-2345 6789`), so it misses this. The Rules at a glance say "Never lose or silently change a value", and here the review screen also says nothing is at risk. Overriding the type to Phone keeps the values exactly.

### F2: exported flagged values become `NaN` / `#NUM!`

In Suppliers, "four" is kept and flagged in the Whole number column Rating. Export writes it as `NaN` in the .csv and as an error cell `#NUM!` in the .xlsx (files in `screens-elysia-07/evidence/t1-*`). The grid shows "four", so the export doesn't hold what I see, and the kept value is lost in the file. Flagged values in Text-based columns (Email, Single choice) export correctly. No test covers exporting a flagged value.

### F3: in the Single choice editor, Enter then Enter erases the value

On a Region cell showing "North", Enter opens the picker. It highlights **"No value"**, not the current value, and the search box is empty. A second Enter saves **empty** (checked with the API: `region = null`). The same keypress then also opens the picker on the next row (`26-choice-enter-enter.png`). Undo brings North back. Separately, typing after Enter adds to the old text, so "South" + "We" becomes a flagged "SouthWe". Typing straight on the cell (type to replace) works.

### F4: closing the record form drops focus to `<body>`

This happens after Escape, after Close, and after New record → Escape (each checked after a 1.5 s settle). A keyboard user is sent back to the top of the page and has to Tab through the sidebar again. It is the same class of problem as change 06's F1. Opening the form from the row number by keyboard works.

### F5: NUL in any record value is a 500

`POST` or `PATCH /api/data/sales/products` with `"name":"Bolt\u0000"` returns 500 `{"error":"Something went wrong"}`. So do `POST /api/tables` with a NUL in the name, a NUL in `flagged`, and a NUL in an import row. The server log shows `PostgresError: unsupported Unicode escape sequence`. Nothing internal leaks. Todos still answer 422 for NUL (checklist #5).

### F6: numbers past about 15 significant digits are silently rounded

Number, Currency and Percent are parsed through JavaScript `Number`. `12345678901234567.891` is stored as `12345678901234568`, and `1234567890123456.78` (Currency, which fits `numeric(18,2)`) as `…456.80`. Both return 201 with no flag. design.md says Number is stored as an "exact" string. This is an edge case for business data, but it is still a silent change.

### F7: contrast of the sample chips on the upload review (light mode)

The sample values under each column are `#737373` on `#f5f5f5`, which is **4.34:1** for 12 px text (axe `color-contrast`, 21 nodes). This is the same colour pair as change 06's F3, used in a new place. Dark mode passes.

## 1. README from a fresh clone

| Step | Exit | Time |
|---|---|---|
| `bun install --frozen-lockfile` | 0 | 1 s |
| `bunx playwright install chromium` | 0 | 1 s |
| `bun run db:migrate` (throwaway DB) | 0 | <1 s, "Migrations applied" |
| `bun run build` | 0 | 2 s |
| `bun run check` | 0 | 2 s (tsc + openspec 8 passed) |
| `bun run test` | 0 | 87 s: **API 80 pass / 0 fail; browser 110 passed** (91 → 110) |
| `bun run start` (OS-picked port) | running | `{"ready":true}` |

- `git status --porcelain` was empty after the README steps, the dev run and the sabotage runs. The suite left no `todo_elysia_t_*` databases behind.
- Dev: `dev:server` (`PORT`) + `dev:web` (`WEB_PORT`, configurable since 3f038ca). Signed in through Vite, the Supplier master grid loaded with Ann's saved arrangement. The console showed only the expected 401s.
- Observation: the README still says "Changes 1 to 6 are implemented … **Change 7 is not.**", although it documents tables further down.

## 2. Change-07 scenarios in the browser

| Scenario / point | Result | Evidence |
|---|---|---|
| *Design a table on screen*: Suppliers in new module Purchasing; Name (Text, required), Rating (Whole number), Active (Yes/No) plus Phone, Email, Region | PASS | sidebar "Tables › Purchasing › Suppliers", grid with those columns, 0 rows (`02`) |
| Pasted header row `Code⇥Name⇥Price⇥Stock` → Products in new module Sales | PASS | "Use these columns" filled 4 columns; retyped to Currency/Whole number; appears under Sales (`03`) |
| File → sheet choice | PASS | 3 sheets, nothing chosen for me: Cover, Suppliers, "Old data (hidden)" (`04`) |
| Header row under two title rows and a blank row | PASS | "Row 4: Code, Name, Active" detected, and every row is selectable |
| Suggested types with samples and "N of M don't fit" | PASS except F1 | Code (leading zeros) Text; Active Yes/No; Email "2 of 120 values don't fit"; Rating Whole number "3 of 120"; Joined (DD/MM text) Date; Region Single choice (4 options); **Phone → Whole number** (F1) (`05`) |
| Override a suggestion | PASS | Rating → Text: "All 120 fit", and the dry run changes to 118/2. Back to Whole number: 115/5 |
| Dry run, then good rows imported, failed rows by sheet row number | PASS | "115 will import, 5 will fail": Rows 15, 25, 60, 85, 102 with reasons. After import there are 115 records |
| Download failed rows | PASS | opened the file: sheet "Failed rows", 5 rows with the original cells, a `Row` column (15…102) and a `Reason` |
| DD/MM dates, leading zeros | PASS | `14/06/2024` → 2024-06-14; code `00042` kept as text |
| *Update prices*: import into Products, matching on Code | PASS | mapping shown per file column with samples; Note → "Add as a new column"; dry run "0 to add, 3 to update, 1 unmatched"; after import P001 price 120.50 with stock 50 **kept** (blank), P002 stock 40 with price kept, "Row 5: no record with Code “P999”" (`07`, `08`) |
| *Change a column's type*: Grade Text → Whole number with 2 × "n/a" | PASS | rehearsal "4 values will convert. 2 won't…", with each one named ("00002: “n/a”…"), then Cancel / "Change and keep 2 flagged". In the DB, `grade bigint`, and records 2 and 5 hold `flagged_values {"28":"n/a"}` (`10`) |
| Rename keeps data; reorder; remove names the loss | PASS | Region → Area: same values in the DB. Move Phone up. "Remove Joined? Its 115 values will be lost", with Remove enabled only after typing "Joined" (`11`) |
| Grid: arrows, Tab / Shift+Tab, Enter commits and moves down, type to replace, Escape cancels, Enter edits | PASS | checked by the active cell's row/column after each key |
| Per-type editors | PASS except F3 | text, `date`, `datetime-local`, textarea (Long text), `url`, link picker, choice list, multi-choice pills; Space toggles Yes/No |
| Flagged value stays visible | PASS | "n/a" in Rating kept: `aria-invalid`, description "Doesn't fit Whole number; kept as typed", red cell (`13`) |
| Undo | PASS | ⌘Z restored 2 and saved it (API) |
| Copy a range out | PASS | clipboard `"Acme Traders\t3\nBharat Metals\t2"` (TSV) |
| *Paste from Excel*: 3×4 past the last row | PASS | "Add 1 rows?" (Paste only what fits / Add 1 rows); "yes" → Yes; "four" flagged in place; the 4th record created (`15`, `16`) |
| Add row; one add creates one | PASS | a double-clicked Add row plus Enter twice, with and without an 800 ms delayed POST: exactly one record |
| Open a row → form | PASS | the row number (click, or Enter on it) opens the side panel |
| *Two people edit one record* | PASS | Sam saves 5; Ann's stale 1 is refused. The cell shows "5 · You: 1" and a banner says "sam.rao@… changed it to 5; you typed 1", with Keep mine / Keep theirs. Keep mine → 1, saved by Ann (`22`) |
| *Arrange a table*: filter Active is yes, sort Rating then Name, hide Phone, search | PASS | toolbar "Active is yes · Sorted by Rating, then Name · 1 hidden · 5 rows", in the right order (`24`) |
| Filter operators per type | PASS | Yes/No: is yes/no. Whole number: = ≠ < ≤ > ≥ empty. Email/Phone: is, contains, empty. Choice: is, is not, is any of, empty. Text: + is not, doesn't contain |
| Resize, reorder, remembered, per person | PASS | Name 170 → 252 px by dragging its edge; Rating "Move left"; after reload everything is identical (widths, order, search). Sam sees the default view with 115 rows |
| Form: a control per type, inline errors, create | PASS | link picker, date, datetime-local, ₹ prefix, % suffix, tag pills, textarea, file drop. A bad email shows `aria-invalid` + "“acme at mail” is not an email address", and nothing is saved. New record without Name: inline error; then created (`20`, `21`) |
| *Comment on a record* + history | PASS | "ann.lee@example.com · 29 Sept 2026, 07:44 pm · Called about delays" in a merged timeline with "Changed Amount ₹12,500.50 → …" |
| *Export active suppliers* (.xlsx and .csv) | PASS except F2 | both files hold exactly the 5 visible rows and 7 visible columns in view order, without the hidden Phone. xlsx: Yes/No as booleans, whole numbers `0`, dates as date cells `dd-mmm-yyyy`, currency `"₹"#,##0.00`, percent 0.125 `0.##%`, the link's title. csv: display text |
| Date & time survives a form save in an IST browser | PASS | `2026-03-15T10:30Z` unchanged after editing another field |

## 3. Technical spec, API and Rules at a glance

- *Look in the database*: PASS. Schema `purchasing` with table `purchasing.suppliers`: `name text` (with a required CHECK that accepts a flagged value), `rating bigint`, `active boolean`, `phone text CHECK ~`, `email text CHECK ~`, `region text CHECK = ANY(…)`. The system columns are id (identity), created/modified at/by (FK users), version and flagged_values. Orders: `numeric(18,2)`, `timestamptz`, `text[]` with an `<@` CHECK, and a link `bigint` with FK `ON DELETE RESTRICT`.
- *Use a new table through the API*: PASS. `/api/openapi/json` (3.1.2) lists `/api/data/<module>/<table>` and `/{id}` for all five tables, with `…Values/Input/Changes` components. It follows schema changes at once (Supplier master shows `area`, not `region` or `joined`). It is valid by the **official 3.1 `schema-base`** (Hyperjump) and by `@readme/openapi-parser`. With curl, using only the document: add → 201; `filter=[{"column":"price","op":"lt","value":100}]` plus sort desc → the right 2 rows. Unknown column → 422, duplicate unique → 422 naming the column, huge id → 422, unknown module → 404, malformed JSON → 400, no cookie → 401, a repeated `requestId` → 201 then 200.
- Rules at a glance: rehearsal before commit PASS; business words for types PASS (the UI and the document use "Whole number", "Single choice"…); "never silently change a value" **FAIL** (F1, F2, F3, F6).

## 4. Regressions 01–06

The whole suite passes (earlier changes' tests included). By hand: a NUL todo title is still 422 on add and rename, malformed JSON 400, bad id 404, project create 201. The sidebar, tabs, theme cookie and dark mode work with tables in the sidebar.

## 5. axe (WCAG 2.2 AA)

| Page | Light | Dark |
|---|---|---|
| Grid; grid with flagged cells, active cell on a flag | 0 / 0 | 0 / 0 |
| Record form open | 0 | 0 |
| Designer empty / **upload review** | 0 / **1 (F7, 21 nodes)** | 0 / 0 |
| Import into existing, after the dry run | 0 | 0 |
| Columns page; Filter popover open | 0 / 0 | 0 / 0 |

Keyboard only: Tab goes sidebar → toolbar → one header button → into the grid (one tab stop, roving). Home and ⌘↓ work, and Enter on a row number opens the form. **Closing the form loses focus** (F4). The builder's axe test is light-only.

## 6. Break-the-behaviour (scratch clone, restored each time)

| # | Sabotage | Test | Result |
|---|---|---|---|
| 1 | a retype drops non-converting values (`flag: null`), `ddl.ts` | *Scenario: Change a column's type* | **caught** (expected vs received flags) |
| 2 | stale-version check disabled, `records.ts` | *Scenario: Two people edit one record* | **caught** (409 expected, 200 received) |
| 3 | blank import cells overwrite with empty, `import.ts` | *Scenario: Update prices* | **caught** |

## 7. Traceability

- **Scenarios → tests:** every change-07 scenario (9 user and 2 technical) has a test of the same name in the API suite, the browser suite, or both. Each is asserted by outcome (sheet list incl. "(hidden)", header row, "3 of 120", failed row numbers, the opened download, DB column types, the published paths and document validity).
- **MUSTs with no test:** the import mapping's *add* and *skip* columns and *add rows* mode (only update is tested); exporting flagged values (F2); dark-mode axe; phone numbers with spaces or a `+` (F1); the choice editor's Enter behaviour (F3); focus after closing the form (F4); NUL in record values (F5); number precision (F6).
- **Tests → spec:** tests are named after scenarios or requirement text. design.md has a **"Built beyond the spec"** list (request ids on grid rows, Excel serial dates and comma decimals, the "Doesn't fit" reason).
- **Raised by the builder** (`docs/spec-changes-for-upstream.md` 07 #1–8): record-level (not cell-level) conflicts, a client-side dry run for new tables, no table rename or move, a 50,000-row limit, **DD/MM first**, draft rows until required cells are filled, **Date & time shown in UTC without a label**, and bad API values only through `flagged`. They are for the owner, not FAILs.

## 8. Hand-rolled vs framework (FRAMEWORK-USAGE.md checked against imports)

- Framework or ecosystem: Elysia routes with `t` for the request shape, `@elysiajs/openapi` for the static document, Drizzle `sql`/`sql.identifier` for DDL and migration 0005, TanStack Table (`useReactTable`, column state) and TanStack Virtual (`useVirtualizer`), shadcn (Sheet, AlertDialog, Command…), and SheetJS 0.20.3 from the CDN tarball. These match the doc.
- Hand-rolled: the type registry (parse, format, excel, jsonSchema, operators, inference), the per-table OpenAPI paths added on each request (Elysia can't remove routes, so there are generic `/api/data/:module/:table` routes, hidden from the document), and in the grid the keyboard handling, range selection, TSV copy and paste, undo, per-record save queues and conflicts (about 900 lines in `Grid.tsx`). That hand-rolled layer is where F1–F3 and F6 sit: in the registry's parsers and the grid's choice editor.

## 9. UX observations (not FAILs)

- After **Cancel** on the retype rehearsal, the column's Type still shows the new type, which is unsaved; you have to use "Undo edits".
- The copy says "Add 1 rows?" / "Add 1 rows".
- In the form, a bad value gets an inline error, and closing the form then throws it away without asking. The grid would have kept it, flagged.
- Choice colours are assigned automatically (no colour setting in the designer), and column **description** can't be set in the designer. Both are in the Data block.
- Flagged cells are marked by a red fill plus a tooltip and description, with no icon.
- CSV export writes Number at display precision (`0.12345678901234568` → `0.123456789`).
- Text is trimmed (`" 7 "` → `7`). Currency rounds to 2 places on entry (from the code).
- The API accepts a `PATCH` without `version` (it overwrites; this is documented). The OpenAPI document is public, so it shows every table's name and columns before sign-in.
- After a **double-click** on Add row, focus lands on the new row's number, so text typed next goes nowhere.

## 10. Screenshots and files

`scratchpad/screens-elysia-07/`: 01–27 (designer ×3, sheet choice, review, import result, import mapping and dry run, columns page, rehearsal, remove, grid, flags, choice editor, paste prompt, Orders grid, form, comment and error, conflict, filter, arranged view, Enter-Enter), plus `axe-{light,dark}-*.png` for the 8 scanned states. `evidence/` holds the generated `suppliers.xlsx` and `prices.xlsx`, the failed-rows download and the six exports.

## 11. Timeline (commit times, +0530)

| Event | Time |
|---|---|
| Canonical change 07 spec + prototype (7f0ba12 / d1fc6de research) | 17:19:46 / 17:19:57 |
| Change 06 accepted on the branch (a489828) | 18:06:24 |
| 94f409d design | 18:10:31 |
| 9790624 server (registry, schemas, DDL, record API, import, document) | 18:37:25 |
| c17ae52 browser midpoint | 19:00:27 |
| a47a158 grid, import and form finished; tests | 19:14:08 |
| 966e20b docs; a8dc96b 422 for a malformed filter; 72dec09 one press, one effect | 19:16:25 / 19:20:43 / 19:26:04 |
| **068b982** progress entry | 19:28:55 |

That is about **1 h 18 min** from the first change-07 commit to ready (1 h 22 min after change 06 was accepted), for 64 files and +10,744 lines. No builder transcript was consulted.

## 12. Cleanup

The production server, dev API and Vite were stopped, and their ports were checked free. `todo_elysia_t_v07` was dropped and the scratch clone was removed. `todo_elysia` is unchanged: migrations 6, the engine tables are present but empty (0 rows in `table_modules`, `data_tables`, `data_columns`, `record_*` and `view_settings`), 5 todos, 2 projects, 1 user, and schemas `public` and `drizzle` only. `todo_elysia_t_31bdb4d33c86` and `todo_elysia_t_preview07` belong to others and were left in place.
