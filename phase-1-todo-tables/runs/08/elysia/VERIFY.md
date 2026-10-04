# Elysia change 08 (Change a table after it exists): first check

- Date: 2026-09-30
- Source: `featherbase-stack-implementations/elysia`, branch `claude/elysia-change-tables`, HEAD **274c138** ("Change 08: progress entry and checklist results"). Its merge base with `impl/elysia` is **a152cb7**. I confirmed both on the branch ref and in the clone. That is 10 commits: 75 files, +6,321 / −719.
- Fresh clone: `scratchpad/verify-elysia-08` (it did not exist before). A second copy made with `git archive` served the app, so test builds didn't collide with it. Both were removed.
- Throwaway databases: `todo_elysia_t_v08` (the README steps and suites), `todo_elysia_t_v08app` (probes) and `todo_elysia_t_v08empty` (a control), all dropped at the end. `todo_elysia`, `todo_elysia_dev`, `todo_elysia_t_preview07` and `todo_elysia_t_31bdb4d33c86` were not touched. Only OS-picked ports were used (49716 for the app, plus others for dev and start). The previews on 8101, 8103 and 8113 were left alone.
- The coordinator added two probes mid-check: bare CR and CRLF on every path (D80), and typing straight into a cell for every editor type. Both are below.

## Verdict: **NOT YET**

The 18 user scenarios all pass in a real browser when driven by role and exact name. Every change I forced to fail midway left the table, rows, design, constraints and history unchanged. Rehearsal numbers matched what applying did in all 12 conversions. OpenAPI 3.1 stays valid and follows every change at once. The real database follows every rename, move and retype. At 20,000 rows, every operation took 0.6 s or less.

Probing turned up silent or lost values in the class the 07 rounds kept finding:
- a wrong link from a conversion that reported "0 don't";
- a Multiple choice value rewritten by an export round trip;
- a Long text cell that saves its typed text out of order;
- typed values lost when a design change races a save.

Other problems: "required from now on" never becomes fully enforced on two paths. The form ignores design changes. One column name breaks a table entirely. The table list stalls under concurrent requests once a column is "required from now on". One of three suite runs failed.

## FAILs

1. **Converting text to a link matches ids before titles, silently.** The Invoices table has titles `1002, 1001, 2, 1` (ids 1–4). Converting Payments' "Paid for" (`1`, `2`, `1001`) to a link rehearses "3 convert, 0 don't". It then links `1` to Invoice **1002** and `2` to **1001**, while records titled "1" and "2" exist. `1001` falls through to id 2 by title. The D75 setting "match links by title" is overridden by any text that parses as an id (`convertColumn`: the id parse runs first, and the title lookup only runs if that fails).
2. **Multiple choice with an option that contains a comma still doesn't round-trip (07 follow-up #6).** The options are `Bulk`, `loose` and `Bulk, loose`. A row holding the two options `[Bulk, loose]` exports as `"Bulk, loose"`. Re-import reads the longest match and stores the single option `["Bulk, loose"]`, in both CSV and .xlsx. The dry run calls it "1 to update", so it isn't flagged as a change of meaning. Rows holding `Bulk, loose` alone round-trip fine.
3. **Typing straight into a Long text cell scrambles the text.** Coordinator's probe. Typing `Long typed text, fast!` into a Long text cell (no Enter first) saves `ong typed text, fast!L`. It does the same with an 80 ms delay between keys, and when replacing an existing value (`Xyz` → `yzX`). The first key lands after the rest, because the textarea's caret isn't moved to the end when it opens. The other 12 editor types saved exactly what was typed. Multiple choice and Link open a search picker instead: typing `Bulk` / `Madurai` and pressing Enter saves nothing (the value stays blank and nothing says why; see UX). `cells.tsx` is unchanged since 07, so this predates 08.
4. **A save during a design change on a large table is lost.** On a 40,000-row table, Ann types "four" in Rating while Sam converts Rating to Whole number. Result: "Not saved: Something went wrong." and the cell shows the old value, **3 of 3** times. Over the API, a write during a retype or a rename-in-database is a **500**: the server log shows `column "rating" is of type bigint but expression is of type text` and `column "rating" … does not exist`. The cause: a record write loads the design outside the transaction and never takes the table's advisory lock. So `schemaVersion` matches the old design, and the write then runs against the new one. The spec says the save is refused with an explanation and the typed value is kept.
5. **After a design change, the grid can show the old value although the new one was saved.** The builder's own browser test *Scenario: Column retyped under me* failed in suite run 3 of 3: the cell showed "3", not "four". I made it happen every time by delaying Ann's record reload by 700 ms. The notice says "your entry is kept". The server holds `flagged: {rating: "four"}` (version 2). But the cell shows `3`, and opening its editor gives `3`, so the next edit would overwrite Ann's value. The reload that follows the design change lands after the saved record and replaces it.
6. **The form ignores design changes.** It sends no `schemaVersion` (the PATCH body is `{"values":{"rating":"four","note":"typed in form"},"version":1}`).
   - Sam retypes Rating to Whole number: Ann's Save shows "Rating is not a whole number." / "A field needs attention". Nothing says the design changed. Her "typed in form" Note isn't saved either.
   - Sam removes Note: Save shows `Unknown column "note".`, and Ann's valid Rating isn't saved.
   - In both cases the grid behind the form keeps the old design.

   The typed text stays in the fields, so nothing is lost yet. But the requirement ("refused with an explanation, the grid picks up the new design, the value kept, flagged if it no longer fits") is only met in the grid.
7. **"Required from now on" isn't fully enforced when paste or "fill blanks" fills the last blank.** Filling the last blank by editing a grid cell, or by import, turns the constraint VALID. Filling it through two other paths doesn't:
   - a two-row paste (`2\r\n3`);
   - **Default… → Also fill the N blank rows** (on the 20k table too: 4,000 filled).

   Either way the column stays `requiredPending: true, stillNeeded: 0`, with the CHECK still `NOT VALID`. As a result, a later retype with "Clear them" is allowed on this required column: it cleared a value and left `stillNeeded: 1`. The same retype on a fully required column is refused. D73 says the column becomes "fully enforced" once filled. `settlePendingRequired` is called on record create, record update and import, but not in `setDefault`, and the paste path doesn't reach it.
8. **The table list stalls under concurrent requests once columns are "required from now on".** On a fresh server with 54 tables and 10 pending columns, 20 parallel `GET /api/tables` gave **2 × 200 and 18 hung for 40 s** (`000`). The same burst with the pending flags cleared gave 20 × 200, and 20 parallel `/api/todos` gave 20 × 200. `present()` runs a `count(*)` per pending column inside `Promise.all`, for every table at once. That is the connection-pool burst the 07 code's own comment in `meta.ts` warns about.
   - Knock-on effects: the log shows "Response broke the contract at /0/id". SIGTERM with requests in flight took **10.05 s** and dropped them (07: 0.13 s with 30 in flight). Once it stalled, the server stopped answering even `/api/health/ready` until it was restarted.
   - The grid page itself loads the sidebar list and the table together, so two people are enough to start it.
9. **A column whose database name is `t` breaks the whole table.** Record queries alias the table as `t` (`select to_jsonb(t) …`, `… t where id = …`). A column named `t` shadows the alias, and `to_jsonb(t)` returns the column instead of the row. Every list, read, add and update then answers **500** (`null is not an object (evaluating 'row.flagged_values')`). "Rename in database and API" to `t` is accepted (200) and breaks a working table. Renaming back fixes it. A column labelled "T" or "t" gets the same database name from 07 on.
10. **Module names starting "PG " give a 500.** "PG Hostels" (move) and "PG Admissions" (new table) give 500 "Something went wrong". Postgres refuses `pg_hostels_module`: any schema starting `pg_` is reserved, and the `_module` suffix doesn't avoid that. The move is new in 08; table creation had the same bug in 07.
11. **Line endings (D80): flagged Text keeps its CR, so an export can't be re-imported.** Coordinator's probe. Long text normalises CRLF and a bare CR to `\n` on every path (API, grid paste, form, CSV and .xlsx import; stored `a\nb`, `f1\nf2\nf3`), and exports and re-imports unchanged. But a Text value kept flagged stores the raw bytes:
    - by the API: `flagged: {short: "ok\r=1+1"}`, `"x\r\ny"`;
    - by grid paste: `"s1\r\ns2"`.

    CSV quotes those fields (no split rows), and the formula guard isn't bypassed: `ok\r=1+1` starts with "ok", and Long text `=1+1\nsecond` exports as `'=1+1…`. But re-importing the export (CSV and .xlsx) fails both rows: "has a line break (use Long text)". So the round trip isn't exact, and D80's "every write path stores \n" doesn't hold for flagged text.
12. **The options route answers 500 to a body with no change.** `POST …/options` with `{}` gives 500 (`undefined is not an object (evaluating 'change.remove.option')`). The body shape allows every field to be optional.
    - The same route skips the designer's option checks: `add` accepts a line break or a 500-character option. `rename` accepts `Bulk, loose; x` (checked by dry run).
    - Sending `add` and `rename` together applies only one of them, silently.
13. **Dark-mode destructive buttons fail contrast (axe, WCAG 2.2 AA).** 4.24:1 (#ff6467 on #4b2d2d, 14 px) for "Move to trash" (remove column and remove table) and "Delete N values" (delete permanently). The builder's own axe test scans the change dialogs and the trash, but not these three buttons in dark.

## What passed

### Scenarios in the browser (role and exact name), with the data checked by API

| Scenario | Result | Evidence |
|---|---|---|
| New column filled for existing rows | PASS | 120/120 "India"; the new-record form starts with India |
| New column left blank | PASS | 0 filled; the form starts with "South" |
| One value for every row | PASS | "What do the 120 rows get?"; 120 × "30 days"; a new supplier without terms is refused in the form ("Payment terms is required") and over the API (422) |
| Copy from another column (Created on) | PASS | 40 orders; Order date = the creation day in Asia/Kolkata for all 40 |
| Required from now on | PASS (grid) | "12 of 120 rows have no Phone" → "12 rows still need a Phone"; new, edited and cleared rows refused (422); Show them → 1 row; filling it in the grid removes the notice and makes the CHECK VALID. See FAIL 7 for paste and default |
| Fill blanks with the new default | PASS | "Also fill the 37 blank rows"; 37 → North, 0 others changed |
| Duplicates block uniqueness | PASS | one group (33AAAC00003Z, 2 rows); Make unique disabled; Show in grid → 2 rows; after the fix, unique, with the constraint in the DB |
| Rename a filtered column | PASS | a saved view "Rating is 5" becomes "Score is 5", 23 rows before and after; the API key stays `rating` |
| Rename in database and API | PASS | the warning names what breaks; 120 values identical; the API key and the DB column are `score`; the OpenAPI document has `score` and no `rating` |
| Widen without asking | PASS | "A safe change…"; every Quantity identical |
| Convert text to dates | PASS | "117 convert / 3 don't", with the 3 listed by title; afterwards 117 dates, and 3 flagged ("someday", "2019?", "ask Ravi") |
| Keep the original column | PASS | "Since (original)" hidden ("1 hidden"), all 120 old values kept; shown through Hide fields; removed to the trash |
| Remove and restore a column | PASS | "Used by: sam@example.com's view (sorts by Fax)"; hidden from the API and OpenAPI; restore gives back all 120 values |
| Delete permanently | PASS | "120 values will be deleted", button "Delete 120 values"; `_trash_c…` dropped |
| The title column | PASS | "Name names each record… Choose another title column first", Move to trash disabled, a title-column picker; API 422 |
| Merge two options | PASS | "Merged Madras into Chennai (30 rows)"; 60 Chennai; 3 options left |
| Move a table to another module | PASS | the sidebar shows Vendors › Suppliers; 120 rows identical; `vendors.suppliers` in information_schema; Orders' links still show supplier titles; the old path is 404 |
| Column retyped under me | PASS 6/6 at normal speed (two browsers; Sam used the dialog) | the notice shows; the cell shows "four", `aria-invalid`; the server has it flagged. See FAILs 4–6 for the races, paste and form |

Paste during a retype also works: two pasted rows, 7 saved as a number and "four" flagged. When Rating is removed under Ann, the grid picks up the new design ("Not saved: … design changed since you loaded it" plus the notice).

### Technical spec
- **Whole or nothing.** I added a trigger that raises an error on UPDATE, then ran five changes: add-with-default-fill, default + fill blanks, retype with keep-original, option rename, and required + copy. Each answered 500 "Something went wrong" (no internals). Afterwards, the row hash, information_schema columns, `data_columns` hash, schema version, constraints and history count were all identical.
- **Real refusals.** "Code must be unique" (required + unique with one value), duplicate groups on unique, "Zone copy has values that don't allow that" (copy from an all-blank column), and "keep the values… flagged, instead of clearing them" (clear on a required column). All 422, all unchanged.
- **The database follows every change.** Rename in database renames the real column (information_schema `score`). A move is `SET SCHEMA` (`vendors.suppliers`). A table rename in the database gives `mega_x.select`. The trash renames the real column or table (`_trash_c22`, `vendors._trash_t1`) and restore renames it back.
  - A retype adds a temporary column, drops the old one and renames, in one transaction. The column keeps its name, but the old column is replaced rather than altered.
  - An outside SQL view on the column blocks the retype with a bare 500, though nothing changes (UX 4).
- **OpenAPI.** After all the probes, the document was `openapi 3.1.2`. Hyperjump validated it against the 3.1 schema-base, and swagger-parser found it valid. It holds the per-table paths for the moved and renamed tables, and no removed column or table.

### Conversions: rehearsal compared with applying (same numbers in all 12)

| Change | Result |
|---|---|
| Number → Whole number, round | 2.5→3, −2.5→−3, 3.49→3 (half away from zero, only when asked) |
| Text → Yes/No with Yes `Y`, No `nah` | Y, nah, 1 converted; "maybe" flagged |
| Text → Single choice (options from values) | `north`/`North` → 422 '"Opts" has the option "North" twice' (UX 3) |
| Text → Link by title | **wrong for id-like text** (FAIL 1); "Dup" (two matches) and "nobody" flagged |
| Percent ↔ Number, Currency → Text, Date → Text, Yes/No → Text | values identical (`true`/`false` as text) |
| Text → Number | `1,234.50`→1234.5, ` 7 `→7, `12e3`→12000, `₹5` flagged |
| Multiple → Single | `[A]`→A; `[A, B]` flagged "A, B" |
| Date & time → Date | **all 3 flagged**, even an instant at UTC midnight (UX 5) |

### Odd names through every operation
A table named `Ünï "Quoted" 'tbl'; DROP TABLE x;--`, in module `"Order" select`, with these columns:
- `select`, `"quoted" col`, `Größe`, `名前`, `user`;
- a 100-character label;
- options `O'Brien`, `"Quoted", comma`, `Hyderabad, Telangana`, `ÄÖÜ ß` and `); DROP TABLE users;--`.

These operations all worked, and the values and the DB agreed:
- create with import;
- required copy;
- a default with quotes;
- label and database renames (to `order`, and `ALL CAPS "Weird" Name` → `all_caps_weird_name`);
- retype with keep-original, whose label was 100 chars + " (original)";
- option rename, merge and remove-flagged;
- unique; required from now on; title column;
- trash and restore, with a new `user` made meanwhile: the restored one became `user (2)` / `user_2`;
- table rename, rename in the database to `select`, move to `Ωmega "x"` (`mega_x`);
- table trash and restore.

`public` becomes `public_module`. Exceptions: FAIL 9 (`t`) and FAIL 10 (`pg…`). `名前` gets the database name `field` (no letters survive; readable enough).

### 07 follow-ups
1. **One date order per column (D79): PASS.** A day-first column (`03/04/2020…`) is inferred Day/Month/Year, and a month-first one (`12/25/2020`) Month/Day/Year, saved as `dateOrder: mdy`. A mixed column (`25/12/2020`, `12/25/2020`) is left as **Text**, "All 3 fit", so nothing is read two ways.
2. **CSV formula guard: PASS.** `=SUM(A1)`, `+91 …`, `@mention`, `-12` (text) and `'=already quoted` export with a leading `'`, and re-import unchanged. `'plain apostrophe` is untouched, and negative numbers in Number aren't guarded. Header names are not guarded (a column named `=x` would be; not reachable from the scenarios).
3. **.xlsx milliseconds: PARTLY.** Re-importing counts `…05.999` and `…05.500` as **2 to update** and stores `…05.000`. Only `.123` (which rounds down) counts as unchanged. The export writes whole seconds (truncates) while the comparison rounds to the nearest second. So half the rows whose milliseconds are ≥ 500 are rewritten, and each loses its milliseconds. It shows in the count, so I'm not calling it silent. Not a new FAIL; logged here for the builder.
4. **Long text keeps its spaces: PASS.** API (`"  two leading, two trailing  "`, tabs), grid (`"  grid lead and trail  "`), form (`"   form lead\nline two   "`), paste (`"  pasted lead"`, `"  plain paste  "`), and CSV and .xlsx round trips all kept exactly.
5. **No empty table unless confirmed: PASS.** The browser asks "None of the N rows can be imported"; the API gives 422 without `allowEmpty` (the builder's test, run 3 times).
6. **An option with a comma: PARTLY.** Single choice `Hyderabad, Telangana` and Multiple choice `[Bulk, loose]`-as-one-option round-trip. The ambiguous case is FAIL 2.

### Trash, linked tables and clearing
- Removing Suppliers, which Orders links to, lists "Orders (Supplier)" first. While it's in the trash:
  - Orders still lists (200) and shows the link titles;
  - a new order that links to a supplier, by id or by title, is refused (422 "Supplier links to a table that no longer exists");
  - "Delete permanently" is refused while the link exists (builder gap 5).
- **Clearing after 30 days** is testable without waiting: I set `removed_at` 31 days back and restarted (it clears at start-up and hourly through `@elysiajs/cron`). Two columns and "Old stuff" (a table, with its trashed column) were deleted permanently. A 29-day column stayed. Suppliers, linked from Orders, stayed in the trash past its clearing date, shown as "clears 2026-09-28" in the past (UX 6). After Suppliers was restored, its own 31-day columns were cleared on the next run.

### Scale (20,000 rows; API timings)
- Create + import: 0.60 s.
- Add with default fill: 0.20 s. Required copy: 0.21 s. Copy from Created on: 0.21 s.
- Required from now on: 0.02 s. Default + fill 4,000 blanks: 0.04 s.
- Unique rehearse and apply: 0.25 s each.
- Rename (label or database): 0.01 s.
- Widen: 0.10 s. Text → Date rehearse and apply with keep-original: 0.27 s / 0.61 s (19,980 convert, 20 flagged).
- Option rename and merge: 0.06 s. Single → Multiple: 0.10 s.
- Trash, restore and delete: 0.01 s. Move and rename table: 0.01 s.

The lock problems are FAILs 4 and 8. A retype holds an ACCESS EXCLUSIVE lock for about 0.4 s on 20–40k rows, and writes arriving meanwhile fail rather than wait and be refused.

### Bad input (checklist #7)
All sensible: malformed JSON 400; unknown column or table 404, including another table's column; ids `2.6` and `1e30` 422; a huge id 422 "Invalid request"; restoring or deleting a live column 404 "Not in the trash"; NUL 422; blank or 101-character label 422; database name `id` or `flagged_values` 422; a bad time zone 422. Exceptions: FAILs 9, 10 and 12. "Copy from itself" onto a column with no blanks is accepted as a no-op (fine).

## README, suites and hygiene (checklist 1–3, 8, 14, 15)

| Step | Exit | Time |
|---|---|---|
| `bun install --frozen-lockfile` / `bunx playwright install chromium` | 0 / 0 | 2 s / 0 s |
| `bun run db:migrate` / `build` / `check` | 0 / 0 / 0 | <1 s / 2 s / 3 s (openspec 10 passed) |
| `bun run test` ×3 | 0, 0, **1** | 140 s, 138 s, 144 s; API **128/0** each time; browser 146, 146, **145 + 1 failed** (*Column retyped under me*, FAIL 5) |

- Dev commands: sign-in, `/tables/1` and `/api/tables/trash` gave 200 through Vite. Both dev servers stopped with their ports freed.
- `bun run start`: idle SIGTERM → 0.05 s, port freed. With requests in flight → 10 s (FAIL 8).
- `git status --porcelain` stayed empty throughout, including after the sabotages were restored.
- Spec files (#14): `ENGINEERING.md` and every change's proposal, specs and prototype match the canonical spec. The only differences are prototypes absent on both sides.
- design.md has "Built beyond the spec" (#12). It names `table-ops.ts`, which doesn't exist (the code is in `trash.ts`). The README's 07 table still says column `DELETE` "needs `?confirm=<column name>`", which 08 removed.
- No test databases or processes were left (#15).

## Break-the-behaviour (scratch clone, restored each time)

| # | Sabotage | Caught by | Result |
|---|---|---|---|
| 1 | `settlePendingRequired` never validates (`columns.ts`) | API and browser *Scenario: Required from now on* | caught |
| 2 | `checkDesign` never refuses (`records.ts`) | API and browser *Scenario: Column retyped under me* | caught |
| 3 | Rehearsals no longer roll back (`runChange`) | 5 API and 6 browser scenarios | caught |
| 4 | The kept original isn't hidden (`hiddenByDefault: false`) | API and browser *Scenario: Keep the original column* | caught |

None of the tests covers the paths in FAILs 1–12, which is why they passed.

## axe (WCAG 2.2 AA tags, light and dark)

I scanned 18 states in each theme:
- add column (required, copy);
- rename with the database warning;
- change type with the rehearsal and keep-original;
- default; make required; make unique with duplicates; options with remove;
- remove with "Used by"; remove the title column;
- the Table menu's rename, move, title column and remove dialogs;
- the pending notice, the columns page, the trash, delete permanently, and the design-changed notice.

Light: 0 violations. Dark: 0, except the three destructive buttons in FAIL 13. A first pass showed dropdown-menu contrast failures that were only the closing menu's fade-out; they cleared on a rescan once the menu had closed.

## UX points (not blocking on their own)
1. Multiple choice and Link: typing in the cell opens a search picker with the typed text as its filter, and the match highlighted. Enter picks nothing, and leaving saves nothing (the cell stays blank with no message). Enter should take the highlighted option.
2. The remove dialog first shows "Checking what uses it…" before listing dependents. I didn't check whether Move to trash can be clicked during that moment.
3. Text → Single choice with values that differ only in case is refused with an error about options the user never typed. Offering to merge them would be clearer.
4. An outside SQL view (Metabase-style) on a column makes a retype answer "Something went wrong". Nothing changes, but "a view outside the app depends on Score" would tell the user why, as the technical scenario asks ("I'm told why").
5. Date & time → Date flags everything, including midnight values. The flagged text is in UTC (`01/03/2026 20:00 UTC`), not the viewer's day. Offering "keep the date part, in my time zone" would convert most real data.
6. A linked table stays in the trash past its "clears on" date with no explanation in the trash list.
7. The design-changed message can't say who changed what (builder gap 6). That's fine until change 09.
8. From reading the code (`changeType` sets `defaultKind: null`), not run: a type change silently drops the column's default. For example, Text → Long text (a widening) with default "India" loses the default. Values are kept, so only the design is affected, but neither the dialog nor the rehearsal says so.

## Builder's spec gaps 08 #1–7 (my view)
1. **Import mappings not saved, so not listed as dependents.** Agree for v1; the spec's "import mapping" dependent has nothing to point at. The owner should decide whether 09/10 stores mappings.
2. **Views are per person; listed by email.** Reasonable. Listing another person's email in a dialog is a small privacy question for the owner.
3. **"Chennai " can't be an option (trimmed, case-insensitive).** Agree. The merge scenario still holds (Madras → Chennai). The same case-insensitive rule causes UX 3 on conversion.
4. **"Created on" as a system field for copy.** Agree. Verified: the day is in the person's zone.
5. **A table others link to: trash yes, delete permanently no.** Sensible and safe. The 30-day clearing then silently never happens (UX 6). The owner should confirm and decide what the trash shows.
6. **The design-changed message without who/what.** Acceptable until 09.
7. **Multiple choice can't be unique.** Agree.

## Two-way traceability (checklist #11)
- **Scenarios → tests.**
  - All 18 user scenarios have API tests named after them, asserting exact values.
  - 17 of the 18 also have browser tests; *Copy from another column* is API-only.
  - Both technical scenarios have API tests. *A failed change leaves the table as it was* covers one failure (unique copy); I covered five more by trigger.
- **MUSTs with no test:**
  - the design-change requirement for the form and paste (FAIL 6);
  - "fully enforced when the last is filled" by paste, default fill or import;
  - link matching by title when the text is an id (FAIL 1);
  - option changes' validation (FAIL 12).
- **Tests → scenarios.** Every 08 test names a requirement or scenario. The extras (today/now/current user, conversion settings, option rename and remove, table rename and trash with links, the saved-view migration, and axe in both themes) trace to requirement text, ENGINEERING, or the "Built beyond the spec" list.
- **Built but unspecified:** "Allow repeats" and "Make optional", add an option, and copy from "Last changed on". All are listed under Built beyond the spec.

## Framework vs hand-rolled (checked against FRAMEWORK-USAGE.md)
- **Matches the code:**
  - Drizzle transactions with `tx.rollback()` as the rehearsal (`runChange`, 18 routes);
  - PostgreSQL DDL through `sql.identifier`;
  - `NOT VALID` / `VALIDATE`;
  - partial unique indexes (migration 0006);
  - `@elysiajs/cron` 1.4.2 for the trash;
  - shadcn/Radix dialogs;
  - a hand-rolled `schemaVersion` check.
- **Not mentioned:**
  - Conversions don't use `ALTER COLUMN … TYPE … USING`. They add `__retype_<id>`, write every value from JS in batches of 500, drop the old column and rename. That is why outside views block them (UX 4) and why the column's position in the database changes.
  - The advisory lock is taken by design changes only, not by record writes (FAIL 4).
- **Hand-rolled, and where this round's bugs sit:** the design-change handling in the grid and form (FAILs 4–6), and per-row value conversion (FAIL 1). Import and export, still the most hand-rolled path, account for FAILs 2 and 11 and follow-up 3.

## Real database (checklist #15)
`todo_elysia`, before and after, identical (`realdb-before.txt` / `realdb-after.txt`):
- 7 migrations (the builder applied 0006 at 23:30 on 2026-09-29, before this check; 07's record had 6);
- schemas `drizzle,public`;
- todos 5 (same row hash), projects 2, users 1, sessions 11, project_stars 0;
- engine tables empty.

## Timeline (commit times, +0530)

| Event | Time |
|---|---|
| Elysia 07 accepted; D79 (9d6b25d) | 2026-09-29, evening |
| cdb08de: 07 follow-ups (D79, Long text spaces, commas) | 23:22:04 |
| 8905e60: formula guard, .xlsx ms, empty table | 23:27:09 |
| 60b63b8: 08 design | 23:29:41 |
| 26f550d: server | 23:44:23 |
| 33003cf / 6c563cc: browser | 23:57:37 / 00:03:18 |
| 87b51ba / 435463d / 609da84: tests, screenshots, docs | 00:11:13 / 00:12:38 / 00:13:29 |
| **274c138**: ready | 00:17:27 (2026-09-30) |

That is 55 minutes from the first follow-up commit to ready (48 from the 08 design commit). I didn't have the builder transcript, so I couldn't record messages, tokens or setup time.

## Screenshots and files
`scratchpad/screens-elysia-08/` holds:
- `s1`–`s17` (every scenario), `s18-race-grid-shows-old`, `lockui-*` (FAIL 4), `r1`–`r4` (remove, paste, form), `typing-*` (FAIL 3, UX 1), `cr-after-paste`, and `axe-{light,dark}-*` for all 18 states;
- the exports and inputs (`followups-export.{csv,xlsx}`, `cr-*.csv/.xlsx`, `d79.csv`, `pending-import.csv`), OpenAPI `openapi-1.json`, the README and suite logs (`readme-*.log`), the sabotage logs (`sab-*.log`), and the real-DB snapshots.
