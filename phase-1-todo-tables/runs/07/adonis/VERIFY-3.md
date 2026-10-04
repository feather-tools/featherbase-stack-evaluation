# AdonisJS change 07 (Tables from Excel or on screen): third check

- Date: 2026-09-29
- Source: `featherbase-stack-implementations/adonis`, branch `claude/adonis-tables`, HEAD **0149e64** ("Change 07 re-check fixes: progress entry and checklist run"). Confirmed on the branch ref and in the clone. There are 9 commits since 9b9403e.
- Fresh clone at `scratchpad/verify-adonis-07`, removed afterwards. The throwaway database `todo_adonis_t_v07c` was made with `createdb` and a plain name (login from PG environment variables, never printed), and dropped at the end. `todo_adonis` was only read. `todo_adonis_dev` was not touched.
- Port: one OS-picked port (54080). Left alone: `ace serve` 2642 and 21271, servers 19827 and 76635, and the 8101 preview (73917).
- Tools: Playwright 1.63 + Chromium, driven by role and accessible name; axe with wcag2a/aa, 21a/aa and 22aa. Spreadsheets were generated independently with openpyxl (percent-formatted cells, 50,000 / 50,001 / 60,000-row sheets), and every download was opened with openpyxl (and the .xlsx cell XML read directly).
- Scope: the coordinator's list, plus three probes added mid-run from Elysia's fourth check: round trip, very large uploads, and 330-zero decimals.

## Verdict: **NOT YET**

A, B, C and D from VERIFY-2 are fixed, the spec is in sync, and every sabotage was caught. The three added probes found four new ways a value or a whole import is silently changed or misreported:
- **E**: a Whole number rounded from text;
- **F**: the export → re-import round trip;
- **G**: real Excel percent cells;
- **H**: large imports.

### FAIL E: Whole number rounds decimals given as text (grid, paste, flagged, import)

Raw JSON is refused correctly (`2.99999999999999999999` → 422 "more than 15 significant digits"). The **text** path, which the grid, paste, `flagged` and imports use, skips the exactness check for Whole number, so a double rounds the text to an integer:
- `2.99999999999999999999` → **3**;
- `1.0000000000000000001` → **1**;
- `1e-400` and `0.` + 330 zeros + `1` → **0**.

All are stored with no flag. The same happens typing in a grid cell (`2.99999999999999999999` → 3). An import CSV `wholes.csv` dry-runs as "3 add, 0 fail", and inference suggests Whole number with **0 misfits**. The builder's comment names the gap: `inexactReason` is applied only `options.whole ? null : …`. For comparison, `3.000000000000001` (16 digits, not rounded to an integer by a double) is kept flagged correctly.

### FAIL F: export → re-import of the same table is not a no-op

I built a table with every importable type and exported it. Then I re-imported the file into the same table in update mode, matching on Code.
- **CSV:** 1 "updated", **2 failed**. The app's own date-time export (`14/06/2024 09:45:07 UTC`, `31/12/2024 23:59:59.500 UTC`, the D78 seconds format) is refused on import: "isn't a date and time".
- **.xlsx:** 2 "updated", 1 failed.
- **Both formats:** rows whose values are identical are **counted as updated**. Their versions stayed at 1 and no value changed, so the data is safe, but the report says it changed rows. The coordinator's bar is "report 0 updates and change nothing".
- **Edge:** a Multiple choice option whose name contains a separator (`x; y`) exports as `x; y` and can't be re-imported ("`x` isn't one of the options"). An option `a, b` exports indistinguishably from two options `a` and `b`.

### FAIL G: a real Excel percent cell imports 100 times too small

`percent.xlsx` has Rate `0.125` formatted `0.0%` (Excel shows **12.5%**) and Share `0.5` formatted `0%`.
- Into a new table, the columns are suggested as **Number** and stored as 0.125 and 0.5.
- Into an existing **Percent** column, they are stored as **0.125**, which the app shows as **0.125%**, not 12.5%. No failure, no flag.

This app's own .xlsx export writes Percent as the number 12.5 with the format `0.##"%"`, so its files round-trip. A real Excel percentage (the common case) is silently changed by a factor of 100.

### FAIL H: large imports: rows silently dropped, and the UI misreports a working import

- **Silent truncation.** A 60,000-row sheet uploads as "50000 rows under the header" (the sheet selector says "Rows (50001 rows)"). The dry run says **"50,000 will be added, 0 fail"**, and the import adds 50,000. Nothing anywhere says 10,000 rows were not read: `MAX_ROWS = 50_000` stops parsing without a message. The same happens for 50,001 rows. The README's "files are capped at … 50,000 rows" isn't shown to the user.
- **The UI gives up after 10 s but the server doesn't.** A 50,000-row dry run or import takes about 28 s. The browser request is aborted at 10 s (`net::ERR_ABORTED`; most likely the HTTP client's default timeout; the app sets none). The page then says **"Couldn't reach the server, so this wasn't saved."** and re-enables Import. Meanwhile the import finishes: 50,000 rows saved, and after a reload the page says "Imported. 50000 were added". A dry run of a large file can never be seen in the UI. Clicking Import again gets **"Internal server error"** (a 500 from `lock_timeout`, `55P03`). By timing this affects anything over roughly 17,000 rows.
- **Double run.** Two `run` requests at once (API) create one table with 50,000 rows, not two and not duplicated. The second gets a **500** (lock timeout) rather than a 409 or "already importing". In the UI a double-click sends one request (the button disables).
- **Empty table left behind?** No. Every failed or aborted attempt left exactly one table, fully imported. (The coordinator's worry didn't happen here.)

## VERIFY-2 findings, re-probed

| # | VERIFY-2 | Now | Evidence |
|---|---|---|---|
| A | `1e-400` stored as 0 | **Fixed** for Number, Currency and Percent in every path. Raw JSON `1e-400`, `-1e-400`, `0.`+399 zeros+`1`, `1e-308`, `2.2e-308`, `1e-320`, `5e-324` → 422 "is too close to zero to be kept exactly" (POST and PATCH). As `flagged` text → kept flagged as typed. Grid typing and paste → flagged ("1e-400 (doesn't fit Number)"). Form → inline error, nothing saved. Import into an existing table → failed row with that reason; into a new table the column is suggested as Text and `1e-400` kept as text. Normal small values are kept exactly: `1e-20`, `1e-307`, `1e-15`, `0`. **Not fixed for Whole number's text path (FAIL E)** | `c1`–`c3`, `c8` |
| B | CSV rounds to display precision | **Fixed (D78).** CSV: `0.123456789012345`, `0.00000000000000000001` (1e-20), `9999999999999.99`, `1234567890123.45` (USD), `12.3456789012345`, `-123456.789`, `0.00000015`, `0.000000000000001`, `9007199254740991`; date-times with seconds and ms (`14/06/2024 09:45:07 UTC`, `01/01/2024 00:00:01.500 UTC`); flagged values as typed. .xlsx cell XML `<v>` holds the same exact numbers (`0.123456789012345`, `1e-20`, `9999999999999.99`, `12.3456789012345`, `1.5e-7`); date-time serial `45457.406331018516` = 09:45:07; flagged cells are text. Display formats (`"₹"#,##0.00`, `0.##"%"`) are only formats | `exact.csv`, `exact.xlsx` |
| C | give-back rewound the sequence under concurrent adds | **Fixed.** A 5,000-row dry run into Race, while Sam added a record every 20 ms (ids 4, 16, 35 …), then 6 adds by Ann (ids 5144–5149), then a burst of 60 parallel adds by both (60 × 201), then the real import while Sam kept adding (243 × 201). Final table: **5,452 rows, 5,452 distinct ids**, no 500. Ids have gaps, as the new test says | `r13` |
| D | dark Remove button 1.49:1 | **Fixed.** Remove column confirm: dark `rgb(253,114,115)` on `rgb(53,39,39)` = **5.29:1**, light 5.36:1. Delete record 14.92:1 (dark). The Delete project menu item is `oklch(0.72 0.17 22)` on `oklch(0.205 0 0)` in dark | `c6`, `c7` |

## Checks

### 1. README from a fresh clone

| Step | Exit | Time |
|---|---|---|
| `npm ci` | 0 | 4 s |
| `npx playwright install chromium` | 0 | 1 s |
| `cp .env.example .env`, `node ace generate:key` | 0 | 1 s |
| `DATABASE_URL`; `createdb todo_adonis_t_v07c` | 0 | — |
| `npm run migrate` | 0 | <1 s |
| `npm run check` | 0 | 13 s (openspec **10** passed) |
| `npm test` | 0 | 142 s, **271 passed (271)** |
| `npm run dev` | running | `/health/ready` 200; SIGTERM at the end frees the port in 0.09 s |

`git status --porcelain` was empty after setup, the tests, the sabotage runs and at the end.

### 2. Test changes reviewed (no expectation laundering)

Against 9b9403e, the tests lost exactly two things:
- The export test's CSV line `"₹20,000.50"` / `"₹1,25,000.00"` became `20000.5` / `125000`. D78 authorises this. **The .xlsx assertions in the same test are unchanged**, and no other assertion there changed.
- The test "dry runs leave no gaps in record ids" was removed along with the give-back (C). Its promise no longer exists. It is replaced by "records added while a dry run runs keep their ids, and later adds never collide (ids may have gaps)".

Everything else is additions:
- underflow (unit and API);
- exact exports (D78, with a new table);
- the concurrent dry run;
- axe on the retype and Remove dialogs (light and dark).

### 3. Spec sync (checklist #14)

`ENGINEERING.md` and **every** change folder, 01–10 plus `archive` (without design.md and tasks.md), are identical to the canonical `spec/`. The branch now has 08-change-tables, 09-table-history and 10-rebuild-on-tables, and 07's cross-references say "change 10". `openspec/specs/` is identical (empty). `npm run check` validates 10 changes.

### 4. axe (WCAG 2.2 AA), light and dark: **0 in all 44 scans**

The 22 states, each in both themes:
- designer: empty, paste and upload tabs;
- grid with flags;
- Filter, Sort and Hide popovers;
- Export menu; column menu;
- Import dialog;
- grid with a conflict;
- record form; the form with a comment;
- Delete record confirm;
- New record with an inline error;
- Change table; retype rehearsal; Remove column confirm;
- upload review; the review after a dry run; import into existing;
- the Projects page (06).

Menus and popovers were scanned by their `role` (as change 06's accepted test does). Dark was confirmed by `body` colour.

### 5. Break-the-behaviour (scratch clone, restored each time)

Baseline for the change-07 files: 69 passed.

| # | Sabotage | Caught by | Result |
|---|---|---|---|
| A | underflow check off (`inexactReason`) | registry "too close to zero… never saved as 0"; API "numbers a column can't hold exactly…" | **caught** (2) |
| B1 | CSV numbers back to display format | "exports keep exact values … (D78)"; "Export active suppliers" | **caught** (2) |
| B2 | CSV date-times without seconds | "exports keep exact values … (D78)" | **caught** (1) |
| C | the id give-back rewind put back | "records added while a dry run runs keep their ids…" | **caught** (1) |
| D | the old dark destructive style put back (button + design page) | "the designer, the grid … the record form have no violations (dark theme)" | **caught** (1) |
| — | version check off | *Two people edit one record* ×3 | caught (3) |

### 6. 01–06 spot-check

- Browser: add a todo (focus stays in the field), tick Done, it shows under All tasks ?filter=done, star a project (the tab appears), the Tables section is in the sidebar, axe 0 on the project page.
- API: NUL title 422, malformed JSON 400, huge id 404, stale rename 409, signed out 401.

### 7. Traceability

New tests cover A–D and D78 (checked by sabotage above). **Not covered:**
- Whole-number text rounding (E);
- CSV/.xlsx re-import of the app's own export (F);
- percent-formatted Excel cells (G);
- files over 50,000 rows and requests longer than 10 s (H).

`docs/spec-changes-for-upstream.md` and design.md record underflow, exact exports and the removed give-back.

### 8. Framework vs hand-rolled

The fixes are in hand-rolled code: the registry (`inexactReason`, `exactNumber`, CSV writers) and `imports.ts` (give-back removed). The destructive style is the shadcn Button variant, changed in `inertia/components/ui/button.tsx`, and the design page now uses `variant="destructive"` instead of a class string. FAIL H's 10 s abort comes from the HTTP client's default timeout (Tuyau's `ky`), not something the app chose, so it isn't listed in FRAMEWORK-USAGE.md.

## UX points (not FAILs)

- The .xlsx date-time format `dd/mm/yyyy hh:mm` hides the seconds that the cell value keeps.
- Percent is exported as 12.5 with a literal `%` format: Excel shows "12.5%", but a formula sees 12.5, not 0.125 (compare FAIL G).
- A new table imported from `1e-400` gets a Text column; that's honest, but a user may expect Number with a failed row.
- `-0` is stored as 0.
- Clicking a row number that sits below the grid's own scroll area needs the grid scrolled first (Playwright clicked `<main>`); ordinary for a scrolled grid, noted only because my first form probe tripped on it.

## Real database check

`todo_adonis` before and after: users 2, projects 2, todos 9, stars 0, every tables-metadata table 0 rows, 7 migrations, schema `public` only, and the md5 of every todo, user and project row identical. **Unchanged**, and the same as before the first and second checks.

## Timeline (commit times, +0530)

| Event | Time |
|---|---|
| First change-07 commit (8385d2e) | 18:52:53 |
| First ready 0bed47b / VERIFY (NOT YET) | 20:16:26 / 20:58:07 |
| Second ready 9b9403e / VERIFY-2 (NOT YET) | 22:00:34 / 22:25:30 (3391837) |
| 930f814 underflow (A) → 85ff20d dark destructive (D) | 22:28:20 – 22:33:24 |
| 37e38f9 spec sync; 896ac6c docs; 81365bd lint | 22:34:03 – 22:35:14 |
| **0149e64** third ready | 22:39:19 |

The fixes took about 14 min from VERIFY-2 (22:25:30) to third ready. Total from the first change-07 commit: about 3 h 46 min. No builder transcript was consulted.

## Files and cleanup

`scratchpad/screens-adonis-07c/`:
- screenshots `01`–`07` and `axe-{light,dark}-*.png` (22 states each);
- `evidence/`: `percent.xlsx`, `wholes.csv`, `underflow.csv`, `phones2.xlsx`, `times.xlsx`, `prices.xlsx`, `suppliers.xlsx`, `big.csv`, and every export opened (`exact.*`, `everything.*`, `rates2-export.xlsx`).

The 50,000/50,001/60,000-row workbooks (0.7–0.8 MB each) were deleted after use; they are two columns, `Row i` and `i`.

The dev server was stopped by SIGTERM (port free in 0.09 s). `todo_adonis_t_v07c` was dropped; only `todo_adonis` and `todo_adonis_dev` remain. The clone was removed. Processes that aren't mine were left running.
