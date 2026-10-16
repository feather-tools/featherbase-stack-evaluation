# AdonisJS change 07 (Tables from Excel or on screen): re-check

- Date: 2026-09-29
- Source: `featherbase-stack-implementations/adonis`, branch `claude/adonis-tables`, HEAD **9b9403e** ("Change 07 verification fixes: progress entry and checklist run"). Confirmed on the branch ref and in the clone. There are 12 commits since 0bed47b (29 files, +1,529/−88).
- Fresh clone at `scratchpad/verify-adonis-07`, removed afterwards. The throwaway database `todo_adonis_t_v07r` was made with `createdb` and a plain name (login from PG environment variables, never printed), and dropped at the end. `todo_adonis` was only read. `todo_adonis_dev` was not touched.
- Port: one OS-picked port (51613). Other sessions' processes were left alone: `ace serve` 2642 and 21271, the servers 19827 and 76635, and the 8101 preview (73917).
- Tools: Playwright 1.63 + Chromium, driven by role and accessible name; axe with wcag2a/aa, 21a/aa and 22aa. Spreadsheets were generated independently with openpyxl (`evidence/gen2.py`: phones in four spellings, quarter-hour and float-noise times, 16+ digit numbers, 3-decimal currency), and every download was opened with openpyxl.
- Method: the same as `VERIFY.md` (first check), plus the coordinator's list and the added F9 shape probe.

## Verdict: **NOT YET**

All seven first-check FAILs are fixed, and each fix is guarded by a test (see §5). The dev command now stops on every signal. Four new problems block acceptance. Two break the change's own rule, *never lose or silently change a value* (A, B). One loses a save (C). One is a contrast failure (D).

### FAIL A: a Number, Currency or Percent value too small for a double silently becomes 0 (D77)

`1e-400` in Number is stored as **0**, with 201 and no flag. This happens:
- as a raw JSON number (POST and PATCH);
- as `flagged` text (the grid and paste path);
- as `0.000…(399 zeros)1`;
- typed in a **grid** cell (Pct cell shows `0%`);
- **pasted** (a value of 0 stored);
- in the **form** (Save, no error, stored 0);
- in an **import**: `underflow.csv` Amount `1e-400` is suggested as Number with 0 misfits and imported as 0.

D77: "any value a type can't hold exactly is kept flagged, not rounded." The digit check counts significant digits (1), not magnitude. `1e400` is refused ("must be a number"), and the smallest double `5e-324` and `1e-20` are kept exactly. This is also Elysia's F9 case (`1e-400` into Number). No test covers underflow.

### FAIL B: CSV export rounds numbers to display precision

The .csv holds "values as the grid shows them" (builder's gap 43), and the grid display is rounded:
- Number `0.123456789012345` → `0.123456789`;
- Percent `12.3456789012345` → `12.3456789012%`;
- Number `1e-20` → **`0`**.

So a CSV export silently changes stored values (`evidence/probe-export.csv`, `ui-probe-export.csv`). The .xlsx export keeps every one exactly. The first check (and Elysia's) listed display-precision CSV as a UX note. Under D77 ("never rounded") and the coordinator's "nothing anywhere rounds silently … export", I record it as a FAIL. **The owner may prefer to rule on gap 43 instead.** The grid itself shows the full value when editing (`0.123456789012345`), and the form shows it in full.

### FAIL C: "dry runs give back the record ids" hands out ids that are already taken

`giveIdsBack` rewinds the table's id sequence to where it was before the dry run. It skips the rewind only if someone took an id *after* the dry run ended. An insert that commits **during** the dry run isn't detected.

Probe (`r13.mjs`): a 5,000-row dry run into table Race (ids 1–3 used) took 4.4 s. Meanwhile Sam added records every 20 ms and got ids 4, 12, 27, 46 … 5154 (about 150 records). After the dry run the sequence was back at 3. Ann's next adds got 5, 6 … 11, then **500 `Internal server error`** (server log: `23505 duplicate key value violates unique constraint "race_pkey"`), then 13, 14. Every one of Sam's ids will make one later add fail the same way, in the grid, the form, the API or an import. That is a lost save, from a feature meant only to tidy id gaps. With nobody else writing, the give-back works: ids continue with no gap.

### FAIL D: the "Remove column" confirm button is unreadable in dark mode

On Change table → Remove a column, in dark mode, the button "Remove Code and 3 values" is `#171717` text on `#4b2f30` (destructive/20 over the dark dialog). That is **1.49:1** (axe `color-contrast`, `axe-dark-remove-dialog.png`). Light mode passes. The Delete record confirmation passes in both themes. The builder's axe tests don't open this dialog.

## The first check's FAILs, re-probed

| # | First check | Now | Evidence |
|---|---|---|---|
| 1 | Phones suggested as Whole number, "all 120 fit", rewritten | **Fixed.** `+91 98000 40001`, `(044) 2345 6701` and `98000-40001` are suggested as **Phone** with 0 misfits, in .xlsx and .csv, and stored exactly as typed in `text` columns. A plain `9800040001` is Whole number (digits unchanged). Leading zeros stay Text. The suppliers sheet: Phone → Phone, Rating Whole number "3 of 120" | `r1`, `r2` |
| 2 | NUL is a 500 | **Fixed.** 422 naming the field for every place tried: record values and keys, flagged values and keys, PATCH, choice option name and colour, column description and default, table name, comment, search, filter value, saved view search, import destination name. A CSV with NUL gets 422 "Row 3 holds a NUL character…". A NUL in a URL path is a 404 (the message echoes `\u0000`, nothing internal). openpyxl can't write NUL into .xlsx (XML forbids it), so CSV covers uploads | `r4`, `r5` |
| 3 | Past 15 significant digits silently rounded | **Fixed, except underflow (FAIL A).** Raw JSON `12345678901234567.891`, `1.0000000000000001` and `0.1234567890123456` in Number get 422 "has more than 15 significant digits, so it can't be kept exactly". Currency `12.345` gets 422 "has more decimals than ₹ allows (2)". Whole number past 2^53 gets 422. In `flagged` all of these are **kept as typed**. Grid typing and paste flag them ("doesn't fit Number"). The form shows the inline error and saves nothing. Import lists them as failed rows with both reasons. 15-digit values are stored and read back exactly | `r3`, `s1`, `r2` |
| 4 | Focus drops to `<body>` after closing panels and dialogs | **Fixed.** Keyboard only: form Escape and Close → the grid; New record Escape and Create record → "New record"; Keep mine and Keep theirs → the grid on that cell; retype Cancel, Escape and keep-flagged → the column's Type select; remove Keep it → that column's Remove; remove confirm → the next column's Remove. (A `<body>` result I first got came from my script: Playwright's `selectOption` doesn't focus the select, so there was nothing to return to. With the select focused first, as a click does, focus returns every time) | `s2`–`s5` |
| 5 | Conflict cell shows the other value twice | **Fixed.** The cell reads **"Yours: 1 · sam@example.com: 4"**, and the notice reads "…changed it to 4; yours is 1" with Keep mine / Keep theirs. Keep mine saved 1 (v3, Ann); Keep theirs kept 2. The status line no longer says "Saved" | `03-conflict.png` |
| 6 | Import page loses the first click and quick choices | **Fixed.** With every `PATCH` held 1.5 s: type a name then click Import at once → the name is saved, then `run` → "30 were added", table created. Update mode, then Match on Code, then Note → new column, then Check, all at once → three queued PATCHes in order, then `dry-run`: "3 will be updated, 1 matched nothing". Both choices survive a reload. Keyboard Enter on Check right after an edit also runs | `s6` |
| 7 | Document can't filter or sort | **Fixed.** Each table's `filters` and `sorts` parameters carry a description and a per-column `oneOf` schema, with column ids, operator enums and their meanings. The document is valid (Hyperjump OAS 3.1 `schema-base`, swagger-parser). Using only the document on a fresh table: the filter (Qty `gt` 2 and Done `is_yes`) and sort (Qty desc) validate against the document's schema with Ajv, the answer is right (Sprocket 7, Widget 3), and the response validates too. Unknown column (99999), another table's column, unknown operator, operator of another type, missing operator, wrong value type, empty value, sort on an unknown or foreign column, bad direction → **422** naming the field | `r11` |

### Elysia's F9 shapes (coordinator's added probe)

All of these get **4xx**:
- object, `["a","b"]`, number or boolean into Text (422);
- `[1]`, `"5"`, object or `true` into Number (422);
- nested array, object, string or `[1]` into Multiple choice (422);
- `"yes"`, `1` or `[true]` into Yes/No; a number or object into Date; `"1"`, `1.5` or `[1]` into a Link (422);
- non-string `flagged` values; `fields` as an array or a string (422);
- bodies `[1,2]` (400 "must be a JSON object"), and `"hello"`, `42`, `null`, `true` (400); the same for PATCH, tables, views and comments.

**Exception: `1e-400` into Number → 201, stored 0 (FAIL A).**

Also noted: `["a","a"]` into Multiple choice is accepted with the duplicate kept.

**Large text:** the JSON body limit refuses 1 MB, 2 MB and 60 MB with **413** "request entity too large". Half a megabyte of Text is accepted into a Text column (no length limit on Text).

## The builder's other claims

- **D77**: Currency past 2 decimals is refused (or flagged); raw JSON number text is read. **Holds except underflow (FAIL A).** Currency is capped at 15 significant digits, so `99999999999999.99` (fits `numeric(18,2)`) is refused, not rounded. That's a limit, not a silent change.
- **Excel times rounded to the nearest second**: holds. Quarter-hour date-time cells (00:00…23:45) import exactly. Float-noise serials `45457.4062499999` → 09:45:00 and `45457.4270833334` → 10:15:00. The .csv and .xlsx exports are identical under server `TZ` = UTC, America/Los_Angeles and Asia/Kolkata (each confirmed on the listening process).
- **`npm run dev` stops on SIGTERM, SIGHUP and SIGINT**: holds. Sent to npm, the port was free after 0.06 s, 0.54 s and 0.06 s respectively, with no survivor among the four processes. A SIGTERM straight to `ace serve`: 0.06 s. Final stop at cleanup: 0.07 s.
- **Dry runs give back record ids**: holds without concurrency (a new table's import starts at id 1 after its dry run; an existing table continues with no gap). **Unsafe with a concurrent writer (FAIL C).**

## 1. README from a fresh clone

| Step | Exit | Time |
|---|---|---|
| `npm ci` | 0 | 5 s |
| `npx playwright install chromium` | 0 | 0 s |
| `cp .env.example .env`, `node ace generate:key` | 0 | 1 s |
| `DATABASE_URL` set in `.env`; `createdb todo_adonis_t_v07r` | 0 | — |
| `npm run migrate` | 0 | <1 s (7 migrations) |
| `npm run check` | 0 | 13 s (tsc ×2, eslint, openspec 8 passed) |
| `npm test` | 0 | 139 s, **268 passed (268)** |
| `npm run dev` (`scripts/dev.mjs`) | running | `/health/ready` 200 |

`git status --porcelain` was empty after setup, after the tests, after the seven sabotage runs and at the end.

## 2. Scenarios and 01–06

- The change-07 scenarios were re-walked where the fixes touched them: import review, dry run and import, update prices (P001 120.50 with stock 50 kept, P002 stock 40, P003 both, "Rows that matched nothing: 5", Note added), two people edit one record, the record form, export. All pass. The Single choice editor: Enter opens on **North**, and a second Enter keeps it (version unchanged, no second editor).
- Failed-rows download (UI): "phones2 - failed rows.xlsx", sheet with `Row` 2, all original cells as typed (`12345678901234567.891`, `12.345`) and the Reason.
- 01–06 spot-check:
  - browser: add a todo (focus stays in the field), tick Done, All tasks ?filter=done shows it, New project, star it (the tab appears), the Tables section in the sidebar, axe 0 on the Projects page;
  - API: NUL title 422, blank title 422, malformed JSON 400, huge id 404, project NUL 422, empty move 422, signed out 401.

## 3. axe (WCAG 2.2 AA), light and dark

Every state below scanned **0** in both themes, except the two rows at the end:
- designer (empty and paste);
- grid with flagged cells;
- filter popover open;
- grid with a conflict;
- record form; New record;
- Delete record confirm;
- Change table; retype rehearsal;
- upload review; review after Check; import into existing, done.

| State | Light | Dark |
|---|---|---|
| **Remove column confirm** | 0 | **1 (FAIL D)** |
| Export, column and Account menus open (whole page) | 1 | 1 |

On the open menus, axe reports `aria-hidden-focus`: Radix's modal menu hides the page behind it. Change 06's accepted axe test scans only `[role="menu"]` for exactly this reason, and Tab stays inside the menu. So this is the accepted change-06 behaviour, not a new failure. A `color-contrast` hit inside the column menu was the fade-in animation: 0 after it settled. Dark was confirmed by `body` background `oklch(0.145 0 0)`.

## 4. Spec and ENGINEERING match

`ENGINEERING.md` and changes 01–06 are identical to the canonical spec. The canonical spec was renumbered at 20:54 (09bc177: new 08 change tables, 09 table history, rebuild moved to 10), after this branch took its copy. So the branch lacks 08–10 as renamed, and its `07-tables/proposal.md` still says "change 08" in two cross-references where canonical says "change 10". The change-07 requirements and scenarios are identical. This needs a merge from the coordinator's side; it isn't a behaviour FAIL.

## 5. Break-the-behaviour (scratch clone, restored each time)

Baseline: the change-07 files (`tables_api`, `imports_api`, `tables`, `imports`, `field_types`), 66 passed.

| # | Sabotage | Caught by | Result |
|---|---|---|---|
| 1 | **Keep theirs doesn't return focus** (the builder's unseen-fail test; `focusCell` removed in `show.tsx`) | "choosing Keep theirs keeps Sam's value, and focus goes back to the cell" | **caught** (1 failed) |
| 2 | **NUL in a URL path reaches the code** (the builder's other one; the `id` route matcher accepts any text) | "a NUL character in a URL path … is a 404, never a 500" | **caught** (1 failed) |
| 3 | a retype drops non-converting values | *Change a column's type* ×2 | caught (2) |
| 4 | version check off | *Two people edit one record* ×3 | caught (3) |
| 5 | blank import cells overwrite | *Update prices* | caught (1) |
| 6 | the D77 digit check always passes | "a number is never changed silently…", "numbers a column can't hold exactly…" | caught (2) |
| 7 | the NUL guard off | "a NUL character anywhere is refused with a 422…" | caught (1) |

## 6. Traceability

- New tests match the fixes: phones, NUL (body and path), digits and decimals, focus after form, dialogs and conflicts, the conflict cell text (now "Yours: … · …"), the import queue, filter/sort description and 422s, dry-run id give-back, times to the second, and dev stopping.
- **Not covered:**
  - underflow to 0 (FAIL A);
  - CSV export precision (FAIL B);
  - a dry run with a concurrent writer (FAIL C);
  - dark axe on the Remove dialog (FAIL D);
  - duplicates in Multiple choice.
- `docs/spec-changes-for-upstream.md` adds gaps 47 (15 significant digits and 2 currency decimals, D77), 48 (phone-shaped numbers) and 49 (unknown filter columns → 422). design.md's "Built beyond the spec" list is still present.

## 7. Framework vs hand-rolled

FRAMEWORK-USAGE.md gains four rows, all "custom (small)", and each matches the code:
- focus return through Radix `onCloseAutoFocus`;
- the import page's promise queue;
- the NUL guard in the contract middleware;
- `scripts/dev.mjs` plus `term_as_int.mjs`, which run `ace serve` in its own process group and turn SIGTERM/SIGHUP into SIGINT.

The earlier rows are unchanged. FAILs A and C sit in hand-rolled code: the registry's digit check, and the sequence give-back in `app/tables/imports.ts`.

## 8. UX points (not FAILs)

- A 16-digit whole number within 2^53 (`9007199254740992`) is refused with "more than 15 significant digits", which reads oddly for a whole number.
- The grid shows `0` for `1e-20` and `0.123456789` for 15-digit values; the full value appears only when editing.
- In the saved view (`PUT /view`), unknown columns in filters or sorts are dropped silently (200), while the records list refuses them (422).
- An extra property inside a filter is ignored, though the document's schema says `additionalProperties: false` (the project's rule is "unknown fields are ignored").
- Text columns have no length limit short of the 1 MB body limit.

## 9. Real database check

`todo_adonis` before and after: users 2, projects 2, todos 9, stars 0, every tables-metadata table 0 rows, 7 migrations (last `…_create_data_tables_table`), schema `public` only, and the md5 of every todo, user and project row identical. **Unchanged**, and the same as before the first check.

## 10. Timeline (commit times, +0530)

| Event | Time |
|---|---|
| First change-07 commit (8385d2e design) | 18:52:53 |
| First ready (0bed47b) | 20:16:26 |
| First check recorded (831ed74, NOT YET) | 20:58:07 |
| Fixes 01112d9 → 90f64a5 (phones, NUL, digits, filters, focus, conflict cell) | 21:05:43 – 21:10:41 |
| c515200 import queue; ccde093 dev stop; f3b8f0f id give-back; e0a08d6 docs | 21:16:51 – 21:27:45 |
| dc89716 D77 (currency decimals, raw JSON numbers), Excel times | 21:53:06 |
| **9b9403e** second ready | 22:00:34 |

The fix round took about **1 h 2 min** from the first check to second ready. Total from the first change-07 commit: about 3 h 8 min. No builder transcript was consulted.

## 11. Files and cleanup

`scratchpad/screens-adonis-07b/`:
- screenshots `01`–`07` and `axe-{light,dark}-*.png` for 14 states;
- `evidence/`: the generated `phones2.xlsx/.csv`, `times.xlsx`, `underflow.csv`, `big.csv`, `nul.csv`, `gen2.py`, and every download (time exports under three TZs, probe exports, UI exports, failed rows).

The dev server was stopped by SIGTERM (port free in 0.07 s). `todo_adonis_t_v07r` was dropped. Only `todo_adonis` and `todo_adonis_dev` remain. The clone was removed. Processes that aren't mine were left running.
