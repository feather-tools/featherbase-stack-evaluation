# AdonisJS change 07 (Tables from Excel or on screen): eighth check

- Date: 2026-09-30
- Source: `featherbase-stack-implementations/adonis`, branch `claude/adonis-tables`, HEAD **de69124** ("Change 07 seventh-check fixes: progress entry and checklist run"). Confirmed on the branch ref and in the clone. There are 4 commits since ccf3b34: d4077aa (O), 803fd0f (N), cfb7108 (types), de69124 (progress).
- Fresh clone at `scratchpad/verify-adonis-07h`, removed afterwards.
- Throwaway database `todo_adonis_t_v08h`, made with `createdb` (login from PG environment variables, never printed) and dropped at the end.
- `todo_adonis` was only read. Not touched: `todo_adonis_dev`, the owner's `todo_adonis_t_review07`, and `todo_adonis_t_1790735601766_58eac6`, which was there before my run and isn't mine.
- Port: one OS-picked port (54996) for my dev server. The 8101 and 8121 previews and every other process were left alone.
- Tools: Playwright + Chromium with real key events, driven by role, accessible name and `data-record-id`; axe with wcag2a/aa, 21a/aa and 22aa. After every probe I read the stored values back from the API.
- Delays were injected with `page.route` on the table's records list (the reload), and on PATCH or POST where noted. Every case marked "no injected delay" reproduced without one.
- The check was interrupted once, when the coordinator briefly moved the session into another worktree and the shell refused commands. I resumed from the same clone and database.

## Verdict: **NOT YET**

**N is fixed.** In Multiple choice, typed text plus Enter never removes an option, however the editor was opened.

**O is fixed only for the case the builder tested:** text typed *before* the reload lands, then the editor committed.
- **The same user action still writes into another record:** keep typing while the reload lands, or press Enter or type once it has landed. The keys open a new editor on whichever record moved into that row position.
- **It needs no injected delay.** It happened in 9 of 9 runs.

**Four problems in the same family reproduce in a real browser** (P, Q, R, S). Each loses typed text or overwrites someone else's change, with no message.
- All five failures, O included, give the same result on **ccf3b34**, so none is a regression from this round. They are older paths the O fix doesn't reach.
- The spec lines they contradict:
  - "A pasted or typed value that doesn't fit the column stays visible and flagged, never dropped";
  - "if someone else changed that record since I loaded it, my save is refused and the conflict is shown";
  - "the same form creates new records" (P turns an existing record's form into that form).

Deciding which of P–S must be fixed in 07 is the owner's call. O is not open to that call: it writes into another record.

### FAIL O (not fixed): keys typed while a reload lands go into the record that moved into that row

Steps, on a clean table (alpha/first, beta/second, gamma/third):
1. Click alpha's Note.
2. Type `gamma` into Search.
3. Click alpha's Note again. The editor opens on alpha, as the builder's test does.
4. Select all and type `abcdefghijklmnop` at a normal pace, then press Enter.

| Injected delay | Typing pace | Runs | Stored |
|---|---|---|---|
| none | 60 ms/key | 5 | **gamma's Note** = `cdefghijklmnop` ×3, `defghijklmnop` ×2 |
| none | 40 / 80 ms/key | 2 | **gamma's Note** = `fghijklmnop`, `cdefghijklmnop` |
| 700 ms | 80 ms/key | 2 | **gamma's Note** = `klmnop`, `lmnop` |
| 1500 ms | 150 ms/key | 2 | **gamma's Note** = `lmnop` ×2 |

Alpha is never written, and no notice is left on screen; the status line says "Saved" (`11-typed-into-gamma-700.png`).

Here is the mechanism:
1. When the reload lands, the editor closes correctly and shows "Not saved … You typed: "ab"".
2. Focus returns to the grid, whose active cell is still row 1, now gamma.
3. The next printable key calls `startEditing(key)` on gamma, which also calls `setLostEdit(null)` and so clears the notice.

The same happens with no further typing: after the notice appears, Enter opens gamma's editor and the notice is gone, and typing `more` stores `more` in gamma (`12-notice-then-Enter.png`, `12-notice-then-type.png`). Nothing written by the user is lost from the server, but the notice that was meant to keep it lasts only until the next key.

Where the fix does work (typed before the landing, then committed), with a 1.5 s delay:

| Editor | Typed | Sort (the record moves to row 3) | Search (the record hidden) |
|---|---|---|---|
| Text (Key) | `KK` | follows; alpha = `KK` | nothing written |
| Long text | `long ZZ` | follows; alpha = `long ZZ` | nothing written |
| Number | `42` | follows; 42 | nothing written |
| Date | `14/06/2024` | follows; 2024-06-14 | nothing written |
| Single choice | `so` | follows; South | nothing written |
| Multiple choice | `gre` (two matches) | follows; flagged `red, gre` (by the rule) | nothing written |
| Link | `Bh` | follows; record 2 (Bharat) | nothing written |
| Text, pasted into the editor | `PASTED TEXT` | follows; alpha | nothing written |

The search, filter and sort runs with the builder's own steps (click the active cell or double-click; 0, 700 and 1500 ms; with and without typing; commit by leaving) never wrote into another record. When text had been typed, the notice showed it. VERIFY-7's original scenario (`alpha` → gamma's Note becomes `first`) no longer reproduces.

One more race: with filter and no delay, the reload landed between two typed keys. The notice showed `Z` for `ZZ`, and the second key was lost.

### FAIL P: the record form, open while a reload lands

**The record is no longer shown** (Search `gamma` typed, alpha's row number clicked before the 1.5 s reload lands, `FORMTEXT` typed into Note):
- After the landing the form's title is **"Record #undefined"**, the Note field is **empty**, and the button reads **"Create record"** (`06-form-after-reload.png`).
- Pressing it **creates a new, empty record** (id 4, every field null).
- Alpha is unchanged, `FORMTEXT` is gone, and nothing says so.

The cause: `RecordSheet` looks the record up in the grid's rows. When it isn't there, `RecordForm` gets `record={undefined}` and behaves as the new-record form.

**Someone else changed the record** (Search `a` keeps every row; Sam PATCHes alpha's Note to `SAM` while I type `FORMTEXT`):
- When the reload lands, the form's Note becomes **`SAM`**, `FORMTEXT` is gone, and there is no message.
- Save then sends nothing.

The control run shows the form's own rule: with no reload, Sam's change gives "…changed this record after you opened it. Their values are shown now; nothing of yours was saved."

### FAIL Q: an editor open across a reload saves over someone else's change

Steps:
1. The editor opens on alpha's Note (`first`).
2. Sam PATCHes it to `SAM` (v2).
3. A reload that keeps alpha shown (Search `alpha`, or Sort) lands.
4. I type `mine` and press Enter.

| Reload | Stored | Conflict shown |
|---|---|---|
| none (control) | `SAM` v2 | **yes**: "Not saved: someone else changed it first…", with Keep mine / Keep theirs |
| Search | **`mine` v3** | **no** |
| Sort | **`mine` v3** | **no** |
| Search, Enter without typing | `SAM` v2 (nothing sent) | — |
| Search, Multiple choice: Sam adds green, I type `blu` Enter | **`["red","blue"]`**: Sam's green is dropped | **no** |

The editor still shows `first`. The reload puts Sam's version under it, and my save goes out with that new version, so the version check passes (`09-overwrote-theirs.png`). This is the spec's scenario "Two people edit one record … I change the same record's rating from the old value".

### FAIL R: writes to a record that a reload has hidden are dropped silently

| Path | Steps | Stored | What I'm told |
|---|---|---|---|
| Queued edit | alpha Note `N1` Enter (PATCH delayed 1.5 s), alpha Key `K1` Enter (queued), Search `gamma` | Note `N1`, **Key still `alpha`** | nothing; the status stays **"Saving…"** |
| Waiting for Retry | alpha Note `N1` with the network down: "Not saved: Couldn't reach the server…" and Retry. Search `gamma`, network back, Retry | **`first` v1** | the message disappears; the status stays "Saving…"; clearing Search shows `first` |
| Paste | paste 3 lines at beta (the add-rows question opens), the search reload lands, "Paste without adding rows" | gamma = `P2`, **beta's `P1` dropped** | nothing |
| Undo | alpha Note `U1`, Search `gamma`, Ctrl+Z; clear Search, Ctrl+Z | `U1` both times | nothing; the undo was used up while alpha was hidden |

The code: `flush` takes the write off the queue, doesn't find the row, and returns. `setCells` only changes rows that are shown.

### FAIL S: typing along a new row loses the start of the next cell

Steps:
1. Click Add row.
2. Type `newkey` Tab `newnote` Tab `long words` Enter, at 60 ms per key.

| POST delay | Stored |
|---|---|
| none (2 runs) | key `newkey`, **note `ewnote`** |
| 300 ms | key `newkey`, **note `e`** |
| 1000 ms | note `newnote`, **long `s`** |

When the new row's first save lands, its id changes from the draft id to the real one. The editor then closes as "no longer shown", and the next key starts a fresh editor that replaces the cell. The notice flashes and is cleared by that key (`10-draft-row.png`).

## N, re-probed (Multiple choice red, green, blue, grey; Single choice North, South, Northeast, West)

| Start | Opened by | Keys | Stored |
|---|---|---|---|
| `["red"]` | Enter / double-click / click on the active cell | `red` Enter | `["red"]` (each) |
| `["red"]` | typing | `red` Enter; `RED` Enter | `["red"]` |
| `["red","blue"]` | Enter / double-click / click on the active cell | `red` Enter | `["red","blue"]` (each) |
| `["red","blue"]` | Enter | `Red` Enter | `["red","blue"]` |
| `["red","blue"]` | Enter | `green` Enter | `["red","blue","green"]` |
| `["red","blue"]` | Enter | `gre` Enter (two matches) | flagged `red, blue, gre` |
| `["red","blue"]` | Enter | Enter; Escape; ↓ Escape | unchanged |
| `["red","blue"]` | Enter | ↓ Enter; ↓ Space; `re` ↓ Enter | `["blue"]` (explicit) |
| `["red","blue"]` | Enter | click the ticked red / click green | `["blue"]` / `["red","blue","green"]` |
| `["red","blue"]` | typing | `r` ↓ Enter | `["blue"]` (explicit) |
| `["red","blue"]` | Enter | `red`, then click elsewhere | unchanged |
| `["red","blue"]` | Enter | **↓ Tab** / **↓, then click elsewhere** | **`["blue"]`** (see UX points) |
| `["red"]` | Enter | ↓ Enter | null (explicit removal of the only pick) |
| West | Enter | `so` Enter / Enter Enter / Escape | South / West / West |
| West | typing | `no` Enter (two matches) | flagged `no` |

## Spot-checks: K, L, M, E–J, D79 and axe

**K**, typing straight into every editor, stored exactly:
- Long text `Hello world`; Number 1234.5; Whole 42; Currency 1234.56; Percent 12.5;
- Date `14/06/2024`; Date & time `14/06/2024 09:45`;
- Single choice `so` → South; Multiple choice `gree` → `["green"]`;
- Email; Phone `+91 98000 40000`; URL; Link `Bh` → record 2.

Yes/No: `y` does nothing, and Space and Enter toggle. The design says "Space toggles Yes/No", and that code line is unchanged since 8109af1. VERIFY-6's row "`y` → true" was a recording slip, not a regression.

**L**:
- POST and PATCH (fields and flagged) store CR and CRLF as `\n`.
- `crlf-excel.csv` and `crlf.xlsx` each add 6 rows with no CR.
- The CSV export has a BOM and 0 CR bytes.
- Re-import gives **6 unchanged** in CSV and .xlsx.

**M**:
- Single choice: a single match is picked, two matches are flagged, Escape restores.
- Link: a single match is picked.

**Basics**: `basics.csv` round trip gives 4 unchanged in CSV and .xlsx.

**E**:
- `wholes.csv` into Whole number gives add 1, fail 2.
- Whole number text is kept flagged.

**F**: an every-type round trip gives 5 unchanged in CSV and .xlsx.

**G**: Percent is suggested for both columns; 12.5, 7.25 and 150 are stored.

**I**: `.250`, `.001` and `.999` are kept; noise → 09:15.

**J**: Long text keeps its spaces via POST and PATCH; Text is trimmed.

**D79**:
- `formula.csv` round trip: 8 unchanged in CSV and .xlsx.
- Every row fails: 422, "Every row failed, so no table was made…", and the table count is unchanged.
- Date order: US → mdy, UK → dmy, mixed → Text.

**axe**, WCAG 2.2 AA, light and dark (dark set the app's way, via the `app_theme` cookie, with `data-theme="dark"` checked): **0 violations in 12 scans**. States:
- the new "Not saved … You typed" notice;
- Multiple choice opened by Enter;
- Multiple choice with a ticked option arrowed to;
- Single choice typed with two matches;
- Link typed;
- the record form.

## Checks

| Step | Exit | Time |
|---|---|---|
| `npm ci` | 0 | 5 s |
| `npx playwright install chromium` | 0 | 1 s |
| `.env`, `generate:key`, `DATABASE_URL`, `createdb todo_adonis_t_v08h`, `npm run migrate` | 0 | 1 s |
| `npm run check` | 0 | 15 s (openspec 10 passed) |
| `npm test` (once) | 0 | 212 s, **299 passed (299)** |

- `git status --porcelain` was empty after setup, the suite, the ccf3b34 comparison (the browser code was checked out from ccf3b34 and then back to de69124), each sabotage run, and at the end.
- **Test changes**:
  - Since ccf3b34: only additions (123 lines in `tests/browser/tables.spec.ts`: the 3 O tests and the N test).
  - Since f255dff: the only removed lines are the 3 that VERIFY-7 reviewed (`'S'` → `'Sou'`, the Space press for Tags, `['Blue']` → `['Red', 'Blue']`).

  Nothing was weakened.
- **Sabotage** (baselines: the O group 3 passed, the N group 4 passed):

| Sabotage | Result |
|---|---|
| O: no "Not saved" notice when the record leaves | **caught** (2 of 3 fail) |
| O: no follow-or-close effect | **caught** (2 of 3 fail) |
| O: the whole grid and editors from ccf3b34 | **caught** (3 of 3 fail) |
| O: commit writes to the active row instead of the editor's record | not caught (3 pass): the effect keeps the active cell on the record |
| O: the editor rendered at the active position instead of its record | not caught (3 pass): same reason |
| N: the old rule (remove when not opened by typing) | **caught** (1 fails) |
| N: typed text plus Enter toggles | **caught** (1 fails) |

  The two uncaught ones duplicate what the effect already guarantees, so they are not gaps by themselves. No test covers keys typed *across* the landing (FAIL O), the form (P), the other user (Q), hidden-record writes (R) or new rows (S).

## UX points (not FAILs)

- In Multiple choice, ↓ onto a ticked option then **Tab** or **clicking away** also removes it. The stated rule names only Enter, Space or a click, so the owner may want leaving to keep the picks.
- The lost-edit notice is cleared by the next edit anywhere (`startEditing` calls `setLostEdit(null)`). It needs to last until it is dismissed for its purpose to hold (FAIL O).
- After the editor follows its record, an arrow choice in a picker (not typed) is not carried over. If the record leaves, an arrowed choice with nothing typed closes without a notice.
- Carried over: typing `y`/`n` into Yes/No does nothing; flagged empty Long text gets "The long field must be defined"; a table made by import doesn't keep the date order; a hand-typed CSV `'=text` loses its apostrophe.

## Real database check

`todo_adonis`, read-only, before and after:
- users 2, projects 2, todos 9, stars 0;
- every tables-metadata table 0 rows, 7 migrations, schema `public` only;
- the md5 of every todo, user and project row is identical.

**Unchanged.**

## Timeline (commit times, +0530)

| Event | Time |
|---|---|
| First change-07 commit (8385d2e) | 29 Sep 18:52:53 |
| VERIFY-7 recorded (090b5fa) | 30 Sep 07:22:55 |
| d4077aa O; 803fd0f N; cfb7108 types | 07:29:32 – 07:33:12 |
| **de69124** eighth ready | 07:37:49 |

This fix round took about 15 min after VERIFY-7. Total from the first change-07 commit: about 12 h 45 min of wall time, including the overnight gap. No builder transcript was consulted.

## Files and cleanup

`scratchpad/screens-adonis-07i/`:
- `01-lost-edit-notice-700.png`, `06-form-after-reload.png` and `07-form-after-submit.png` (P), `08-form-newer-version.png` (P);
- `09-overwrote-theirs.png` (Q), `10-draft-row.png` (S), `11-typed-into-gamma-{0,700,1500}.png` (O), `12-notice-then-{Enter,type}.png` (O);
- `axe-{light,dark}-*.png` for the 6 states.

`scratchpad/probes/` holds the probe scripts and their outputs. `scratchpad/evidence/` holds the import inputs (copied from VERIFY-7's) and the regenerated exports.

- The dev server was stopped (port 54996 free) and no clone process remains.
- `todo_adonis_t_v08h` was dropped, and the clone was removed.
- `todo_adonis`, `todo_adonis_dev`, `todo_adonis_t_review07` and `todo_adonis_t_1790735601766_58eac6` (not mine) remain.
- The 8101 and 8121 previews were left running.
