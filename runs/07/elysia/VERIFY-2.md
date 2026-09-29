# Elysia change 07 (Tables): re-verification after the fixes

- Date: 2026-09-29
- Source: `featherbase-stack-implementations/elysia`, branch `claude/elysia-tables`, HEAD **484fabd** ("Change 07: progress entry for the verification fixes"). Confirmed on the branch ref and in the clone.
- Previous round: [VERIFY.md](VERIFY.md) (068b982, NOT YET: F1–F7).
- Fresh clone: `scratchpad/verify-elysia-07b` (did not exist before). Removed afterwards.
- Throwaway database: `todo_elysia_t_v07b`, dropped at the end. `todo_elysia`, `todo_elysia_dev` and `todo_elysia_t_preview07` were not touched. Ports were OS-picked: 49323 (production), 53757/53759 (dev). The owner preview on 8113 was left alone.
- Browser: Playwright 1.63 + Chromium from `acceptance/node_modules`. axe with wcag2a/aa, 21a/aa, 22aa. New spreadsheets were generated independently with openpyxl: `vendors.xlsx` has a cover sheet, a hidden sheet, two title rows, Y/N, codes with leading zeros, `+91` mobiles, landlines, bad emails and scores, a 17-digit limit, and real Excel date and date-time cells. `rates.xlsx` is for updates. Every download was opened with openpyxl.
- Specs: identical to the canonical ones except for two lines in `07-tables/proposal.md`. The canonical spec now says "change 10" (renumbered at 20:54 in 09bc177, after this branch last synced), and the branch says "change 08". No behaviour differs.

## Verdict: **NOT YET**

Most of the fixes hold up: F1, F2, F3, F4 and F7 are fixed, and so are all five UX items. The time-zone rework is correct across three zones. But two ways of silently changing a value remain, and one of them is new:

### F6 (partly fixed): JSON numbers are still rounded silently in the API

Text with more than 15 significant digits is now refused (422 in the API, a failed row on import). A **JSON number**, though, is squeezed to 15 significant digits *before* the check (`plainDigits` in `parseDecimal`), then saved with **201**. The README says "Numbers are JSON numbers, with at most 15 significant digits", so this is the documented form:

| Sent (JSON number) | Column | Stored |
|---|---|---|
| `9007199254740991` | Whole number | `9007199254740990` |
| `1234567890123456` | Whole number | `1234567890123460` |
| `0.12345678901234567` | Number | `0.123456789012346` |
| `1.2345678901234567` | Number | `1.23456789012346` |

The same 16-digit whole numbers sent as *text* are kept exactly (`"9007199254740991"` → `9007199254740991`), so the two forms disagree. The coordinator's brief expects the API to answer 422 here. No test sends a long JSON number.

### F8 (new): Excel date-times import one second early, and show a minute early

A sheet cell that shows `01/03/2026 09:15` is imported as `09:14:59`. That was 18 of 55 rows in my file, in IST and in New York alike. The grid, the form and both export formats then show **09:14**. SheetJS hands over the cell as `09:14:59.999`, and `spreadsheet.ts` builds the text with `getSeconds()`, which truncates instead of rounding (from f6962b2). The failed-rows download shows the same `…T00:14:59`. The builder's Excel-time test uses times that happen to land exactly, so it misses this.

### F5 (almost fixed): NUL in the table's path segment is still a 500

NUL is now 422 in bodies, values, flagged values, keys, table/column/module names, import rows, view settings, `q`, `filter`, record ids and table ids. But `GET /api/data/purch%00asing/suppliers` and `/api/data/purchasing/sup%00pliers` still answer 500 `{"error":"Something went wrong"}`. The server log shows `invalid byte sequence for encoding "UTF8": 0x00`. The commit message says paths are covered. Without a session the answer is 401.

### For the owner (not counted as a FAIL): Currency rounds silently

`"12.345"` is stored as `12.35` (201, not flagged). The builder raised this as spec-gap #10 ("Currency still rounds to 2 decimal places, as the design says"). It conflicts with "never … silently change a value", so the owner should decide. The rounding itself is **correct** on the decimal text, half away from zero: 12.345 → 12.35, 12.344 → 12.34, −12.345 → −12.35, **1.005 → 1.01** (floating point would give 1.00), 0.005 → 0.01, −0.004 → 0 (not −0), ₹1,23,456.785 → 123456.79, 9999999999999.995 → 10000000000000. `1234567890123456.78` is refused.

## Previous findings

| # | Then | Now | Evidence |
|---|---|---|---|
| F1 | `+91 98000 40000` suggested as Whole number, "All fit", stored as digits | **fixed** | Mobile `+91 90000 10000` and Landline `044 2000 3000` are suggested as **Phone** ("All 60 fit") and stored exactly. The API refuses a `+`, space groups and leading zeros for number types with a plain reason. `00042` into Number → 422 "leading zeros (use Text…)" |
| F2 | flagged values exported as `NaN` / `#NUM!` | **fixed** | "four" in Rating: CSV `four`, xlsx a text cell `four`. Good values stay number cells (`0`) and booleans |
| F3 | choice picker Enter-Enter emptied the cell | **fixed** | Enter highlights **North** (the current value). Enter again keeps North, closes, and moves down one row (no picker there). Typing `ea` → East, and Enter + `We` → West. Escape keeps the value |
| F4 | focus to BODY after closing the form | **fixed** | Escape → row number `2`; Close → row number `2`; New record + Escape → **New record**. The grid's keyboard route works: Tab → cell, type, Tab, Home, Enter opens the form, Escape returns to the row number |
| F5 | NUL → 500 | **mostly fixed** | see F5 above |
| F6 | long numbers rounded | **partly fixed** | see F6 above |
| F7 | sample chips 4.34:1 | **fixed** | axe finds 0 violations on the upload review in both themes |

**The five UX items:**
- **README** now says change 7 is implemented. Fixed.
- **Cancel on a type-change rehearsal** puts back the saved type: Email → Whole number → rehearsal names all 4 values → Cancel shows Email, and the server still has `email`. Fixed.
- **The form asks before discarding.** "Discard your changes? … Keep editing / Discard changes". Keep editing keeps `acme at mail` in the field; Discard leaves the server value (`sales@acme.in`). Fixed.
- **Choice colours** can be set in the designer (per option, "Automatic" or a named colour) and on the Columns page. Saved as `{"value":"North","colour":"amber"}`. Fixed.
- **Descriptions** can be set in both places, and the form reads the hint through `aria-describedby` ("1 (poor) to 5 (excellent)"). Fixed.

## 1. README from a fresh clone, and stability

| Step | Exit | Time |
|---|---|---|
| `bun install --frozen-lockfile` / `bunx playwright install chromium` | 0 / 0 | 1 s / <1 s |
| `bun run db:migrate` / `build` / `check` | 0 / 0 / 0 | <1 s / 2 s / 3 s (openspec 8 passed) |
| `bun run test` ×3 in a row | 0, 0, 0 | **101 s each; API 86/0, browser 117 passed every time** |
| `bun run start` | ready | `{"ready":true}` |

- None of the three runs stalled, and every one finished in exactly 101 s. With the production server, 30 concurrent `GET /api/tables` requests followed by SIGTERM → the process exited in **0.13 s** and the port was freed. So the pool-stall fix (c2b6fed) holds as far as I could push it.
- Dev commands: `dev:server` + `dev:web` on free ports. Sign-in, `/api/tables` and `/tables/3` all went through Vite (200), and both were stopped with their ports free.
- `git status --porcelain` stayed empty after the README steps, the three test runs, the sabotages and the dev run. No `todo_elysia_t_*` databases were left behind.

## 2. Date & time across time zones

The same `vendors.xlsx` was imported from a Kolkata (UTC+5:30) browser and from a New York (UTC−5 in March) browser. Viewers in three zones then looked at the result.

| Check | Result |
|---|---|
| Excel **date** cells keep their day east and west of Greenwich | PASS: `Since` 2020-01-01 / 01-18 / 02-04 in both tables, which matches the sheet. The day-early bug is fixed |
| Zone-less Excel **date-time** read on the importer's clock | PASS: 14:15 in the sheet → `08:45Z` from IST and `19:15Z` from NY (apart from F8's second) |
| Shown on the viewer's clock | PASS: the IST table's row 2 shows `01/03/2026 14:15` in IST, `03:45` in New York and `08:45` in London |
| "is" a day follows the viewer's calendar | PASS: *Last audit is 2026-03-01* → 3 rows (IST), 3 (NY), 4 (London). Each matches SQL `(last_audit at time zone …)::date` |
| Typed in the grid on a New York clock | PASS: `15/04/2026 18:30` → `2026-04-15T22:30Z` (EDT), shown back as typed |
| API | `timeZone=` works on the list (bad zone → 422 "is not a time zone"). A zone-less `2026-05-01T10:00` is read as UTC, as documented. *Observation:* the per-table paths in the published document don't list `timeZone`. It appears only once, on import |
| Export | follows the viewer's clock: IST CSV `01/03/2026 14:15`, NY CSV `01/03/2026 03:45`. The xlsx has date-time cells `dd-mmm-yyyy hh:mm` |
| Excel seconds | **FAIL F8** |

## 3. Scenarios re-run (regression of the first round)

- **Import:** PASS. The sheet list reads Read me, Vendors, "Archive (hidden)". The header row is found under the title rows (Row 4). Suggestions: Vendor code Text, Approved (Y/N) Yes/No, Contact email Email "2 of 60 values don't fit", Score Whole number "2 of 60", Onboarded (DD/MM) Date, Zone Single choice, Mobile/Landline Phone, Credit limit Number "1 of 60", Balance Text, Since Date, Last audit Date & time. The dry run lists 55 good / 5 failed rows by spreadsheet row number (8, 10, 12, 38, 45), with reasons; 55 were imported. The downloaded failed rows hold the original cells plus Row and Reason.
- **Import into an existing table:** PASS. Update mode matching on Vendor code: 0007 limit → 250000 with zone kept (blank); 0008 zone → East with limit kept; "Row 4: no record with Vendor code “0999”"; "Row 5: Credit limit: "lots" is not a number". Add mode: Zone skipped, Remarks added as a new `text` column, 3 added and 1 failed.
- **Change a table:** PASS. The rehearsal names each value that won't convert, and "Change and keep 2 flagged" works. *Observation:* when every value converts (Whole number → Text), the change applies straight away with no rehearsal shown. The spec says retyping "first shows how many values will convert".
- **Grid:** PASS. A 3-row paste past the end asks "Add 2 rows?". The copy is now plural-correct: "Add them, or paste only what fits". "two" is kept flagged. One ⌘Z reverts every pasted cell in existing rows. *Observation:* the row the paste added stays after undo. Flagged cells are still marked by colour plus a description, with no icon.
- **Conflict:** PASS. Sam's 5 vs Ann's 1 shows "5 · You: 1" with Keep mine / Keep theirs; Keep theirs → 5 (Sam).
- **Designer (empty):** PASS, with colours and descriptions (§ previous findings).
- **01–06 spot-check:** PASS. Add a todo (focus stays in the add box), create and star a project (tab shown), dark theme survives a reload, phone 390 wide on the grid with no sideways scroll. NUL todo title and project name → 422. No console errors apart from the expected 401.

## 4. axe (WCAG 2.2 AA)

| State | Light | Dark |
|---|---|---|
| Grid with flagged cells; choice picker open | 0 / 0 | 0 / 0 |
| Form; discard prompt | 0 / 0 | 0 / 0 |
| Designer empty; with option colours; upload review | 0 / 0 / 0 | 0 / 0 / 0 |
| Import dry run; Columns page; Filter open | 0 / 0 / 0 | 0 / 0 / 0 |

Small keyboard observations: after **Keep editing**, and after **Cancel** on a rehearsal, focus lands on `<body>` (checked after a 1.5 s settle). After a double-click on **Add row**, focus sits on the new row's number, so typing goes nowhere. That was already noted last round, and the builder didn't take it on.

## 5. Break-the-behaviour (scratch clone, restored each time)

| # | Sabotage | Test | Result |
|---|---|---|---|
| 1 | Excel date cells sent as UTC instants again (`spreadsheet.ts`) | *Rules at a glance — dates and times from Excel land as the sheet shows them…* | **caught** (Date expected, Date & time received) |
| 2 | choice picker not started on the current value (`cells.tsx`, `defaultValue` removed) | *…a choice picker starts on the current value, and one key acts once* | **caught** ("North" expected, "No value" received) |
| 3 | currency truncates instead of rounding (`field-types.ts`) | *…numbers are kept exactly or refused, never rounded silently* and *one parser per type* | **caught** (2 fail) |

## 6. Traceability

- New tests exist for every F1–F7 fix and for each UX item. They are named after requirements or Rules at a glance. The builder broke F1, F2 and F4 on purpose, and I broke three others (above); all six were caught.
- **Not covered:** JSON-number precision (F6), Excel times that aren't exact in binary (F8), NUL in `:module`/`:table` (F5), the `timeZone` parameter in the published document, and undoing a paste that added rows.
- Raised by the builder for the owner (`docs/spec-changes-for-upstream.md` 07 #1–11): new #9 (what "fits" a number), #10 (15-digit limit; Currency rounds) and #11 (discard prompt), plus revised #7 (viewer's clock).

## 7. Hand-rolled vs framework

Still the same split. FRAMEWORK-USAGE.md now records the new pieces:
- `Intl.DateTimeFormat` with a small fixed-point wall-clock → instant conversion, and no date library (correct in my three zones);
- a local Elysia `onBeforeHandle` for NUL, which misses route params that reach the SQL lookup (F5);
- Radix `onCloseAutoFocus` for focus return;
- cmdk `defaultValue` for the picker;
- two queries for listing tables.

Both remaining silent changes sit in the hand-rolled layer: the registry's number parsing (F6) and SheetJS date handling (F8).

## 8. Screenshots and files

`scratchpad/screens-elysia-07b/` holds the upload review (IST), designer colours, choice picker open, form and discard prompt, paste prompt, after-paste, rehearsal, Columns page, import update, the phone grid, and `axe-{light,dark}-*` for all 10 states. `evidence/` holds `vendors.xlsx`, `rates.xlsx`, the failed-rows download and the IST/NY exports.

## 9. Timeline (commit times, +0530)

| Event | Time |
|---|---|
| First verification recorded (257f386) | 19:57:02 |
| 4e946f5 F1/F5/F6 → 737f55e F7 | 20:00:43 → 20:16:15 |
| 5ad4ac1 Cancel; f6962b2 time zones; 8b23d17 colours and descriptions | 20:18:04 / 20:23:52 / 20:26:07 |
| c2b6fed tables in two queries, bounded shutdown | 21:04:28 |
| **484fabd** progress | 21:10:12 |

The fix round took about 1 h 13 min of commit time after the verification record: 11 commits, 31 files, +1,019 / −179 lines.

## 10. Real database and cleanup

The baseline was taken at the start of this round, as the coordinator asked, and nothing changed during it. `todo_elysia`: 6 migrations; schemas `public` and `drizzle` only; engine tables present but empty (0 rows); todos 5, projects 2, users 1, sessions 11, project_stars 0. The before and after counts are identical.

The production server, dev API and Vite were stopped, and their ports were checked free. `todo_elysia_t_v07b` was dropped and the clone was removed. `todo_elysia_t_31bdb4d33c86` and `todo_elysia_t_preview07` belong to others and were left in place.
