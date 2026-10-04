# Elysia change 07 (Tables): third check

- Date: 2026-09-29
- Source: `featherbase-stack-implementations/elysia`, branch `claude/elysia-tables`, HEAD **f12bb02** ("Change 07: progress entry for the re-check fixes"). Confirmed on the branch ref and in the clone. That is 7 commits since 484fabd: 20 files, +520 / −70.
- Previous rounds: [VERIFY.md](VERIFY.md) (068b982) and [VERIFY-2.md](VERIFY-2.md) (484fabd), both NOT YET.
- Fresh clone: `scratchpad/verify-elysia-07c` (did not exist before). Removed afterwards.
- Throwaway database: `todo_elysia_t_v07c`, dropped at the end. `todo_elysia`, `todo_elysia_dev`, `todo_elysia_t_31bdb4d33c86` and `todo_elysia_t_preview07` were not touched. Ports were OS-picked: 53697 (API, then production), 56718 (484fabd side by side, for comparison), 57275/57276 (dev). The 8113 preview was left alone.
- Tools: raw JSON bodies sent from Python `urllib` (no client-side re-encoding). Spreadsheets generated with openpyxl: `shifts.xlsx` has a Notes sheet, a hidden sheet, two title rows, **all 96 quarter-hour Excel date-time cells** of 01/03/2026, 96 Excel date cells, money with 3 decimals, and 17-digit values. Every download was opened with openpyxl. Playwright 1.63 + Chromium from `acceptance/node_modules`. axe with wcag2a/aa, 21a/aa, 22aa.
- Specs: identical to the canonical ones except the known "change 08 / change 10" renumbering in `07-tables/proposal.md`. That is a wording difference only.

## Verdict: **NOT YET**, one small API item

Every item from VERIFY-2 is fixed, and D77 holds in every path I could reach through the UI (import, grid, paste, form and export). The new exact-number parser caused **no regressions**: the todo, project and auth routes still use Elysia's own JSON parser, and malformed JSON, large bodies and nested numbers all behave. What remains is in the records API only. It was already present at 484fabd (confirmed side by side), and I missed it in earlier rounds.

### F9: the records API still changes some values silently (Rules at a glance, D77)

| Sent to `POST /api/data/accounts/ledger` (raw body) | Column | Answer | Stored |
|---|---|---|---|
| `{"values":{"ref":{"x":1}}}` | Text | 201 | `"[object Object]"` |
| `{"values":{"ref":["a","b"]}}` | Text | 201 | `"a,b"` |
| `{"values":{"qty":[1]}}` | Number | 201 | `1` |
| `{"values":{"tags":[[["A"]]]}}` | Multiple choice | 201 | `{A}` (flattened) |
| `{"values":{"qty":1e-400}}` | Number | 201 | `0` (the literal underflows in `JSON.parse`; its 1 significant digit passes the 15-digit check) |

Also accepted: a body that isn't an object (`[1,2]`, `"hello"`, `42`) → **201**, creating an empty record. A Date & time sent as a JSON number (`12345`) is read as an Excel day number (1933-10-18). That is surprising for an API client, but it is by design ("Excel serial dates", Built beyond the spec), so it is an observation, not a FAIL.

The fix is small:
- refuse a value whose JSON shape doesn't match its type (a Text column given an object or array, a Number given an array, a nested array for Multiple choice);
- refuse a number literal whose parsed value is 0 or ±Infinity when its digits are not all zero;
- require an object body.

Nothing in the UI can send these.

## VERIFY-2 items

| # | Then | Now | Evidence |
|---|---|---|---|
| F6 | JSON numbers rounded to 15 digits | **fixed** | Raw bodies: whole numbers `9007199254740991` → **9007199254740991** and `1234567890123456` → **1234567890123456** (exact); `9007199254740993` → 422 "too large". Numbers `0.12345678901234567`, `1.2345678901234567` and `12345678901234567.891` → 422 "more than 15 significant digits…". `123456789012345` and `0.1` are kept. `1e20` is refused (the message says "more than 15 significant digits", which is odd but not silent). `1e400` → 422. `1.5e3` → 1500, `1E2` → 100, `1.0` into Whole number → 1, `2.5` into Whole number → 422 |
| D77 currency | `12.345` rounded to 12.35 | **fixed** | API (JSON number or text): `12.345`, `1.005` and `₹1,23,456.785` → 422 "has more than 2 decimal places"; `12.30` → 12.3; `1e2` → 100. **Import:** Cost retyped to Currency shows "3 of 96 values don't fit", and the dry run lists rows 15/25/35 with that reason. **Grid:** typing `12.345` keeps it flagged, shown as typed. **Paste:** `1.005` is flagged in place. **Form:** `99.999` gets an inline error ("“99.999” has more than 2 decimal places") and the server keeps its value |
| D77 dates | — | **held** | A Date given `2026-03-01T10:00` or `01/03/2026 09:15` → 422 "has a time of day (use Date & time)". A Date & time with `.1234Z` → 422 "more than millisecond precision"; `.123Z` is kept |
| F8 | Excel 09:15 → 09:14:59 | **fixed** | All **96** quarter-hours imported from a Kolkata browser and again from a New York browser: 92 rows each (4 fail for other reasons), and **92/92** equal the sheet's time to the second on the importer's clock (SQL `to_char(... at time zone ...)`). 92/92 Excel date cells kept their day. The CSV and xlsx exports show `00:15`, `00:30`… exactly |
| F5 | NUL in `:module`/`:table` → 500 | **fixed** | `acc%00ounts`, `led%00ger`, `ledger?q=a%00`, and PATCH and DELETE with NUL in the path → 422 "Text can't contain the NUL character". Record and table ids with NUL → 422. There are no `Unhandled` lines in the server log |
| `timeZone` in the document | missing | **fixed** | The per-table list operation now has `filter, sort, q, timeZone, limit, offset`, with a description and an example. The document is still valid by the official 3.1 `schema-base` and `@readme/openapi-parser` |
| Focus after Keep editing | BODY | **fixed** | returns to the edited field (`Email`, value kept, inside the form) |
| Focus after rehearsal Cancel | BODY | **fixed** | returns to the column's row (twice); the type goes back to the saved one |
| A type change always shows its count | none when all convert | **fixed** | Rating Whole number → Text: "Change Rating to Text? All 3 values will convert. Cancel / Change to Text" |
| Double-clicked Add row | typing went nowhere | **fixed** | one new row, focus in "Name, row 4"; typed "Ganga Steel" + Enter created it |
| Undo of a paste leaves added rows | rows stayed | **fixed** | a 3-row paste over row 3 plus 2 new rows, then one ⌘Z → back to exactly Acme/Bharat/Chennai with their original values; the grid shows 3 rows |

## 1. README from a fresh clone, and stability

| Step | Exit | Time |
|---|---|---|
| `bun install --frozen-lockfile` / `bunx playwright install chromium` | 0 / 0 | 1 s / 1 s |
| `bun run db:migrate` / `build` / `check` | 0 / 0 / 0 | <1 s / 2 s / 3 s (openspec 8 passed) |
| `bun run test` ×3 | 0, 0, 0 | 107–108 s each; **API 93/0, browser 121 passed every time** |
| `bun run start` | ready | `{"ready":true}` |

- No stalls. SIGTERM with 30 concurrent `GET /api/tables` in flight → exit in 0.14 s, port freed.
- Dev: `dev:server` + `dev:web` on free ports. Sign-in, a record created through the Vite proxy (the 16-digit whole number was kept exact) and `/tables/5` all returned 200. Both stopped, ports free.
- `git status --porcelain` stayed empty after everything (README steps, 3 runs, sabotages, dev). No test databases were left behind.

## 2. Body-parser regressions (the focus of this round)

The exact parser (`exact-json.ts`) is set as `parse` on the 9 table routes only. The todo, project and auth routes keep `parse: 'json'`.

| Probe | Result |
|---|---|
| Todo add / patch (`version: 1.0`) / 21-digit version / `projectId` 17-digit literal / move with a 17-digit id | 201 / 200 / 422 / 422 / 422, with plain messages. Unchanged |
| Malformed JSON: todo, sign-in, table (truncated, trailing comma, empty) | 400 "Request body must be valid JSON" everywhere |
| `text/plain` or form body to a table route | 400. A todo route accepts a JSON body sent as `text/plain` (201), which is Elysia's own lenient parser and unchanged |
| `application/json; charset=utf-8`, `APPLICATION/JSON`, a leading BOM, extra whitespace | accepted |
| A string containing digits, escaped quotes and a 17-digit run; `12` | stored exactly (`"a \" 12345678901234567 \\"`, `"12"`). The scanner skips strings correctly |
| Nested numbers: 17-digit literals in `flagged`, in import `rows` cells, in `rowNumbers`, a 16-digit `defaultValue` | kept as text in `flagged`; import cells fail with the 15-digit reason (the whole number 9007199254740991 is imported exactly); a 16-digit default is applied exactly (the `big` column filled new rows with 9007199254740991) |
| 2,000-deep nested array in a value | no crash (201), but see F9 (flattened) |
| 50,000-row import dry run (1.7 MB) / 50,000 17-digit literals (1.9 MB) | 200 in 1.17 s / 200 in 0.16 s (all refused, never rounded) |
| 50,001 rows | 422 ("Invalid request": correct, but a vague message) |
| One 60 MB text value | 201 in 1.07 s. There is no size limit on a Text value (observation) |
| A todo with a 5 MB title | 422 "Title is too long" in 0.85 s |
| Server health after all of it | 200 |

## 3. Scenario spot-checks (regression)

- **Import (new file):** PASS. The sheets offered are Notes, Shifts and "Hidden stuff (hidden)"; the header row is found as Row 4. Types: Shift id Text, Started Date & time, Day Date, Hours Number, Line Single choice. "N of 96 don't fit" appears where expected. The dry run lists failed rows by sheet row number, and the downloaded failed rows (opened) hold the original cells, a Row column and the reasons. *Observation:* `"12.3456789012345678 %"` is refused as "is not a number" rather than with the 15-digit reason. It is not silent.
- **Exports:** PASS. CSV and xlsx hold exactly the 90 rows and 8 columns shown. Flagged values come out as typed (`12.345`, `1.005`, `9007199254740993` as text cells). Money cells are `"₹"#,##0.00`, and dates and date-times are typed cells.
- **Choice picker, form, conflict:** PASS. The picker starts on North; Enter twice keeps North, and no listbox is left open. Discard returns focus to the row number and keeps the server value. The conflict view shows "5 · You: 1" with Keep mine → 1 (Ann).
- **01–06:** PASS. A double Enter adds one todo (checked by API), focus stays in the add box, Done works, a project is created and starred (tab shown), dark survives a reload, the phone grid at 390 has no sideways scroll, and there are no console errors apart from the expected 401.

## 4. axe (WCAG 2.2 AA)

0 violations in all **22** scans, light and dark, across these 11 states: grid with flagged cells, choice picker open, form, form with an inline error, discard prompt, designer with option colours, upload review, import dry run, Columns page, rehearsal dialog, and Filter open.

## 5. Break-the-behaviour (scratch clone, restored each time)

| # | Sabotage | Test | Result |
|---|---|---|---|
| 1 | exact parser disabled: long literals no longer kept as text (`exact-json.ts`) | *Rules at a glance — a JSON number is kept exactly or refused, never rounded (F6, D77)* and *…a number literal with more than 15 significant digits is kept as its text* | **caught** (2 fail) |
| 2 | Excel times truncated to the second again (`Math.floor`, `spreadsheet.ts`) | *Import from Excel — a date-time cell arrives as the time the sheet shows (F8)* | **caught** |
| 3 | undo no longer removes rows a paste added (`Grid.tsx`) | *Scenario: Undo — undoing a paste removes the rows it added* | **caught** (1 of 30 tables tests) |

## 6. Traceability

Each fix has a named test: F6/D77 (API and parser), F8, F5 on a listening server, `timeZone` in the document, and the four keyboard items. Three of those were broken on purpose above, and all were caught. **Not covered:** wrong-shape values and underflow (F9), and non-object bodies. The builder's spec gaps now include #9–#11, and D77 is recorded in DECISIONS.md.

## 7. Hand-rolled vs framework

New this round: a hand-written exact-JSON body parser (about 50 lines). It scans for number literals outside strings, turns those with more than 15 significant digits into strings, then calls `JSON.parse`. It is plugged in through Elysia's per-route `parse` hook, which is a clean framework seam. NUL in the raw path is checked in the same `onBeforeHandle`. The Excel time rounding is one line on SheetJS's Date. The rest of the split is as before (registry, grid, per-table document entries hand-rolled; Elysia, Drizzle, TanStack, shadcn, SheetJS as libraries). F9 sits in the registry's parsers, which call `String(raw)` / `text(raw)` on any JSON shape.

## 8. Screenshots and files

`scratchpad/screens-elysia-07c/` holds the upload review, grid with flags, form, after-paste, the all-convert rehearsal, the phone grid, and `axe-{light,dark}-*` for all 11 states. `evidence/` holds `shifts.xlsx`, the IST/NY and Costs failed-rows downloads, and the Costs CSV and xlsx exports.

## 9. Timeline (commit times, +0530)

| Event | Time |
|---|---|
| VERIFY-2 recorded (8cf4022) | about 21:15 |
| 8270007 NUL in path + `timeZone` in the document | 21:31:57 |
| 957abd1 F6, F8, D77 | 21:35:41 |
| 3002dd6 / 3150905 / 8b150c2 keyboard items | 21:38:09 / 21:40:05 / 21:41:52 |
| 9783110 docs; **f12bb02** progress | 21:44:26 / 21:49:30 |

That is about 35 minutes of commit time for the fix round.

## 10. Real database and cleanup

`todo_elysia` is the same at the start and at the end of this round: migrations 6; schemas `public`, `drizzle`; engine tables empty; todos 5, projects 2, users 1, sessions 11, project_stars 0.

The production server, the 484fabd comparison server and its worktree (removed with `git worktree remove`), and the dev API and Vite were all stopped, with their ports checked free. `todo_elysia_t_v07c` was dropped and the clone was removed.
