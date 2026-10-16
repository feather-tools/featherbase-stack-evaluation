# Elysia change 08 (Change a table after it exists): second check

- Date: 2026-09-30
- Source: `featherbase-stack-implementations/elysia`, branch `claude/elysia-change-tables`, HEAD **c26fa85** ("Keyboard test: tab at most once round the page's tab stops"). Confirmed on the branch ref and in the clone. There are 8 commits since the first check's 274c138: 42 files, +3,033 / −307.
- Fresh clone: `<verifier scratchpad>/v2e08`. A `git archive` copy (`serve/`) served the app for the probes. Both were removed.
- Throwaway databases: `todo_elysia_t_v2r` (README steps, the three suite runs and the sabotages) and `todo_elysia_t_v2p` (probes). Both were dropped at the end. `todo_elysia` was only read, in a read-only transaction and with `pg_dump --schema-only`. `todo_elysia_dev`, `todo_elysia_t_review07` and `todo_elysia_t_31bdb4d33c86` were not touched, nor were the previews on 8103 and 8123.
- Port: one OS-picked port (57215), for my server only, which I stopped at the end. The Adonis verifier's files and its `ace serve` in the same scratchpad were left alone.
- Tools: Playwright (the clone's own) with Chromium and real key presses, driven by role and accessible name. `@axe-core/playwright` with wcag2a/aa, 21a/aa and 22aa. Every stored value was read back from the API.
- The shell was blocked for a while, when the coordinator briefly moved the session into another worktree; after that was undone, I finished the check.

## Verdict: **NOT YET**

The fix round is solid:
- **Every earlier FAIL is fixed**: 1–13 and the .xlsx milliseconds, re-probed through the API and in the browser.
- The suite passed three runs in a row on a fresh clone, and five sabotages of this round's fixes were each caught.
- The key column works on its main paths.
- The picker rule holds for Single and Multiple choice.
- The real database is exactly as the builder claimed.

But the stale-value class isn't closed. Three new FAILs **write a value nobody chose** (N1–N3). Two more show or allow wrong data (N4, N5). There is also one older dark-mode contrast failure that no check had caught (N6).

## New FAILs

**N1. The link picker saves the previous search's result.** The results come from a request sent 150 ms after the last key, but Enter uses whatever results are on screen. Stale results are never discarded, and "the only result" is highlighted.
- The probe: type `Acme` and wait, so the list shows one result, *Acme Traders*. Then select all, type `Acorn` (40 ms between keys) and press Enter. **Acme Traders** is saved, although *Acorn Ltd* exists.
- Typing `Zed` after `Bharat` saves **Bharat Metals**, although nothing matches "Zed".
- The cell shows the saved record: no flag, no message.

| Search reply | Enter after the last key | Result |
|---|---|---|
| local server | 0, 40, 80 ms | **wrong record**, 6 of 6 |
| local server | 120, 160, 200 ms | correct |
| 400 ms late (a normal remote round trip) | 200, 350, 500 ms | **wrong record**, 6 of 6 |

This breaks the picker rule: "Enter picks the highlighted or only match; no match keeps the text flagged" must mean a match for what was typed. A fix: highlight only results fetched for the current search text. While a search is in flight, Enter should send the typed text for the server to match; that path already works (fast `P-104`+Enter links correctly).

**N2. Copying a link cell and pasting it can link a different record, silently.** A copied link cell puts its display value on the clipboard, and pasted link text is matched against the key column (D81).
- Products has a key column, Code. The record with Code `P-999` has the Name (its display value) `P-101`. Another record, *Widget*, has Code `P-101`.
- An order linked to P-999 shows "P-101". I copied that cell and pasted it into another order: the new order links to **Widget**. The status line said "Saved “O-3”".
- In the ordinary case (copying "Nut" when a key exists), the paste is kept flagged "Nut", as the builder's stated limitation says. The status still says just "Saved “O-4”".

  This happens because a pasted link is always sent as flagged text, and the grid never says whether the server matched it.
- Copying a link down a column is an everyday spreadsheet action, and in a keyed table it never works now. A fix: the grid's own copy carries the record id (or the key value) for link cells.

**N3. An open editor writes its old text over another person's newer change, with no conflict prompt, for every editor type.** This is the stale-editor class from Adonis O, in its "someone else's change" form.
- Setup: Ann's grid shows alpha's value as the old one (v1). Sam changes it (v2).
- Ann changes the search, and her rows reload. Before the reload lands she opens alpha's editor, which holds the old value. The reload brings Sam's v2, and the editor still holds the old value.
- Ann presses Tab or Enter **without typing**. Sam's value is replaced by the old one (v3), and nothing is said.
- If Ann types, her text overwrites Sam's without the Keep mine / Keep theirs prompt. The same edit without a reload does show that prompt (baseline D3).

| Editor | Sam set | Tab, nothing typed | Enter, nothing typed |
|---|---|---|---|
| Text | "sam" | reverted to "first" | reverted to "first" |
| Long text | "sam text" | reverted to "first" | reverted to "first" |
| Number | 99 | reverted to 1 | reverted to 1 |
| Date | 2026-12-31 | reverted to 2026-01-01 | reverted to 2026-01-01 |
| Email | s@x.in | reverted to a@x.in | reverted to a@x.in |
| Single choice | South | reverted to North | reverted to North |
| Multiple choice | [green, blue] | reverted to [red] | reverted to [red] |
| Link | Salem | **Sam's link cleared, "1" kept flagged** (the old id sent as text) | reverted to Chennai |

- The Text case reproduced with the list delayed 700 ms and with **no injected delay**. The type sweep used 700 ms.
- The cause: `versions.current` takes the newest version from every reload, so the old text is sent with the new version. The "unchanged, don't save" check then compares the old text with the new cell value.
- A fix: the editor keeps the version it was opened on and sends it. Or, when a reload changes the record under an open editor, treat it like the Keep mine / Keep theirs conflict.

**N4. A late reply for an older search replaces the newer one.** `loadFrom` doesn't discard out-of-date replies.
- I typed Search `a` (its reply delayed 1.5 s), then `alpha`. The box shows "alpha", but the grid shows all three rows and "3 rows", the result for "a".
- Fix 5 holds as the builder stated it (a late page never replaces a newer saved *record*). This is the same late-page class one level up: the rows shown don't match the search or filter shown. The same applies to filters and sorts, which use the same loader.

**N5. Flagged values in a key column escape "required and unique".**
- A key column Code (`101`, `X-1`, `X-2`) converted to Number: the rehearsal lists the 2 that don't convert, and after applying those records have no key value, only flagged text.
- A new record with the flagged key `X-1` is then accepted (201), so two records show Code "X-1". Neither can be found by typing or pasting its key.
- Choosing a key column over two rows both flagged `zz` reports "0 blanks, no duplicates" and succeeds.
- D81: the key is "required and unique", the value people identify a record by. Flagged text should count as a problem in the key rehearsal, and a flagged write to the key column should be refused (or a key conversion should require every value to convert).

**N6. The grid's status line fails contrast in dark mode (older, from 07).** "Saved “O-1”" and every other status message on the table page is `text-green-700` with no dark variant.
- axe reports 4:1 (#008236 on #0a0a0a, 14 px) whenever a message is showing.
- The line is in `Workspace.tsx` and dates from 9736810 (2026-09-29, change 07). Earlier scans ran while the line was empty. It is the same kind of fault as FAIL 13.

## Earlier FAILs, re-probed

| # | Result | Evidence |
|---|---|---|
| 1 Text → link matched ids first | **FIXED** | Invoices titled `1002, 1001, 2, 1` (ids 1–4). The conversion links `1`→id 4, `2`→id 3, `1001`→id 2; `9` stays flagged. API writes: text `"1"`→4, JSON `1`→1, `" 2 "`→3. `linkBy: 'id'` reads 1→1, 2→2, and 77 stays flagged. |
| 2 Multiple choice with a comma option | **FIXED** | Options `Bulk`, `loose`, `Bulk, loose`, `say "hi"` and `a;b`. Rows `[Bulk, loose]`, `[Bulk, loose]` (one option), `[say "hi", a;b]` and `[Bulk, loose, Bulk]` were exported from the browser to CSV (the option quoted: `"""Bulk, loose"""`) and .xlsx. Re-imported with update: **4 unchanged**, values and versions identical. |
| 3 Typing into Long text | **FIXED** | Typing straight into each of Text, Long text, Number, Whole number, Currency, Percent, Date, Email, Phone and URL, at 0 and 80 ms per key, saves exactly what was typed. Replacing Long text `Xyz` by typing `abc` gives `abc`. |
| 4 Saves during a design change | **FIXED** | 40,000 rows and 8 writers (half sending `schemaVersion`) during a retype (0.32 s) and a database rename. Answers were only 200, 409 `design-changed` or 422; no 500s and no errors in the log. |
| 5 Late page replaced a saved value | **FIXED** | *Column retyped under me* with Ann's reload delayed 700 ms, 3 of 3 runs: stored `flagged: "four"` (v2), the cell shows "four", and opening its editor gives "four". But see N4. |
| 6 The form ignored design changes | **FIXED** | The PATCH body carries `"schemaVersion":1`. Retype under the form: the design-changed message, both fields kept, nothing saved (v1). A column removed under the form: the message names it and quotes what was typed, and the field goes. Saving again stores `qty: 7, note: "typed note"`. |
| 7 "Required from now on" never settled | **FIXED** | Two concurrent writes, default + fill blanks, deleting the blank rows, an import update and a two-row grid paste each settle it (the notice goes, `requiredPending: false`, CHECK `convalidated = t`). Retype with "clear" is refused on pending and settled columns. |
| 8 Table list stalled | **FIXED** | 54 tables, 10 pending columns. Bursts of 20, 50 and 100 parallel `GET /api/tables` all answer 200, as do `/api/todos` and `/api/health/ready`. See N7 for shutdown. |
| 9 Column named `t` | **FIXED** | Columns `t`, `cu`, `l`, and the database names `f`, `u`, `x`, `o`, `row`, `created_by_email` and `link_1` all list, add and update. So does a link into a table with a column `l`. |
| 10 "PG …" modules | **FIXED** | `m_pg_hostels`, `m_pg_toast`; a move to "PG Admissions" gives `m_pg_admissions`. |
| 11 Flagged text kept CR | **FIXED** | `ok\r=1+1`, `x\r\ny` and `a\rb\r\nc`, flagged in Text and in Number, are stored with `\n`. |
| 12 The options route | **FIXED** | `{}` and `add`+`rename` together give 422 "Say one change…". A line break, U+2028, 101 characters or a blank option give 422. `Bulk, loose; x` is accepted (decision 13). |
| 13 Dark destructive buttons | **FIXED** | axe in dark: clean on remove column, remove table and delete permanently. |
| .xlsx milliseconds | **FIXED** | `.999`, `.500`, `.123` and `.000` re-imported from .xlsx: 4 unchanged, and no value was rewritten. |

## Key column (D81 / S31)

| Probe | Result |
|---|---|
| Choose with a blank and a duplicate pair (browser) | **PASS.** The dialog lists "1 row has no Code" and "“P-102” is used by 2 rows", each with **Show them in the grid**, and "Use Code as the key column" is disabled. Show opens exactly those rows. I fixed both by typing in the grid; the dialog then says "Every row has a Code, and no two are the same", and applying gives "Code is the key column". It is required and unique, and the database has a validated `required` CHECK and a `unique` constraint. |
| Over the API | The rehearsal returns `blanks`, `blankRecordIds` and `duplicates`; applying before the fix gives 422. Make optional and not-unique are refused on the key. Long text, Multiple choice, Link, Yes/No, Currency and Date & time can't be the key (422). |
| Import defaults to it (browser, CSV `Code,Price`) | **PASS.** "Update rows that match" preselects **Code (key column)**; the dry run says 2 update and 1 unmatched ("no record with Code “P-900”"); the import updates exactly those. Over the API, update with no `matchOn` matches the key, and 422 if the key isn't mapped. The mode itself starts at "Add them as new rows", whose dry run fails the two matching rows as "already used" (UX 1). |
| Link by key: paste (browser) | **PASS.** Pasting `P-104` links to Nut. But N2. |
| Link by key: typing (browser) | **PASS** for `P-104`+Enter, fast or after waiting (the picker shows the single match, Nut). But N1. |
| Link by key over the API | `P-104`, `p-104` and ` P-104 ` → the record. `Thing` (a display value) → 422 while a key exists. A JSON id → the record; the id as text → 422. |
| Case | Keys `Q-1` and `q-1` can both exist (the unique check is exact), and a typed `Q-1` is then refused as "matches more than one record" (decision 10). |
| Rename (label and database) | The key is kept. Links and imports use it under the new name. |
| Type change | To a non-key type: refused with a clear message. To Number: allowed, leading to N5. |
| Removal | Listed in the dry run and the dialog ("The key column of Products — Products will have no key column"). After removal the table has no key, and typed links fall back to the display column. Restore brings the column back, still required and unique, but not as the key (decision 11). |
| A copied link cell pastes its display value | The builder's stated limitation, confirmed. It is worse than stated: N2. |

## Picker rule (browser, real keys, stored values)

| Single choice (start West; options North, South, Northeast, West) | Stored |
|---|---|
| `so` Enter | South |
| `no` Enter (North, Northeast) | flagged "no" |
| `no` ↓ Enter | North |
| `north` Enter | North |
| `x` Enter / Enter `x` Enter | flagged "x" |
| `x` Escape, `so` Escape, Enter Escape, Enter Enter | West (v1, unchanged) |
| Enter `so` Enter | South |
| Enter ↓ Enter | null: ↓ wraps from West onto the visible "No value", so this is an explicit pick |
| Backspace / Delete | null (clearing a cell, as in 07) |

| Multiple choice (start [red]; options red, green, blue, grey) | Stored |
|---|---|
| `gree` Enter | [red, green] (added) |
| `g` Enter (green, grey) | flagged "red, g" (red kept) |
| `g` ↓ Enter | [red, green] |
| `x` Enter | flagged "red, x" |
| `x` Escape, Enter Enter, Enter Escape | [red] (v1) |
| `red` Enter (typed start) / **Enter `red` Enter** | [red] (v1): Enter never removes (Adonis N doesn't happen here) |
| Enter `blu` Enter / Enter ↓ Enter / Enter ↑ Enter | [red, blue] / [red, green] / [red, grey] |
| Backspace / Delete | null |

Links: the rule holds only if Enter comes after the results arrive (N1).

## Stale-editor probes (list delayed 700 ms and 0 ms)

| Probe | Result |
|---|---|
| A: open the editor during a search reload (Adonis O), click away | Correct. alpha left the view, the edit was cancelled with a notice, and no record changed. |
| B: the same, typing `ZZ` | Correct. Cancelled; the notice quotes "ZZ". |
| C: sort moves the record under a typed editor | Correct. alpha = ZZ; the others are unchanged. |
| D: another person's change arrives in the reload | **FAIL N3** |
| E: edit, sort, Ctrl+Z | Correct. Undo reverted alpha (by record id). |
| G: a filter removes the record under a typed editor | Correct (notice). |
| H: paste while a reload is in flight | Correct. It went to the record visible at the time. |
| F: out-of-order search replies | **FAIL N4** |

## Tests, break-the-behaviour and the Tab-count change

| Step | Exit | Time |
|---|---|---|
| `bun install --frozen-lockfile` / `bunx playwright install chromium` | 0 / 0 | 2 s / 0 s |
| `bun run db:migrate` / `build` / `check` | 0 / 0 / 0 | 0 s / 2 s / 3 s (openspec 10 passed) |
| `bun run test` ×3 | 0, 0, 0 | 169 s, 167 s, 166 s; API **143/0** and browser **163/0** each time |

`git status --porcelain` was empty after the README steps, the three runs and the sabotages. The suite's own databases were dropped.

| # | Sabotage (restored after each) | Caught by |
|---|---|---|
| S1 | Typed link text that looks like an id is read as an id (`records.ts`) | API *Link by key* |
| S2 | The grid editor bound to its row position again (`rowOfTarget`) | both browser *an editor stays with its record* scenarios |
| S3 | Enter in Multiple choice toggles (removes a chosen option) | browser *Multiple choice adds the picked option* |
| S4 | "Required from now on" never settles after a record write | 3 API scenarios, including every path of FAIL 7 |
| S5 | A late page replaces newer records (`loadFrom`) | all 3 runs of *Column retyped under me — however late the reload* |

No test covers N1–N6, which is why the suite passes.

**c26fa85, the Tab limit, is legitimate, not expectation weakening.** `tabTo` is a search bound in a helper, not an assertion. The fixed 80 presses became "once round every focusable element + 10", and the helper still throws "Tab never reached the target". No expected outcome changed.

## axe (WCAG 2.2 AA tags), light and dark

I scanned 11 states in each theme:
- the grid with two-digit rows;
- the key column dialog with problems;
- the Single choice, Multiple choice and Link pickers;
- the "left the view" alert;
- remove the key column; remove a linked table;
- the design-changed notice;
- delete permanently;
- the import review matching on the key, after a dry run.

**Light: 0 violations.** **Dark: 0, except N6** (the status line, 4:1). FAIL 13's buttons are clean.

## Other checks
- **Spec sync (#14): PASS.** `ENGINEERING.md` and every change's proposal, specs and prototype (01–10) are identical to the canonical `spec/`. Tasks 1.1–3.1 and 2.3 are ticked. design.md has "Built beyond the spec" (#12). The stale `table-ops.ts` reference is gone.
- **01–07 spot-check: PASS.**
  - Todos: add 201; NUL title 422; malformed JSON 400; unknown route 404; ids `2.6`, `1e30`, 20 digits and `abc` give 422; a competing rename gives 409 with the other person's title in `current`; a retried add with the same `requestId` makes one todo; no cookie gives 401; deleting a project that has todos gives 409.
  - Tables (07): a Phone value `098400 12345` is kept as typed; 16 significant digits are refused; Currency `12.345` is kept flagged, not rounded; NUL in the path gives 422; an object value gives 422.
  - The builder's 01–07 browser tests passed in all three runs.
- **Stop (checklist #8)**:
  - idle: 0.06 s, port freed;
  - with 30 `GET /api/todos` or `/api/tables/1` in flight: 0.05 s, all 30 answered 200;
  - restart on the same port keeps the data (146 tables before and after);
  - with 30 table-list requests in flight: see N7.
- **Real database: exactly as claimed.**
  - `todo_elysia` has 8 migration records (the 8th applied 07:00:38). All 8 stored hashes equal the sha256 of the committed `drizzle/0000–0007` files, so it holds only the app's own migrations.
  - `pg_dump --schema-only` is **identical** to a fresh migration of the clone (767 lines, no diff).
  - todos 5 (md5 `722de508…`, the same as the first check's snapshot), projects 2, users 1, sessions 11, project_stars 0, and empty engine tables.
  - My snapshots before and after this check are identical.
  - The builder also migrated `todo_elysia_dev` by mistake; I didn't touch it.

## Minor
- **N7. SIGTERM with 30 `GET /api/tables` in flight** takes 10.05 s to exit (with 146 tables). 10 requests answer 200, **6 answer 500** (the log shows `PostgresError: Failed to read data`: the pool closed under them) and **14 get no response**. The port is freed at once. `server.stop()` doesn't finish within its 5 s allowance, so the pool is closed under live queries. The same load on `/api/todos` stops in 0.05 s with every request answered. The first check blamed this on FAIL 8; it outlives that fix. Not blocking on its own.
- The "left the view" notice says "You typed “first”" when nothing was typed (the old value).
- The README's 07 table still says column `DELETE` "needs `?confirm=<column name>`" (noted in the first check).

## UX points
1. Import into a table with a key column starts in "Add them as new rows". A file whose key values match existing rows could start in "Update rows that match", or the add-mode dry run could suggest it.
2. The grid shows the key column only as "Code *" (required); nothing marks it as the key.

## The builder's decisions 8–15 (my view)
8. **Typed or pasted link text is never an id.** Agree; it fixed FAIL 1. Combined with display-value copies it causes N2: the grid's copy should carry the id.
9. **Highlighting** (exact match, the only one starting with the text, or the only result). The rule is fine, but it must apply only to results fetched for the current text (N1).
10. **Key types; links ignore case, imports are exact.** The types are fine. The case mismatch makes `Q-1`/`q-1` legal keys that then can't be typed. Recommend case-insensitive uniqueness for text keys, or an exact match tried first.
11. **Removing the key leaves no key, and restore doesn't bring it back.** Agree. It's listed before removal. The restore message could say so.
12. **The API's `title` field keeps its name.** Acceptable. `displayColumnId` already names the concept; the owner may want `title` renamed while nothing is deployed.
13. **Option names checked the same everywhere; commas, semicolons and quotes allowed and quoted.** Agree. It round-trips (FAIL 2).
14. **The form doesn't re-save by itself after a design change.** Agree: the person should check first. Verified.
15. **An editor whose record leaves the view is cancelled, with a notice.** Agree, verified (A, B, G). The wording nit is under Minor.

## Timeline (commit times, 2026-09-30 +0530)

| Event | Time |
|---|---|
| First check NOT YET (2cfb7bd) | 06:46:32 |
| 258541d: server fixes | 06:57:54 |
| 7303387: spec sync, D81/S31 | 06:58:24 |
| Real `todo_elysia` migrated to 0007 (migration record) | 07:00:38 |
| 621e79d: D81 display and key column, server (contains 0007; its hash equals what was applied) | 07:04:45 |
| 0bcfef7: browser fixes, pickers, key column UI | 07:21:26 |
| 910bc75: docs | 07:23:00 |
| b3f694c: editors bound to their record | 07:26:27 |
| c382873 / **c26fa85**: ready | 07:26:34 / 07:30:21 |

That is 44 minutes from the first check's record to ready, and 32 minutes from the first fix commit. The real database was migrated from work that wasn't committed yet; the content was identical. I didn't have the builder transcript, so I couldn't record messages, tokens or setup time.
