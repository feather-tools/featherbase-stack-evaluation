# AdonisJS change 07 (Tables from Excel or on screen): seventh check

- Date: 2026-09-30
- Source: `featherbase-stack-implementations/adonis`, branch `claude/adonis-tables`, HEAD **ccf3b34** ("Change 07 sixth-check fix: progress entry and checklist run"). Confirmed on the branch ref and in the clone. There are 3 commits since f255dff.
- Fresh clone at `scratchpad/verify-adonis-07`, removed afterwards. The throwaway database `todo_adonis_t_v07g` was made with `createdb` and a plain name (login from PG environment variables, never printed), and dropped at the end. `todo_adonis` was only read. `todo_adonis_dev` was not touched. The owner's review preview (`todo_adonis_t_review07`, port 8121, pid 30110) was left alone.
- Port: one OS-picked port (52888). Also left alone: `ace serve` 2642 and 21271, servers 19827 and 76635, and the 8101 preview (73917).
- Tools: Playwright 1.63 + Chromium, with real key events (one `keyboard.press` per key), driven by role and accessible name; axe with wcag2a/aa, 21a/aa and 22aa. Stored values were read back from the API after every probe.

## Verdict: **NOT YET**

M is fixed. The single search picker follows the stated rule in every case I tried, typing into every editor type is exact (K), and L and E–J hold. All five M sabotages are caught, the suite passes, and axe is clean on the open pickers.

Two problems remain:
- **N**: one path in the new Multiple choice picker empties a cell.
- **O**: an older grid bug I found by accident this round. It **writes one record's value into another record**, and it is the most serious finding of this change.

### FAIL O: an editor opened while the rows are reloading writes the old row's value into whichever record moves into that row

During my axe scan, record `k0` had its Key silently changed to `axe1`, the Key of a different record. The history shows it as a normal edit by me. I reproduced it on a clean table (`alpha/first`, `beta/second`, `gamma/third`):
1. Click row 1's Note (alpha), making it the active cell.
2. Type into Search (`gamma`), which reloads the rows.
3. Before the reload lands, click row 1's Note again. Clicking the active cell opens its editor, which holds alpha's `first`.
4. The reload lands, so row 1 is now gamma.
5. Click anywhere else. The editor commits: **gamma's Note becomes `first`** (v2).

A second run with typing: the editor opens holding `first`, I select all and type `ZZ`, the rows change to beta, and on commit **beta's Note becomes `first`**. What was typed is lost as well.

Two users' records were changed without either user choosing to (screenshot `05-stale-editor.png`). The probe used a 700 ms delay on the records request to make the timing repeatable, but the incident in my scan happened with **no injected delay**. The same probe on **f255dff** gives the same result, so this is not a regression from M; earlier checks never opened an editor while a reload was in flight. It will happen whenever the rows under an open editor change: search, filter, sort or paging, typing then clicking quickly. No test covers it.

### FAIL N: Multiple choice, Enter on an already-chosen option removes it, so typing its name can empty the cell

The builder's rule reads "multiple choice adds the pick" and "a keypress never empties a cell". When editing starts **by typing**, that holds: typing `red` + Enter on `["red"]` keeps `["red"]` (v1). But when editing starts with **Enter, a double-click, or a click on the already-active cell**, Enter on a chosen option **removes** it (the code's own comment: "Enter on one already chosen, from the list, removes it"):

| Start | Then | Stored |
|---|---|---|
| `["red"]` | Enter, type `red`, Enter | **null**: the cell is emptied (`03-mc-enter-red-emptied.png`) |
| `["red"]` | double-click, type `red`, Enter | **null** |
| `["red","blue"]` | Enter, type `red`, Enter | `["blue"]` |
| `["red"]` | Enter, ↓, Enter | null |

Undo restores it. A toggle in an open checklist is a common pattern (the last row shows that case), so the owner may accept removal when the user moves to a ticked option. But typing a value's name and getting that value removed is the opposite of what was typed, and it contradicts the stated rule. The same keys (`red`, Enter) give opposite results depending on how the editor was opened.

## M, re-probed (real key presses, stored values from the API)

**Single choice** (options North, South, Northeast, West; cells start at West):

| Keys | Picker before the last key | Stored |
|---|---|---|
| `so` Enter | `*South` (the single match is highlighted) | South |
| `no` Enter (two matches) | North, Northeast, nothing highlighted | **flagged `no`**, shown "no (doesn't fit Single choice)" |
| `no` ↓ Enter | `*North` | North |
| `north` Enter (exact + prefix) | North, Northeast, none highlighted | North (the flagged text re-parses to the exact option) |
| `x` Enter (no match) | none | **flagged `x`** |
| `x` Escape / `so` Escape | — | **West** (restored, v1) |
| Enter Enter | empty search, nothing picked | West (v1) |
| Enter, `so`, Enter | `*South` | South |
| Enter Escape | West highlighted | West (v1) |
| empty cell, `x` Enter | — | flagged `x` |
| Delete | — | null (Delete clears, by design) |

**Multiple choice** (red, green, blue, grey; cells start at `["red"]`):

| Keys | Stored |
|---|---|
| `gree` Enter | `["red","green"]` (added) |
| `g` Enter (green and grey match) | flagged `"red, g"` (red is kept inside the flagged text) |
| `g` ↓ Enter | `["red","green"]` |
| `x` Enter | flagged `"red, x"` |
| `x` Escape | `["red"]` (v1) |
| `red` Enter (typed start) | `["red"]` (v1) |
| Enter Enter | `["red"]` (v1) |
| Enter, `blu`, Enter | `["red","blue"]` |
| Enter Escape | `["red"]` (v1) |
| **Enter, `red`, Enter** | **null** (FAIL N) |

**Link** (Acme Traders, Bharat Metals, Acorn Ltd):

| Keys | Stored |
|---|---|
| `Bh`, wait, Enter | Bharat Metals (single match highlighted) |
| `Ac`, wait, Enter (two matches) | flagged `Ac` |
| `Ac` ↓ Enter | Acme Traders |
| `zz` Enter | flagged `zz` |
| `zz` Escape | restored (v1) |
| `Bh` + Enter **before the list arrives** | flagged `Bh` (by the rule: nothing highlighted yet) |
| Enter Enter | unchanged (v1) |

## K, L, E–J spot-check

- **K**: typing straight into every editor, stored exactly: Text and Long text `Hello world`, Number 1234.5, Whole 42, Currency 1234.56, Percent 12.5, Yes/No `y` → true, Date `14/06/2024`, Date & time `14/06/2024 09:45`, Single choice `so` → South (`nort` matches two, so it is flagged), Multiple choice `gre` → `["green"]`, Email, Phone `+91 98000 40000`, URL, Link `Bh` → record 2, and `Bharat Metals` → record 2.
- **L**: CR/CRLF are stored as `\n` via the API, flagged values, PATCH and both imports, with no CR byte in the database. The export of 24 records (Python `csv`): BOM, no CR byte, 25 rows × 3 fields, no row starting with a formula character. Re-import: **24 unchanged** in CSV and .xlsx.
- **CSV basics**: `basics.csv` round trip gives 4 unchanged in CSV and .xlsx.
- **E**: Whole number text kept flagged; import fails rows 2 and 3.
- **F**: 5 unchanged in CSV and .xlsx.
- **G**: Percent suggested, 12.5 stored.
- **I**: `.250` and `.001` kept; noise → 09:15.
- **J**: Long text spaces kept via POST, PATCH and flagged; Text trimmed.
- **D79**:
  - formula round trip: 11 unchanged in CSV and .xlsx;
  - every row fails: no table;
  - date order: US month/day, UK day/month.

## Checks

| Step | Exit | Time |
|---|---|---|
| `npm ci` | 0 | 5 s |
| `npx playwright install chromium` | 0 | 0 s |
| `.env`, `generate:key`, `DATABASE_URL`, `createdb todo_adonis_t_v07g`, `npm run migrate` | 0 | 1 s |
| `npm run check` | 0 | 14 s (openspec 10 passed) |
| `npm test` (once) | 0 | 191 s, **295 passed (295)** |

- `git status --porcelain` was empty after setup, the suite, the sabotage runs and at the end. For the f255dff comparison I checked out that commit in the clone and then back to ccf3b34; the tree was clean afterwards.
- **Test changes** against f255dff: only the lines named in the brief. In "typing straight into a cell … for every editor type":
  - `['region', 'S']` → `'Sou'`;
  - the Space press after typing `b` into Tags was removed (Enter now picks);
  - the expected tags `['Blue']` → `['Red', 'Blue']`, with the comment "The picked option is added to those already there (M)".

  Everything else is additions (133 lines of new picker tests). Nothing else was weakened.
- **Sabotage** (change-07 files, baseline 93 passed), all **caught**:

| Sabotage | Failed tests |
|---|---|
| M: a single match is not highlighted | 3 |
| M: Single choice with no match saves empty | 1 |
| M: Multiple choice with no match saves empty | 1 |
| M: Multiple choice replaces instead of adding | 2 |
| M: Escape commits instead of restoring | 2 |

- **axe on the open picker** (WCAG 2.2 AA), light and dark: **0 violations in 12 scans**. States: Single choice opened by Enter; Single choice typed with two matches; Single choice with no match; Multiple choice opened by Enter; Multiple choice typed with one match; Link typed. (The first attempt at this scan is where FAIL O showed up. The scans were re-run by row position, and the open picker is in the screenshots.)

## UX points (not FAILs)

- In Multiple choice, a no-match or two-match Enter keeps **the existing picks inside the flagged text** (`"red, g"`). The cell's real value becomes null until it's fixed, so a filter on `red` no longer finds that row.
- The search matches anywhere in the name (`includes`), so `e` offers most options. This is fine with the single-match highlight.
- A quick `Bh` + Enter on a link, before the results arrive, flags `Bh` rather than linking. This follows the rule; nothing is lost.
- Clicking an already-active cell opens its editor. That is how FAIL O is reached with the mouse.
- Carried over:
  - flagged Long text that is empty or whitespace gets "The long field must be defined";
  - a table made by import doesn't keep the date order;
  - a hand-typed CSV `'=text` loses its apostrophe.

## Real database check

`todo_adonis` before and after: users 2, projects 2, todos 9, stars 0, every tables-metadata table 0 rows, 7 migrations, schema `public` only, and the md5 of every todo, user and project row identical. **Unchanged.**

## Timeline (commit times, +0530)

| Event | Time |
|---|---|
| First change-07 commit (8385d2e) | 29 Sep 18:52:53 |
| Ready 6 (f255dff) / VERIFY-6 (7782693) | 30 Sep 00:44:50 / 06:48:01 |
| 5037617 M; 4adee66 lint | 06:52:41 – 06:53:30 |
| **ccf3b34** seventh ready | 06:57:43 |

This fix round took about 10 min after VERIFY-6. Total from the first change-07 commit: about 12 h 5 min of wall time, including the overnight gap between checks 6 and 7. No builder transcript was consulted.

## Files and cleanup

`scratchpad/screens-adonis-07g/`:
- `01-mc-picker.png`, `02-mc-toggle-off.png`, `03-mc-enter-red-emptied.png` (FAIL N), `05-stale-editor.png` (FAIL O);
- `axe-{light,dark}-*.png` for the 6 picker states;
- `evidence/`: the regenerated spot-check files and exports (`breaks-export.*`, `basics-export.*`).

The dev server was stopped by SIGTERM (port 52888 free). `todo_adonis_t_v07g` was dropped; `todo_adonis`, `todo_adonis_dev` and the owner's `todo_adonis_t_review07` remain. The clone was removed. Processes that aren't mine, including the 8121 review preview, were left running.
