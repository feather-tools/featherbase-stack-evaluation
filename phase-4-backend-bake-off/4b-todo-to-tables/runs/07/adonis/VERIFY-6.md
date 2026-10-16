# AdonisJS change 07 (Tables from Excel or on screen): sixth check

- Date: 2026-09-30
- Source: `featherbase-stack-implementations/adonis`, branch `claude/adonis-tables`, HEAD **f255dff** ("Change 07 fifth-check fixes: progress entry and checklist run"). Confirmed on the branch ref and in the clone. There are 4 commits since 8109af1.
- Fresh clone at `scratchpad/verify-adonis-07`, removed afterwards. The throwaway database `todo_adonis_t_v07f` was made with `createdb` and a plain name (login from PG environment variables, never printed), and dropped at the end. `todo_adonis` was only read. `todo_adonis_dev` was not touched.
- Port: one OS-picked port (58017). Left alone: `ace serve` 2642 and 21271, servers 19827 and 76635, and the 8101 preview (73917).
- Tools: Playwright 1.63 + Chromium, with real key events (one `keyboard.press` per character, 90–120 ms apart), driven by role and accessible name; axe with wcag2a/aa, 21a/aa and 22aa. New files were generated independently (`evidence/gen6.py`):
  - `crlf-excel.csv`: a BOM, CRLF row endings, and quoted cells holding CR, CRLF and formula-after-newline;
  - `crlf.xlsx`: the same values;
  - `basics.csv`: leading zeros, unicode and emoji, quotes and commas, DD/MM dates, and formula-looking text.

  Every export was opened with Python's `csv` module and with openpyxl.
- The run was interrupted once by an API error during the sabotage step. On resuming, the clone was confirmed clean (`git status --porcelain` empty) and the sabotage step was run from the start.

## Verdict: **NOT YET**

K and L are fixed, and so is flagged Long text. The new CSV writer is correct, round trips are exact, the suite, axe and the E–J and D79 spot-checks all pass, and the K and L sabotages are caught (with one note). One problem remains, in the choice editors the builder changed for K.

### FAIL M: in Single and Multiple choice cells, typed text that picks no option is dropped, and Enter then clears the cell

The spec says: "A pasted or typed value that doesn't fit the column stays visible and flagged, never dropped." The link editor follows it: typing `Bh` and pressing Enter keeps `Bh` flagged. The choice editors don't:

- **Multiple choice**: on a cell holding `["red"]`, typing `g` unticks everything and moves focus to the *green* checkbox without ticking it. Enter then saves **null**: the cell's value is erased and the typed letter is gone. Typing `gr` + Enter on an empty cell saves null. (Typing `g`, Space, Enter does give `["green"]`.)
- **Single choice**: typing a letter that starts an option picks it (`so` → South, `n` → North, as the builder says). Typing one that matches no option (`x`) on a cell holding `West` leaves the select on "(empty)". Enter saves **null**, so West is erased and `x` is dropped, with nothing flagged.

Undo can bring the value back, and the cell visibly empties, so nothing vanishes unseen. But one keystroke plus Enter destroys a value, and a typed value is dropped, which the spec forbids. This is the Adonis form of Elysia's change-07 F3.

## K and L, re-probed

### K: typing straight into every editor

Real key events, then Enter, on a fresh row each time; the stored value was read back from the API:

| Type | Typed | Stored |
|---|---|---|
| Text | `Hello world` | `"Hello world"` |
| Long text | `Hello world` | `"Hello world"` (was `ello worldH`) |
| Number | `1234.5` | `1234.5` |
| Whole number | `42` | `42` |
| Currency | `1234.56` | `1234.56` |
| Percent | `12.5` | `12.5` |
| Yes/No | `y` | `true` (no editor; the key toggles) |
| Date | `14/06/2024` | `"2024-06-14"` |
| Date & time | `14/06/2024 09:45` | `"2024-06-14T09:45:00.000Z"` |
| Single choice | `so` / `n` | `"South"` / `"North"` |
| Multiple choice | `gr` | **null** (FAIL M) |
| Email | `ann@example.com` | exact |
| Phone | `+91 98000 40000` | exact |
| URL | `https://example.com/a` | exact |
| Link | `Bh` + Enter | kept flagged `"Bh"` (see UX) |
| Link | `Bh` + ↓ + Enter | record 2 (Bharat Metals) |
| Link | `Bharat Metals` + Enter | record 2 |

Long text type-to-replace with Shift+Enter: `x`, Shift+Enter, `=1+1` → `"x\n=1+1"`.

### L: CR, CRLF and formula-after-newline on every path

- **API**:
  - POST `fields`, POST `flagged` and PATCH, for Text and Long text: every `\r\n` and bare `\r` is stored as `\n`. For example, `ok\r=1+1` → `ok\n=1+1`, `\r@SUM(1)` → `\n@SUM(1)`, `naïve\r\ncafé` → `naïve\ncafé`, and PATCH `…\r\nX` → `…\nX`.
  - The database holds **no CR byte** in any value or flagged text (SQL check: 0 rows).
- **Import**: `crlf-excel.csv` (Excel-style: BOM, CRLF rows, quoted CR/CRLF cells) and `crlf.xlsx` each add 6 rows with every line break as `\n`, and the quoted comma and `""` intact.
- **Paste**: Excel-style clipboard `"ok\r\n=1+1"⇥"c\rd"\r\n` → `ok\n=1+1` / `c\nd`. Single cells `"x\r@y"` → `x\n@y`, `"\r\nlead"` → `\nlead`, `"lead\r\n"` → `lead\n`, `"a""b"` → `a"b`, `"  spaced"` and `"\ttab"` kept. An unquoted `a\rb` is read as two rows and asks to add one, as a spreadsheet does.
- **Grid**: Shift+Enter gives `\n`.
- **Form**: pasting `form\r\n=CMD\rend` into the Long text control → `form\n=CMD\nend`.
- **Export and re-import** of the 90-record table holding all of the above:
  - CSV: BOM present, **no CR byte**, 91 rows of exactly 3 fields each (Python `csv`), and every field equal to the stored value once the guard apostrophe is removed. No row starts with a formula character. Line breaks inside a value stay inside one quoted cell (31 such cells, for example `"ok\n=1+1\nX"`).
  - .xlsx: every cell equal to the stored value.
  - Re-import in update mode matching on Key: **CSV 90 unchanged, 0 updated, 0 skipped; .xlsx 90 unchanged**, row count 90 → 90, no version changed.

### CSV basics with the new writer

`basics.csv` → import → export → re-import:
- import: `Code` stays Text with "leading zeros kept as text" (`00042`, `007`, `0100`); `Day` is Date day/month (`29/02/2024` → 2024-02-29); `Zoë "Z" Ltd, Pune`, `日本 株式会社` and `emoji 😀` stored exactly.
- export: `text/csv; charset=utf-8` with the filename header. The file starts with a BOM, and rows end with `\n` (no CR).
  - Quotes are doubled and the field is quoted when it holds a comma or quote.
  - Dates are written as `14/06/2024`.
  - Leading zeros are kept.
  - Formula-looking text is guarded with a leading `'`: `'=HYPERLINK(""x"")`, `'+91 98000`, `'-dash`, `'@at`.
- re-import: CSV 4 unchanged, .xlsx 4 unchanged; values identical.

## Checks

| Step | Exit | Time |
|---|---|---|
| `npm ci` | 0 | 4 s |
| `npx playwright install chromium` | 0 | 1 s |
| `.env`, `generate:key`, `DATABASE_URL`, `createdb todo_adonis_t_v07f`, `npm run migrate` | 0 | 1 s |
| `npm run check` | 0 | 13 s (openspec 10 passed) |
| `npm test` (once) | 0 | 176 s, **292 passed (292)** |

- `git status --porcelain` was empty after setup, the suite, the sabotage runs and at the end.
- **Test changes** against 8109af1: additions only, no line removed.
- **Sabotage** (change-07 files, baseline 90 passed):

| Sabotage | Result |
|---|---|
| K: caret placed before the typed character | **caught** (2): "typing replaces" keyboard test; "typing straight into a cell replaces it … for every editor type" |
| K: Single choice ignores the typed letter | **caught** (1) |
| L: `\r`/`\r\n` no longer normalised to `\n` on write | **caught** (2): the CSV round-trip test; "line breaks are stored as \n…" |
| L: CSV writer no longer quotes a bare `\r` | **not caught** (90 passed) |

The last one is expected: since D80 no write path can store a CR, so the quoting rule for `\r` can't be reached through the app. It's defence in depth for data written into the table by other tools, which the technical spec invites ("other tools can query it directly"). Noted, not a FAIL.

- **axe** (WCAG 2.2 AA): **0 violations in 44 scans**, light and dark, across the same 22 change-07 states as VERIFY-3 to 5.
- **E–J and D79 spot-check**:
  - E: Whole number text `2.99999999999999999999` and `1e-400` stay flagged; `wholes.csv` fails rows 2–3.
  - F: the every-type round trip gives 5 unchanged in CSV and .xlsx.
  - G: Percent suggested, 12.5 stored.
  - I: `.250`, `.001` and `12:00:00.001` kept; noise → 09:15:00.
  - J: Long text leading and trailing spaces kept through POST, PATCH and now **`flagged`** too (`"  two leading"` kept); Text trimmed.
  - D79: the formula round trip (11 values) is **11 unchanged in both CSV and .xlsx** (was 1 skipped / 1 updated in VERIFY-5); every row fails → 422, no table; date order US month/day and UK day/month.

## UX points (not FAILs)

- **Link** type-to-replace: typing `Bh` shows one match ("Bharat Metals") but none is active. Enter keeps `Bh` flagged; ↓ then Enter links it. That follows the spec, but a single match could be picked on Enter.
- **Flagged Long text that is empty or only whitespace** (`""`, `"   "`, `"\r\n\r\n"`) gets 422 with the message "The long field must be defined", which is confusing. Sent in `fields`, the same values store as empty.
- **Carried over**:
  - Text trims both ends everywhere and Long text keeps them;
  - a table made by import doesn't keep the column's date order;
  - a hand-typed CSV `'=text` loses its apostrophe;
  - Multiple choice options can't contain `,` or `;` (Single choice options can).

## Real database check

`todo_adonis` before and after: users 2, projects 2, todos 9, stars 0, every tables-metadata table 0 rows, 7 migrations, schema `public` only, and the md5 of every todo, user and project row identical. **Unchanged.**

## Timeline (commit times, +0530)

| Event | Time |
|---|---|
| First change-07 commit (8385d2e) | 29 Sep 18:52:53 |
| Ready 5 (8109af1) / VERIFY-5 (bda5a50) | 30 Sep 00:20:23 / 00:35:47 |
| 5ef4c93 K; 79006ef lint; 3885e6e L (D80) and flagged long text | 00:38:59 – 00:40:52 |
| **f255dff** sixth ready | 00:44:50 |

This fix round took about 9 min after VERIFY-5. Total from the first change-07 commit: about 5 h 52 min. No builder transcript was consulted.

## Files and cleanup

`scratchpad/screens-adonis-07f/`:
- `01-typing.png`, `02-mc-typed.png`, `03-link-typed.png`, `04-mc-replace.png` (FAIL M), and the axe screenshots;
- `evidence/`: `gen6.py`, `crlf-excel.csv`, `crlf.xlsx`, `basics.csv`, and the exports opened (`breaks-export.{csv,xlsx}`, `basics-export.{csv,xlsx}`, `every-UTC6.*`).

The dev server was stopped by SIGTERM (port free in 0.11 s). `todo_adonis_t_v07f` was dropped; only `todo_adonis` and `todo_adonis_dev` remain. The clone was removed. Processes that aren't mine were left running.
