# AdonisJS change 07 (Tables from Excel or on screen): fifth check

- Date: 2026-09-30
- Source: `featherbase-stack-implementations/adonis`, branch `claude/adonis-tables`, HEAD **8109af1** ("Change 07 fourth-check fixes: progress entry and checklist run"). Confirmed on the branch ref and in the clone. There are 4 commits since 0725994.
- Fresh clone at `scratchpad/verify-adonis-07`, removed afterwards. The throwaway database `todo_adonis_t_v07e` was made with `createdb` and a plain name (login from PG environment variables, never printed), and dropped at the end. `todo_adonis` was only read. `todo_adonis_dev` was not touched.
- Port: one OS-picked port (63613). Left alone: `ace serve` 2642 and 21271, servers 19827 and 76635, and the 8101 preview (73917).
- Tools: Playwright 1.63 + Chromium, driven by role and accessible name; axe with wcag2a/aa, 21a/aa and 22aa. New files were generated independently (`evidence/gen5.py` plus inline scripts):
  - `ms.xlsx`: 14 rows of milliseconds and float-noise serials under `hh:mm:ss`, `hh:mm` and `yyyy-mm-dd` formats;
  - `spaces.csv` / `spaces.xlsx`;
  - 50,000, 50,001 (with and without title rows, and as CSV) and 60,001-row files.

  Every download was opened.

## Verdict: **NOT YET**

I and J are fixed as claimed, and the row-limit message now counts data rows. Sabotaging I and J is caught. The suite passes, axe is clean, and E–H hold.

Two new problems break "never lose or silently change a value", and both were there before this round:
- **K**: typing into a Long text cell scrambles the text;
- **L**: a carriage return in a stored value breaks the CSV export and gets past the formula guard.

### FAIL K: typing straight into a Long text cell moves the first character to the end

The spec says "start typing to replace". On a Long text cell, typing `Hello world` (real key events, 120 ms apart) shows **`ello worldH`** in the editor, and that is saved. Screenshot `01-longtext-typing.png`. Other examples:

| Typed | Saved |
|---|---|
| `ab` | `ba` |
| `  ab` | ` ab ` |
| `a  b` | `  ba` |
| `ab`, Shift+Enter, `cd` | `b\ncda` |

The first keystroke opens the textarea editor with that character, but the caret lands before it. Plain Text cells type correctly. Enter-to-edit (then typing) works. The editor code is unchanged since the midpoint commit (9b48857), so this isn't a regression; earlier checks only used Enter-to-edit on Long text. The builder's new test "leading spaces typed into long text, in the form and in the grid" uses Enter then ⌘A then typing, so it doesn't cover type-to-replace.

### FAIL L: a carriage return in stored text breaks the CSV export and gets past the D79 formula guard

The CSV writer quotes a field containing `\n`, `,` or `"`, but **not a bare `\r`**. The API accepts `\r` inside Text (only the ends are trimmed) and now, since J, anywhere in Long text. Stored values:
- Text `ok\r=1+1`;
- Long text `c\rd`;
- Long text `\r@SUM(1)`.

These export as unquoted `ok\r=1+1`, `c\rd` and `\r@SUM(1)`. A CSV reader (Python's `csv`, as Excel does) splits the row there: `['r1','ok']` then a new row **`['=1+1','fine']`**, and `['r4','x','']` then **`['@SUM(1)']`**. The text after the `\r` lands as the first cell of a new row, unguarded, so a spreadsheet would run it as a formula. File: `cr-export.csv`.

It shows up in the builder's own D79 round trip. Re-running my check-4 formula probe (11 formula-looking values, one being `\r=CMD`):
- **CSV re-import: 1 row skipped** (the split row matched nothing);
- **.xlsx re-import: 1 row updated**. Long text `\r=CMD` came back as `\n=CMD`, because import makes line endings `\n` while the API keeps `\r` raw.

In check 4 both gave 11 unchanged, because Long text was still trimmed.

The same line-ending split shows in my J round trip: Long text written through the API as `\r\nCRLF lead` round-trips through CSV as `\nCRLF lead` (1 row updated). The .xlsx round trip of that table is 0 updates.

In the UI, grid typing and paste produce only `\n`, so `\r` reaches the database only through the API (or an older import), and the API is a first-class client under the technical spec.

## I, J and the row-limit message

- **I, fixed.** `ms.xlsx` imported into a new table. Milliseconds are kept whatever the format: `.250`, `.001`, `23:59:59.999` and `12:00:00.001` are identical under `hh:mm:ss`, `hh:mm` and date-only formats. The date-only column holding times is inferred as Date & time, so nothing is dropped. Float-noise serials a microsecond or less off (`45457.3854166666` / `…668`, `…9895833333`, `…4062499999`, `…4270833334`) become exactly 09:15, 23:45, 09:45 and 10:15. The exact `45457.40633391204` stays 09:45:07.250.
- **J, fixed for every UI path.** Leading and trailing spaces, tabs and newlines in Long text are kept exactly:
  - API `fields` on POST and PATCH (`"  two leading"`, `"\ttab first"`, `"trailing   "`, `"\n\nblank lines first"`, `"  indented\n    code\n"`, `" \t mixed \t "`);
  - the grid with Enter-to-edit (the editor shows the stored value unchanged, and Tab without a change keeps it);
  - multi-cell paste (`"   pasted\n  two"`) and single-cell paste (`"  single cell paste"`);
  - the form (`"  form lead\n\ttabbed\n"`);
  - CSV and .xlsx import.

  The .xlsx export round trip of the table: 0 updated. **Left over:** the API's `flagged` object still trims Long text (`"  two leading"` → `"two leading"`), because the raw-body read covers `fields` only. No UI path sends Long text as flagged, since Long text always fits. Whitespace-only Long text is stored as empty (null). See FAIL K for type-to-replace.
- **Row-limit message, fixed.** It counts data rows under the detected header:
  - 60,001 rows gets 422 "…sheet "Rows" has **60,001 rows under the header**…".
  - Files with 50,001 data rows (plain, with two title rows, or as CSV) are accepted at upload, because upload allows 10 rows of header room. The dry run and run then refuse them with 422 "…there are **50,001** under the header. Split the file…", and no table is made.
  - 50,000 rows under two title rows is accepted.

## Text (not Long text): leading and trailing spaces on each path (UX point)

Plain Text is trimmed at both ends, **the same on every path**: API POST and PATCH `fields`, the `flagged` object, grid typing (`"  padded plain  "` → `"padded plain"`), paste, the form, and CSV and .xlsx import (`"  two leading"`, `"\ttab first"`, `" \t mixed \t "` → `"mixed"`). Inner spaces, tabs and line breaks are kept (`"mid  double  space"`, `"a\r\nb"`). Import and typing agree. Only Long text keeps its ends. That is a clear rule, but the UI doesn't say it.

## Regression spot-check (E–H, D79)

- **E**: Whole number text `2.99999999999999999999`, `1e-400` and `3.5` are kept flagged; `wholes.csv` into a Whole number column fails rows 2 and 3 with "isn't a whole number".
- **F**: the every-type table (5 rows, all 15 importable types) round-trips as **5 unchanged, 0 updated** in CSV and .xlsx.
- **G**: `percent.xlsx` is suggested as Percent ("12.5% ; 7.25% ; 150%") and stored as 12.5 / 7.25 / 150, both into a new table and into an existing Percent column.
- **H**: 60,001 rows refused with the count (above).
- **D79**:
  - date order: US inferred month/day and UK day/month, with Mixed left as Text (4 add, 0 fail);
  - every row fails: 422 and no table;
  - formula guard: **regressed for values containing `\r` (FAIL L)**; the other 10 formula-looking values are unchanged.

## Checks

| Step | Exit | Time |
|---|---|---|
| `npm ci` | 0 | 5 s |
| `npx playwright install chromium` | 0 | 0 s |
| `.env`, `generate:key`, `DATABASE_URL`, `createdb todo_adonis_t_v07e`, `npm run migrate` | 0 | <1 s |
| `npm run check` | 0 | 14 s (openspec 10 passed) |
| `npm test` (once, as asked) | 0 | 175 s, **289 passed (289)** |

`git status --porcelain` was empty after setup, the suite, the sabotage runs and at the end.

**Test changes** against 0725994:
- one sheet range widened for new millisecond rows;
- the row-limit message's expected text changed to count data rows ("60,001 rows" → "60,001 rows under the header", which the builder was asked for);
- everything else is additions.

**Sabotage** (change-07 files, baseline 87 passed):

| Sabotage | Result |
|---|---|
| I: milliseconds rounded to seconds | **caught** (2): the time-zone dates test; the .xlsx round trip |
| I: float noise not rounded | **caught** (1) |
| J: long text taken from the trimmed body | **caught** (2): API add/change; form and grid |

**axe** (WCAG 2.2 AA): **0 violations in 44 scans**, light and dark. These are the 22 change-07 states from VERIFY-3/4: designer tabs, the grid with flags, the popovers and menus, the conflict, the form and its comment, the Delete and New-record states, Change table, retype, Remove, upload review, dry run, import into existing, and the Projects page.

**Spec sync (#14)** was confirmed at the fourth check; nothing under `openspec/changes/` changed except `07-tables/design.md` (excluded from the comparison).

## UX points (not FAILs)

- Text trims both ends everywhere; Long text keeps them. Consistent, but unstated in the UI.
- The API `flagged` object still trims Long text.
- Line endings: import makes them `\n`, but API `fields` keep `\r\n` / `\r` in Long text, so an API-written CRLF value changes on a CSV round trip (1 update). Part of FAIL L's cause.
- Upload lets up to 50,010 data rows through (header room); the refusal then comes at the dry run, with the right count.
- Carried over: a table made by import doesn't keep the column's date order; a hand-typed CSV `'=text` loses its apostrophe.

## Real database check

`todo_adonis` before and after: users 2, projects 2, todos 9, stars 0, every tables-metadata table 0 rows, 7 migrations, schema `public` only, and the md5 of every todo, user and project row identical. **Unchanged.**

## Timeline (commit times, +0530)

| Event | Time |
|---|---|
| First change-07 commit (8385d2e) | 29 Sep 18:52:53 |
| Ready 4 (0725994) / VERIFY-4 (db3db78) | 23:39:59 / 30 Sep 00:13:19 |
| 63a8282 J; 0e61ed7 I + row count; 5ff9a53 docs | 00:15:33 – 00:16:41 |
| **8109af1** fifth ready | 00:20:23 |

This fix round took about 7 min after VERIFY-4. Total from the first change-07 commit: about 5 h 28 min. No builder transcript was consulted.

## Files and cleanup

`scratchpad/screens-adonis-07e/`:
- `01-longtext-typing.png` (FAIL K) and the axe screenshots;
- `evidence/`: `ms.xlsx`, `gen5.py`, `spaces.csv/.xlsx`, `spaces-export.*`, `formulas.*`, `cr-export.csv` (FAIL L).

The large workbooks were deleted after use.

The dev server was stopped by SIGTERM (port free in 0.07 s). `todo_adonis_t_v07e` was dropped; only `todo_adonis` and `todo_adonis_dev` remain. The clone was removed. Processes that aren't mine were left running.
