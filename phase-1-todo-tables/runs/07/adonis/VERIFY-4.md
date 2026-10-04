# AdonisJS change 07 (Tables from Excel or on screen): fourth check

- Date: 2026-09-29/30
- Source: `featherbase-stack-implementations/adonis`, branch `claude/adonis-tables`, HEAD **0725994** ("Change 07 third-check fixes: progress entry and checklist run"). Confirmed on the branch ref and in the clone. There are 10 commits since 0149e64.
- Fresh clone at `scratchpad/verify-adonis-07`, removed afterwards. The throwaway database `todo_adonis_t_v07d` was made with `createdb` and a plain name (login from PG environment variables, never printed), and dropped at the end. `todo_adonis` was only read. `todo_adonis_dev` was not touched.
- Port: one OS-picked port (57782). Left alone: `ace serve` 2642 and 21271, servers 19827 and 76635, and the 8101 preview (73917).
- Tools: Playwright 1.63 + Chromium, driven by role and accessible name; axe with wcag2a/aa, 21a/aa and 22aa. New files were generated independently with openpyxl or by hand (`evidence/gen4.py`):
  - `secs.xlsx`: seconds and milliseconds under `hh:mm` and `hh:mm:ss` formats;
  - `dateorder.csv`: US, UK, mixed and ambiguous date columns;
  - `mc.csv`: comma and semicolon values;
  - `formula.csv`, `apostrophe.csv`, `longtext.csv`, `allfail.csv`;
  - 20,000, 50,000 and 60,001-row workbooks.

  Every download was opened with openpyxl.

## Verdict: **NOT YET**

E, F, G and H are fixed, and so are all four D79 items except "Long text keeps its spaces". Round trips are exact (0 updates) in CSV and .xlsx under two time zones. Large imports now complete in the UI and tell the truth. The suite passed three times out of three (no flakes), and all eight sabotages were caught. Two small silent changes remain.

### FAIL I: milliseconds in a real Excel date-time are dropped when the cell's format doesn't show them

The builder's rule is "round to what the cell's format shows". `secs.xlsx` stores `2024-06-14 09:45:07.250` (cell XML `<v>45457.40633391204</v>`, checked) under the format `yyyy-mm-dd hh:mm:ss`. It imports as **09:45:07.000**: 0 misfits, no flag, and the dry run says "4 add, 0 fail". The code rounds to whole seconds unless the format matches `/ss\.0/`.

What is **fine**:
- Seconds hidden by an `hh:mm` format are kept (09:45:07 imports as 09:45:07, not 09:45).
- The app's own exports round-trip: its .xlsx now writes `hh:mm:ss` or `hh:mm:ss.000` per cell, so 23:59:59.500 and 08:30:00.001 come back exactly.

Only a real Excel file with sub-second values under a coarser format loses them. That's a rare case, but it is a stored value changed without notice. Excel's own float noise is about a microsecond, so rounding to the millisecond would remove the noise without discarding real milliseconds. The builder's test uses a hand-truncated serial (0.58 ms short) to justify rounding to seconds.

### FAIL J: Long text still loses leading and trailing spaces on every typed path

The D79-round claim was "Long text keeps leading spaces". The registry's parser does keep them, and **imports** keep them: `longtext.csv` stores `"    indented\n  second line  "` and `"\tTabbed"` exactly. But every JSON write strips them before the app sees the value (the records service itself skips trimming Long text, so the trimming is upstream, in request body parsing). That includes the grid, the form and the API, through both `fields` and `flagged`:

| Sent | Stored |
|---|---|
| `"  two leading spaces"` | `"two leading spaces"` |
| `"\ttab first"` | `"tab first"` |
| `"trailing   "` | `"trailing"` |
| `"\n\nblank lines first"` | `"blank lines first"` |
| `"  indented\n    code block\n"` | `"indented\n    code block"` |

Typing `    four spaces` into a Long text cell in the grid stores `four spaces`.

On the safe side: saving another field in the form doesn't resend Long text, so an imported indented value isn't trimmed by an unrelated edit (checked: version bumped, value kept).

## E–H re-probed

| # | VERIFY-3 | Now |
|---|---|---|
| E | Whole number rounded decimal text | **Fixed.** `2.99999999999999999999`, `1.0000000000000000001`, `1e-400`, a 330-zero decimal, `3.5`, `+7` and `9007199254740993` are **kept flagged as typed** through `flagged` text, grid typing ("doesn't fit Whole number") and paste. Import into a Whole number column fails those rows with "isn't a whole number"; a new table's column is suggested as Long text. Whole-valued spellings are read as their integer: `7.0`, `1e2`, `1.5e1`, `12,345`, `(5)` (as −5) and `007` (as 7). |
| F | Export → re-import not a no-op | **Fixed.** A table with all 15 importable types, 5 rows including flagged-looking text, multi-line text, 1e-20, 15-digit numbers, a leap day, `…59.500Z` and `…00.001Z`, links and phones. Exported to CSV and .xlsx and re-imported in update mode matching on Code: **`{"add":0,"update":0,"unchanged":5,"skip":0,"fail":0}` for both formats, both under server TZ=UTC and TZ=America/Los_Angeles**. An LA export re-imported on a UTC server also gives 5 unchanged. Every version stays 1 and every value is identical. The CSV is byte-identical across the two time zones. The .xlsx writes `dd/mm/yyyy hh:mm:ss.000` where a value has milliseconds. |
| G | Excel percent cells 100× too small | **Fixed.** `percent.xlsx` (0.125 formatted `0.0%`, 0.5 formatted `0%`) is suggested as **Percent** with samples "12.5% ; 7.25% ; 150%", and stored as 12.5 / 7.25 / 150 (Share 50 / 100 / 0.3). Into an existing Percent column: 12.5. |
| H | Large imports | **Fixed.** Details below. |

H in detail:
- **60,001 rows** is refused at upload with 422: "At most 50,000 rows can be imported at once; sheet "Rows" has 60,002 rows. Split the file and import it in parts." (The count includes the header row; see UX points.)
- **50,000 rows in the UI**: the dry run shows "Checking…" for about 30 s, then "Dry run: nothing was saved. 50000 will be added" with "Import 50000 rows". Import shows "Importing…" for about 28 s, then "Imported. 50000 were added". Exactly one table.
- **Lost answer**: I dropped the browser's `run` reply after the server answered. The page re-read the import at once (`GET /api/imports/22`) and showed "Imported. 20000 were added". One table, no second import, no error.
- **Concurrent**: `run`, `run` 300 ms later and `dry-run` 600 ms later → 200 + **409 "This import is already running"** ×2. One table, 50,000 rows, 50,000 distinct ids.

## The D79 items

- **One date order per column**:
  - `dateorder.csv`: US (`12/25/2020`, `12/02/2020`, …) is inferred **month/day/year** and UK **day/month/year**, each shown on the column with a "Date order" select and the note "read as month/day/year".
  - The Mixed column (`12/25/2020` with `25/12/2020`) stays Text.
  - Ambiguous (`01/02/2020` …) defaults to day/month.
  - Changing US to day/month in review makes its rows fail "isn't a date in day/month/year order". Forcing Mixed to month/day fails exactly the two day-first rows. Nothing is ever read the other way.
  - After import: 12/25/2020 → 2020-12-25 and 12/02/2020 → **2020-12-02**. Rows with a misfit **fail** (by row number, with the reason) rather than being flagged; that's the import rule in the spec.
- **CSV formula guard**: text starting `=`, `+`, `-`, `@` (and `=HYPERLINK(…)`) is exported with a leading `'`. CSV and .xlsx re-import of 11 such rows: **11 unchanged, 0 updated**, and every stored value is identical. The .xlsx holds the text unguarded as string cells.
- **Long text keeps spaces**: **only on import** (FAIL J).
- **No empty table when every row fails**: `allfail.csv` (every Qty non-numeric) → 422 "Every row failed, so no table was made. Fix the file, or confirm to make the table with no rows." No table exists. The UI shows the message and a "Make the table with no rows" button.

## Multiple choice separators (rule recorded as a UX point)

- **The rule:** a Multiple choice option containing `,` or `;` is refused with 422 "Option "x, y" can't contain a comma or semicolon: they separate the choices". A **Single choice** option may contain them (`x, y` → 201).
- **Import, new table:** `mc.csv` suggests Single choice for both columns, with options such as "red, blue" and "Tools, hardware", and imports 24 rows. If the review switches Category to Multiple choice while keeping those options, the dry run and the run both answer **422 with that message**, and no table is made. With plain options (Tools, hardware, …), "Tools, hardware" is read as two choices.
- **Import into existing:** a Single choice Category whose options are Tools and Plumbing fails "Tools, hardware" and "Paint; varnish" rows with "isn't one of the options": 8 added, 16 failed, each with a clear reason.

## Checks

### README from a fresh clone; the suite three times

| Step | Exit | Time |
|---|---|---|
| `npm ci` | 0 | 5 s |
| `npx playwright install chromium` | 0 | 0 s |
| `.env`, `generate:key`, `DATABASE_URL`, `createdb todo_adonis_t_v07d` | 0 | — |
| `npm run migrate` | 0 | <1 s |
| `npm run check` | 0 | 14 s (openspec 10 passed) |
| `npm test` run 1 / 2 / 3 | 0 / 0 / 0 | 172 / 171 / 171 s, **287 passed (287)** each |

There were **no failures in three full runs**: the change-06 "Move to in the actions menu" test passed each time. The suite left no `todo_adonis_t_*` database behind. `git status --porcelain` was empty after setup, the three runs, the sabotage runs and at the end.

### Test changes reviewed

Against 0149e64, the removed lines are:
- the `counts` objects, which gain `unchanged: 0` (a new field, with every old number kept);
- the "Since" date-cell note `read as day/month/year` → none (D79: date cells have no written order);
- a sheet range widened for a new millisecond row;
- a DROP DATABASE line in the test support (now retried).

No expectation was weakened.

### Spec sync (checklist #14)

`ENGINEERING.md` and all 11 change folders (01–10 plus `archive`, without design.md and tasks.md) are identical to the canonical `spec/`.

### axe (WCAG 2.2 AA), light and dark

**0 violations in all 48 scans:** the 44 from VERIFY-3 (every change-07 screen, popover, menu and dialog, plus the Projects page), plus the new date-order review and the "every row failed" state, each in both themes.

### Break-the-behaviour (scratch clone, restored each time)

Baseline for the change-07 files: 85 passed.

| Sabotage | Caught by | Result |
|---|---|---|
| E: decimals allowed in Whole number text | "Whole number takes only what is exactly a whole number…" | caught (1) |
| G: percent cells read as the raw fraction | "an Excel percentage (12.5% stored as 0.125) arrives as 12.5…" | caught (1) |
| F: identical rows counted as updated | three round-trip tests (CSV, xlsx, formula guard) | caught (3) |
| H: the >50,000-row refusal off | "more rows than can be imported at once are refused up front, never dropped" | caught (1) |
| H: the concurrent-run 409 off | "two runs of the same import at once: … 409, never a 500" | caught (1) |
| D79: empty table made when every row fails | API and browser tests | caught (2) |
| D79: CSV formula guard off | "a CSV export guards text … restores the text exactly" | caught (1) |
| D79: column date order ignored | registry and import tests | caught (2) |

### 01–06 spot-check

- Browser: add a todo (focus stays in the field), tick Done, the Task actions menu (Rename / Priority / Move to / Delete), star a project (the tab appears), the Tables section in the sidebar.
- API: NUL title 422, malformed JSON 400, huge id 404.

## UX points (not FAILs)

- A table created by import doesn't keep the column's date order. Later typing or pasting reads day/month: typing `12/02/2020` into the imported "US" column stores 2020-02-12, while the import read the same text as 2020-12-02. (`12/25/2020` typed there is flagged, so the conflict is at least visible for days above 12.)
- The row-limit message counts the header ("60,002 rows" for 60,001 data rows).
- A hand-made CSV cell `'=not a guard?` imports as `=not a guard?`. The guard can't tell its own apostrophe from a user's. `'plain` (no formula character) is kept.
- Multiple choice options can't contain `,` or `;`, while Single choice options can. A Single choice column holding "Tools, hardware" can't later be retyped to Multiple choice without renaming options.
- Text (not Long text) is trimmed everywhere, including a leading tab or `\r`.
- Import rows with a date that doesn't fit the column's order fail as a whole row. D79's wording says "flagged"; the spec's import rule is "failed rows by row number". Both hold here as failures with reasons.

## Real database check

`todo_adonis` before and after: users 2, projects 2, todos 9, stars 0, every tables-metadata table 0 rows, 7 migrations, schema `public` only, and the md5 of every todo, user and project row identical. **Unchanged**, as in all earlier checks.

## Timeline (commit times, +0530)

| Event | Time |
|---|---|
| First change-07 commit (8385d2e) | 18:52:53 |
| Ready 1 / 2 / 3 (0bed47b / 9b9403e / 0149e64) | 20:16:26 / 22:00:34 / 22:39:19 |
| VERIFY-3 recorded (f4a7865) | 23:10:01 |
| efad59b E → 1c547ce date order (D79) | 23:12:17 – 23:30:21 |
| 19eb166 docs; 32c5e95 test DB drop retries | 23:31:00 – 23:39:44 |
| **0725994** fourth ready | 23:39:59 |

This fix round took about 30 min after VERIFY-3. Total from the first change-07 commit: about 4 h 47 min. No builder transcript was consulted.

## Files and cleanup

`scratchpad/screens-adonis-07d/`:
- screenshots `01`–`05` (big dry run, big import, lost answer, date order, every row failed) and `axe-{light,dark}-*.png`;
- `evidence/`: the generated inputs and every export opened (`every-UTC/LA.{csv,xlsx}`, `formulas.{csv,xlsx}`).

The 20,000/50,000/60,001-row workbooks were deleted after use (two columns, `Row i` and `i`; regenerate with `gen4.py`).

Dev servers were stopped by SIGTERM (port free). `todo_adonis_t_v07d` was dropped; only `todo_adonis` and `todo_adonis_dev` remain. The clone was removed. Processes that aren't mine were left running.
