# Elysia change 07 (Tables): fifth check

- Date: 2026-09-29
- Source: `featherbase-stack-implementations/elysia`, branch `claude/elysia-tables`, HEAD **a152cb7** ("Change 07: progress entry for the fourth-check fixes"). Confirmed on the branch ref and in the clone. That is 5 commits since e519752: 15 files, +410 / −65.
- Previous rounds: [VERIFY.md](VERIFY.md) … [VERIFY-4.md](VERIFY-4.md), all NOT YET.
- Fresh clone: `scratchpad/verify-elysia-07e` (did not exist before). Removed afterwards.
- A second copy of the same commit (`git archive`, its own `vite build`) served the UI while the three suite runs rebuilt the clone's `dist/`. It was removed too.
- Throwaway database: `todo_elysia_t_v07e`, dropped at the end. `todo_elysia`, `todo_elysia_dev`, `todo_elysia_t_31bdb4d33c86` and `todo_elysia_t_preview07` were not touched. Ports were OS-picked (54612, 49931/49932 dev, 49960 README start). The 8113 preview was left alone.
- Files I generated independently:
  - `mixed.csv`, a CSV with codes `00040…`, `+91` phones, `1,234.50`, `₹1,234.75`, Yes/No, DD/MM dates, a mixed `12/25/2020` / `12/02/2020` column, `12.5%` and `DD/MM/YYYY HH:mm`;
  - `excel-percent.xlsx`, with real Excel cells formatted `0.0%`, `0%` and `0.000%` beside an unformatted 0.125;
  - the first check's supplier workbook: cover sheet, two title rows, a hidden sheet, Y/N, bad ratings and emails, DD/MM text dates, leading zeros, phones;
  - 50,000- and 50,001-row order sheets, a 3,000-row sheet with a duplicate at row 2502, and an all-rows-bad sheet;
  - an "Every type" table with one column of each type, holding tricky values: a 15-digit amount, 1e-20, 9007199254740991, milliseconds, a multi-line note with quotes and a comma, an option containing a comma, flagged values, `=SUM(A1)`, 1900 dates, emoji.

  Every download was opened with openpyxl or read as text.

## Verdict: **ACCEPT**

Everything from VERIFY-4 is fixed.
- **F10:** an export re-imported into its own table changes nothing, in CSV and .xlsx, from Kolkata and New York, across four tables. Excel percentage cells import as shown.
- **F11:** the row limit is refused up front, a new table and its rows are one transaction, and a double-click makes one table.
- **F12:** a plain-literal underflow is now refused.

The switch to raw CSV reading changed nothing in import inference, and the first check's import scenario gives the same result as in round 1. The suites were green three times, axe is clean, and every sabotage was caught. The follow-ups below are small or need the owner's decision. None of them is a value changed without any trace.

## Items the builder reported fixed

| Item | Result | Evidence |
|---|---|---|
| **F10: export → re-import changes nothing** | **fixed** | 16 round trips: {Every type, Mixed, Percents, Supplier master} × {CSV, .xlsx} × {Kolkata, New York}. Each one exported the view, re-imported it matching on the key column, and compared every record's values, flags and version before and after. 15/16 are identical, with dry runs of "0 to update" (Every type 3 unchanged, Mixed 29, Percents 3, Supplier master 115). The one change is the documented millisecond limit (below). The files hold plain exact values: CSV `0.00000000000000000001`, `1234567890123.45`, `0.001` / `12.345` for percentages, `9007199254740991`, `00042`; the .xlsx writes the 16-digit whole number as a text cell |
| **F10: Excel percent cells import as displayed** | **fixed** | `12.5%`, `0.1%`, `-2%`, `7%`, `50%`, `0%`, `100%`, `12.345%` and `33.3333333333333%` cells are each suggested as **Percent** and stored as 12.5, 0.1, −2, 7, 50, 0, 100, 12.345 and 33.3333333333333. An unformatted 0.125 in the same sheet stays a Number, 0.125 |
| **F11: row limit shown first** | **fixed** | 50,001 rows: "This file has 50,001 rows; at most 50,000 can be imported at once. Split it, then import the rest into the table." The button is disabled, a forced double-click sends no request, and no table is made. The API answers 422 "At most 50,000 rows…" with no table |
| **F11: table and rows in one step; double-click** | **fixed** | 50,000 rows: a double-click sends **one** `POST /api/tables`, the button is disabled at once, and all 50,000 are stored after 1.5 s. Whole-request failures (too many rows, missing row numbers, an unknown time zone) → 422 and **no table**. A duplicate inside the file (unique Order no, row 2502 repeats row 2) is caught in the dry run ("Row 2502: Order no "SO-000000" is also in row 2"); 2,999 imported and 1 failed row listed, as the spec asks |
| **F12: plain-literal underflow** | **fixed** | `0.` + 322, 323, 330 or 399 zeros + `1` as a raw JSON literal → 422 "too small to keep exactly" in Number and Percent. Whole number says "not a whole number", and Currency "more than 2 decimal places". 1e-300 is still kept exactly. `-0`, `0.000`, `0e5` and `0.0e-400` → 0 (all genuinely zero) |
| **Text limits count code points** | **fixed** | 10,000 emoji → 201, stored whole; 10,001 emoji → 422; 10,001 ASCII → 422 |
| **Milliseconds in .xlsx** | **documented limitation, as stated** | README ("a Date & time no more than milliseconds") and design.md ("milliseconds don't survive an .xlsx round trip (CSV keeps them)"). Observed: a record at `09:15:07.123` re-imported from .xlsx became `09:15:07.000`. The dry run showed "1 to update" and history records `from …07.123 to …07.000`, so it is visible, not silent. The CSV round trip keeps `.123` |

## Import inference after the switch to raw CSV reading

| Case | Suggested | Stored | Result |
|---|---|---|---|
| `00040` codes (CSV) | Text | `00040` | PASS (no longer 40) |
| `+91 98400 11111` (CSV) | Phone | exact | PASS |
| `1,234.50` (CSV, one `n/a`) | Number, "1 of 30 don't fit" | 1234.5; the `n/a` is a failed row "Row 9" | PASS |
| `₹1,234.75` (CSV) | Currency | 1234.75 | PASS |
| `Yes`/`No` (CSV) | Yes/No | true/false | PASS |
| `01/02/2019`… DD/MM (CSV) | Date | 2019-02-01… | PASS |
| `12.5%` (CSV) | Percent | 12.5 | PASS |
| `01/03/2026 09:00` (CSV, IST) | Date & time | 09:00 +05:30 | PASS |
| `North/South/East` | Single choice | as written | PASS |
| **Mixed column `12/25/2020` and `12/02/2020`** | Date, "All 30 fit" | 12/25 → 2020-12-25, **12/02 → 2020-02-12** | **for the owner** (below) |
| First check's supplier workbook | same as round 1: sheets Cover / Suppliers / "Old data (hidden)", header Row 4, Code Text, Active Yes/No, Email "2 of 120", Rating Whole number "3 of 120", Joined Date, Region Single choice, **Phone Phone** | 115 imported; failed rows 15, 25, 60, 85, 102 downloaded | PASS, no regression |

## 1. README from a fresh clone, and stability

| Step | Exit | Time |
|---|---|---|
| `bun install --frozen-lockfile` / `bunx playwright install chromium` | 0 / 0 | 1 s / 1 s |
| `bun run db:migrate` / `build` / `check` | 0 / 0 / 0 | <1 s / 2 s / 3 s (openspec 10 passed) |
| `bun run test` ×3 | 0, 0, 0 | 109–112 s; **API 100/0, browser 127 passed each time** |
| `bun run start` | ready; SIGTERM with 30 requests in flight → 0.13 s | port freed |

- Dev commands: sign-in and `/tables/1` returned 200 through Vite. Both were stopped and their ports freed.
- `git status --porcelain` stayed empty throughout. No test databases were left behind.
- Spec check (checklist #14): `openspec/changes` (without design.md/tasks.md) and `ENGINEERING.md` match the canonical spec exactly.

## 2. Follow-ups (not blocking)

1. **Day-first dates are read cell by cell (owner decision, builder gap #5).** A column holding `12/25/2020` (which can only be month-first) and `12/02/2020` stores 25 December and **12 February** side by side, with "All 30 fit". A column-level choice would read the whole column one way: month-first once any cell proves it, or ask. This has been the builder's stated rule since round 1, so it's the owner's call.
2. **Milliseconds are lost on .xlsx re-import.** This is documented, and the update count shows it, but it can be avoided: the export writes whole seconds, and the reader rounds to the nearest second. An Excel serial number holds milliseconds to about a microsecond.
3. **Long text trims leading spaces.** `"  leading spaces"` is stored as `"leading spaces"` (201, and history shows the trimmed text). design.md says Long text takes "anything"; only Text is documented as trimmed.
4. **A choice option containing a comma doesn't round-trip.** `Bulk, loose` exports as `"Urgent, Bulk, loose"`. On re-import the row fails with a reason ("Bulk" is not one of the options), so nothing is changed. If "Bulk" and "loose" were also options, it would split into two tags without warning. Refusing commas in option names, or quoting on export, would close this.
5. **When every row fails, the table is still created empty.** The review says "0 will import · 5 will fail" and the button reads "Create table and import 0 rows", so the user knows before choosing. Owner call: keep it, or require at least one good row.
6. **CSV exports don't guard against formulas.** A value `=SUM(A1)` is written as is, so Excel would run it as a formula when the CSV is opened.
7. **CSV date-times carry no zone.** They are written on the exporter's clock and read on the importer's, so a file passed between Kolkata and New York shifts the times. Each person's own round trip is exact (checked).

## 3. axe (WCAG 2.2 AA)

0 violations in all **16** scans, light and dark, across these 8 states: the Every type grid, form, the over-limit upload review, the CSV review, the Excel-percent review, import dry run, Columns page, and Filter open.

## 4. Break-the-behaviour (scratch clone, restored each time)

| # | Sabotage | Caught by | Result |
|---|---|---|---|
| 1 | CSV read without `raw` (`spreadsheet.ts`) | *Import from Excel — a CSV file is read exactly as written (F10)* | **caught** |
| 2 | Excel percent cells read as fractions again (`spreadsheet.ts`) | *…a cell Excel shows as a percentage arrives as that percentage (F10)* | **caught** |
| 3 | Percent CSV back to display text `12.345%` (`field-types.ts`) | browser *Export — numbers are exported exactly, not at display precision (D78)* | **caught** (API tests and the round-trip tests pass, because raw CSV reading reads `12.345%` back as 12.345) |
| 4 | row limit removed (`import.ts`) | *a table is created with its rows in one step, or not at all* | **caught** |

## 5. Spot-checks

- **01–06:** PASS.
  - A double Enter adds one todo (checked by API), and focus stays in the add box.
  - A project is created and starred, and its tab appears.
  - Dark survives a reload.
  - The phone grid at 390 has no sideways scroll.
- **Grid, form and conflict:** checked in rounds 2–4, and the grid code hasn't changed since.

## 6. Hand-rolled vs framework

New this round:
- SheetJS `raw: true` and `cellNF` to read what the sheet shows;
- a hand-written percent-cell detector and exact `percentOf` shift;
- a `csv` formatter per registry type;
- `POST /api/tables` taking an `import` in one Drizzle transaction;
- a busy ref on the Designer button.

The import and export path is still the most hand-rolled part of the stack. It is where rounds 1–4 found their silent changes, and where this round's follow-ups sit.

## 7. Screenshots and files

`scratchpad/screens-elysia-07e/` holds the reviews for the CSV, Excel-percent and supplier files, the over-limit notice, the duplicate failure, the all-rows-fail result, and `axe-{light,dark}-*` for all 8 states. `evidence/` holds every generated input (except the two large order sheets, which were deleted to save space), the 16 round-trip exports, and the failed-rows downloads.

## 8. Timeline (commit times, +0530)

| Event | Time |
|---|---|
| VERIFY-4 recorded (42d82dd) | about 22:50 |
| 5e7d9c1 F11 / 72ad8f9 F12 + code points | 22:56:11 / 22:56:45 |
| f75a200 F10 + D78 | 23:01:04 |
| 4e11d4b docs; **a152cb7** progress | 23:01:11 / 23:05:57 |

That is about 16 minutes of commit time for the fix round. Across all five rounds of change 07, the builder's commits ran from 18:10 to 23:06.

## 9. Real database and cleanup

`todo_elysia` is the same at the start and end of this round: migrations 6; schemas `public`, `drizzle`; engine tables empty; todos 5, projects 2, users 1, sessions 11, project_stars 0.

All servers I started (production copy, dev API, Vite, README start) were stopped, with their ports checked free. `todo_elysia_t_v07e` was dropped, and the clone and the serving copy were removed.
