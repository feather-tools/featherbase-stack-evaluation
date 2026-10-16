# Elysia change 07 (Tables): fourth check

- Date: 2026-09-29
- Source: `featherbase-stack-implementations/elysia`, branch `claude/elysia-tables`, HEAD **e519752** ("Change 07: progress entry for F9, D78 and the spec sync"). Confirmed on the branch ref and in the clone. That is 5 commits since f12bb02: 31 files, +1,035 / −15.
- Previous rounds: [VERIFY.md](VERIFY.md), [VERIFY-2.md](VERIFY-2.md), [VERIFY-3.md](VERIFY-3.md), all NOT YET.
- Fresh clone: `scratchpad/verify-elysia-07d` (did not exist before). Removed afterwards.
- Throwaway database: `todo_elysia_t_v07d`, dropped at the end. `todo_elysia`, `todo_elysia_dev`, `todo_elysia_t_31bdb4d33c86` and `todo_elysia_t_preview07` were not touched. Ports were OS-picked: 61512 (API, then production), 61535/61536 (dev). The 8113 preview was left alone.
- Tools: raw JSON bodies and raw HTTP (Python `urllib` / `http.client`). Spreadsheets generated with openpyxl:
  - a 60,000-row and a 50,000-row order sheet;
  - an "exact" sheet: 0.123456789012345, 1e-20, text `1e-400`, 15-digit amounts, 3-decimal money, small percentages, a 12,000-character note and a 10,000-character note;
  - a sheet with real Excel **percent-formatted** cells.

  Every download was opened with openpyxl or read as CSV. Playwright 1.63 + Chromium from `acceptance/node_modules`; axe with wcag2a/aa, 21a/aa, 22aa.

## Verdict: **NOT YET**

F9 is fixed in every shape I tried. The size limits never cut a value. A real 50,000-row upload through the browser works. The .xlsx values are exact. Three problems remain, and **F10 is a real silent change that ordinary use will hit.**

### F10: Percent values change by ×100 between Excel and the app

1. **The app's own exports don't round-trip.**
   - I exported the Ledger view and re-imported it into the same table, updating rows matched on Ref.
   - The dry run said "4 to update" although nothing had changed.
   - Every Percent value was then divided by 100, and the history records it:

     | Before | After |
     |---|---|
     | 0.001 | 0.00001 |
     | 0.0001 | 0.000001 |
     | 12.345 | 0.12345 |
     | 99.999999999999 | 0.99999999999999 |

   - The CSV export has the same effect as the .xlsx.
   - Why: the CSV writes `12.345%`, and SheetJS reads that as 0.12345. The .xlsx cell holds 0.12345 with a `0.##%` format. The Percent parser then stores 0.12345 as "0.12345%".
2. **A real Excel percentage arrives 100× too small.**
   - A cell that Excel shows as **12.5%** (value 0.125, format `0.0%`) is suggested as Number with sample "0.125".
   - Set to Percent, it is stored and shown as **0.125%**. Likewise 7% → 0.07% and 100% → 1%.
   - The app's own rule for dates is "an Excel date cell imports as the day the sheet shows", but percentages don't follow it.

This was latent since the first build: Percent export has always written fractions, and no round had re-imported an export. The fix is to read a percent-formatted cell (or a `%` text that SheetJS turned into a fraction) as the percentage the sheet shows, and to make `export → import` a no-op. A test that re-imports its own export would pin both.

### F11: a file over 50,000 rows is promised, then half-created

A browser upload of 60,000 rows:
- The review says "60000 rows under the header · Dry run: **60000 will import**, 0 will fail", and the button reads "Create table and import 60000 rows".
- Clicking it creates the table, then the import is refused (422 `Invalid request`). The page says "The table was created, but the rows weren't imported: Invalid request."
- The button stays enabled, and a second click created a **second empty table**. I ended up with "Orders" and "Orders two", both empty.

The 50,000-row limit is documented in the README but never shown before the commit. The dry run should say the file is over the limit (or the rows should be sent in batches), and the table shouldn't be created when its rows can't be. The limit predates this round; it surfaced now because the brief asked for a large browser upload.

At the limit it works: a 50,000-row sheet (a ~15 MB request) imported in **2.4 s** through the browser, with no 411 or 413.

### F12 (small): a plain decimal literal that underflows is still stored as 0

`{"values":{"qty":0.000…0001}}` with 330 zeros, written as a plain literal (no exponent) → **201, stored 0**. The same happens in Percent and even in a Whole number column. The exact parser only turns an exponent or more than 15 significant digits into text. This value has 1 significant digit, so `JSON.parse` turns it into 0.

- Every other form is refused: `1e-400`, `-1e-400`, `5e-324`, and the same digits sent as a string are all 422 "too small to keep exactly".
- The literal `0.000…0001` with 309 zeros (1e-310) is refused, and 1e-300 is kept exactly.
- Only the API can send this, and it's contrived. It is the last gap in "underflow is refused everywhere". The fix: in `exact-json.ts`, keep as text any literal that has a non-zero digit but parses to 0.

## Items the builder reported fixed

| Item | Result | Evidence |
|---|---|---|
| **F9: wrong JSON shapes** | **fixed** | Each of these is a 422 naming the column: an object or a list into Text, a list into Number, a nested list in Multiple choice (`[["A"]]`, `[[["A"]]]`, `["A",["B"]]`), a list into Single choice, Yes/No and Date, an object into Email and Date & time. Bodies `[1,2]`, `"hello"`, `42`, `null`, `true`, and `values` or `flagged` as a list or string → 422 "The request body, and its values, must be JSON objects". A non-text flagged value → 422 |
| **Underflow (exponent / text / grid / paste / form / import)** | **fixed** except F12 | Typed `1e-400` in the grid, and a 330-zero decimal typed or pasted into a Number cell: kept **flagged**, and the PATCH body sends them under `flagged`. A range paste of `1e-400 / 0.000…1 / 7.5` into Qty flagged two and saved 7.5. The form shows an inline "“3e-400” is too small to keep exactly". Import: a text cell `1e-400` into a Text column stays text |
| **Text 10,000 / Long text 1,000,000** | **fixed, never cut** | API: 10,000 accepted, 10,001 → 422 "at most 10,000 characters"; Long text 1,000,000 accepted, 1,000,001 → 422. PATCH and import rows too (the import failure names the row). **Grid:** pasting 10,500 characters or typing 10,200 → kept whole as a flagged value ("Doesn't fit Text; kept as typed"). **Form:** 10,001 characters → inline error, the field keeps all 10,001 (no `maxlength`), and the server value is unchanged. **Import:** a 12,000-character cell → a failed row, and the download has it in full |
| **413 / 411** | **fixed** | A declared `content-length` of 65 MB → **413** "at most 64 MB" before the body is read (table and todo routes). A chunked body → **411**. A 63 MB body is read and answered (422, value too long). The server stays healthy afterwards |
| **D78: exports keep exact values** | **.xlsx fixed; CSV partly** | .xlsx cells are exact: 1e-20, 0.123456789012345, 123456789012345, 1234567890123.45, 999999999999999 as numbers, and a percentage as the exact fraction (0.001% → 1e-05), with the float bug fixed. **CSV** keeps every digit (`0.00000000000000000001`, never an exponent), but writes display text: `"₹12,34,56,78,90,123.45"`, `"12,34,56,78,90,12,345"`, `0.001%`. D78 reserves "currency symbol, grouping" for .xlsx formats and says "CSV holds the exact number". Here a tool reading the CSV gets text, and the `%` form is what sets off F10. For the owner: the builder reads D78 as "every digit present" (design.md) |
| **Spec sync (f68228f)** | **fixed** | `diff -r` of `openspec/changes` (without design.md/tasks.md) and `ENGINEERING.md` against the canonical spec is **empty**, and 08-change-tables, 09-table-history and 10-rebuild-on-tables are present. 07's `design.md` and `tasks.md` are kept (design.md has additions for F9, D78 and the size limits) |

## 1. README from a fresh clone, and stability

| Step | Exit | Time |
|---|---|---|
| `bun install --frozen-lockfile` / `bunx playwright install chromium` | 0 / 0 | 1 s / <1 s |
| `bun run db:migrate` / `build` / `check` | 0 / 0 / 0 | <1 s / 3 s / 2 s (openspec **10** passed) |
| `bun run test` ×3 | 0, 0, 0 | 107–109 s; **API 97/0, browser 123 passed each time** |
| `bun run start` | ready | `{"ready":true}` |

- SIGTERM with 30 concurrent requests in flight → exited in 0.13 s, port freed.
- Dev commands: sign-in, a record POST through the Vite proxy (no 411: the browser and curl send a length), and `/tables/1` all returned 200. Both stopped, ports free.
- `git status --porcelain` stayed empty after the README steps, the three runs, the sabotages and the dev run. No test databases were left behind.

## 2. Body-parser regressions (again)

- Todo, project and auth routes: add and patch behave as before, malformed JSON is 400, and a 70 MB declared todo body is 413.
- Table routes: truncated, trailing-comma or empty JSON → 400. A 50,000-row dry run takes 1.2 s.
- Strings containing digits and escaped quotes are stored exactly.
- A 16-digit column default is applied exactly.
- Exponents: `1.5e3` → 1500, `1E2` → 100, `1e308` and `2.2250738585072014e-308` → 422, `1e309` → 422 "too large".

## 3. Other observations (not FAILs)

- **Length is counted in UTF-16 units, not characters.** 10,000 emoji are refused as "at most 10,000 characters", while 10,000 × "é" pass. Todo titles (change 01) count an emoji as one.
- **Flagged values have no length limit.** A 10,001-character flagged value is accepted through the API, so the Text limit can be sidestepped by flagging.
- **The dry-run failure line prints the whole value.** In the browser, the 12,000-character value appears in full on the upload review; the server's own message cuts it with "…".
- **Excel's own display of an exported percentage rounds.** The .xlsx format `0.##%` shows 0.001% as "0%" and 99.999999999999% as "100%" (the value underneath is exact).
- **A comment over 10,000 characters gets a vague message:** 422 "Invalid request".
- **Import summary numbers repeat.** After an import, the summary repeats "Imported: 0 added, 3 updated" twice.

## 4. Spot-checks (regression)

- **Grid:** keyboard, choice picker and conflict were checked in rounds 2–3, and the grid code has only the F9 changes since. Typing at full speed into a cell loses no characters (9, 25 and 333 characters typed).
- **Form discard prompt:** it appears after an edit, and also after a failed save. Keep editing and Discard work.
- **01–06:** PASS.
  - A double Enter adds one todo (checked by API), and focus stays in the add box.
  - A project is created and starred, and its tab appears.
  - Dark survives a reload.
  - The phone grid at 390 has no sideways scroll.

## 5. axe (WCAG 2.2 AA)

0 violations in all **18** scans, light and dark, across these 9 states: grid with flagged and long values, form, form with inline errors, discard prompt, upload review with failures, the refused-import alert, import dry run, Columns page, and Filter open.

## 6. Break-the-behaviour (scratch clone, restored each time)

| # | Sabotage | Test | Result |
|---|---|---|---|
| 1 | nested lists allowed in Multiple choice | *Rules at a glance — a JSON value that its column can't hold as sent is a 422 naming the column* | **caught** |
| 2 | Text length limit removed | same test | **caught** |
| 3 | underflow check removed | the same plus *numbers are kept exactly or refused, never rounded silently* | **caught** (2 fail) |
| 4 | 411 for chunked bodies removed | *Technical — a body sent without its length is a 411* | **caught** |

## 7. Traceability

New tests exist for F9 shapes, underflow in the grid, paste, form and import, the length limits, 413/411, and D78's .xlsx exactness. **Not covered:**
- re-importing an export (F10);
- Excel percent-formatted cells (F10);
- a file over 50,000 rows in the browser (F11);
- a plain-literal underflow (F12);
- the CSV number format.

## 8. Hand-rolled vs framework

New this round:
- one shape guard around every type's `parse` (registry);
- `isObject` checks on the body, `values` and `flagged`;
- an `onRequest` hook for 413/411 in Elysia;
- `maxRequestBodySize` passed to `listen` as a backstop.

The 411 is a workaround for a Bun 1.3.9 stall on large chunked bodies, recorded in design.md. It is framework friction worth noting for the stack decision. F10 sits where SheetJS meets the hand-rolled Percent parser; F11 is in the hand-rolled import flow.

## 9. Screenshots and files

`scratchpad/screens-elysia-07d/` holds the 60,000-row review, the "table created but rows not imported" state, the grid with a long flagged value and underflow, the form errors, and `axe-{light,dark}-*` for all 9 states. `evidence/` holds `exact.xlsx`, `excel-percent.xlsx`, the failed-rows download, the Exact and Ledger CSV and .xlsx exports, and the re-exported `ledger2.xlsx`. The two large sheets were deleted to save space; they are simple generated order lists.

## 10. Timeline (commit times, +0530)

| Event | Time |
|---|---|
| VERIFY-3 recorded (a8500ad) | about 22:00 |
| bd42e62 F9 + size limits | 22:24:05 |
| 31db2c9 D78 + underflow | 22:29:24 |
| f68228f spec sync / ac5b7c0 design | 22:29:51 |
| **e519752** progress | 22:32:00 |

## 11. Real database and cleanup

`todo_elysia` is the same at the start and at the end of this round: migrations 6; schemas `public`, `drizzle`; engine tables empty; todos 5, projects 2, users 1, sessions 11, project_stars 0.

The production server, dev API and Vite were stopped, with their ports checked free. `todo_elysia_t_v07d` was dropped and the clone was removed.
