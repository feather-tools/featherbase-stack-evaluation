# Elysia v2 Import, final checkpoint (slices 1–7): independent verification

Commit **f525ed4** on `v2/elysia`, verified 2026-10-02 from a fresh clone in a scratch folder of my
own, against a throwaway database `fb2_elysia_t_v3chk` (dropped afterwards). The builder's checkout
and `fb2_elysia` were not touched. My files were written with openpyxl; my three people (Vera, an
admin; Ed, who can add and edit Products and create tables in Purchasing; Vi, a viewer of Products)
were signed up through the auth API with passwords I generated, never the seeded ones. Rights were
granted with SQL in my database, since there is no access screen yet. Automations (7.3) are not
built, as instructed, and were not tested.

## Verdict: NOT YET

Slices 5–7 do what the spec says, and the hard parts hold: the three modes, blank cells keeping
stored values, keys matched ignoring case and spaces, rows waiting with the right reasons, undo of a
new table into the trash and back, undo of added rows that keeps updates, undo refused when links
would break, every rights check I could think of (as a viewer, an editor and an admin, in the
browser and through the API), two people importing into one table at once (one Queued, both Done),
a 50,000-row import in 6 s with the count ticking, and a `kill -9` mid-import that shows Interrupted
**10 s** after the kill (62 s at checkpoint 2) with nothing half-done, then Run again to "50,000
added". 150 of 153 scenarios have tests that assert their THENs; the three without are Automations.
F1–F21 are fixed except the F8 polish, which is now fixed too.

Three things keep it from ACCEPT, all 500s on paths the spec names, none losing data:

- **F22:** importing into an existing table that has a **Link column** answers 500 on every plan,
  so the wizard dead-ends for such tables (decision 1l: "values go into an existing link column").
- **F23 (regression):** any **non-numeric id in a path** (`/api/imports/abc`, `/api/trash/1.5/restore`
  and ten more routes) answers 500 `Something went wrong!` from outside the app's error handler; at
  checkpoint 2 these were 422s.
- **F24:** undoing an import whose added rows are linked to by a table **in the trash** answers 500
  from the foreign key (the app-level check skips trashed tables); the warning says it can be undone.

Each is a small fix. The rest (F25–F31) are low: a key's spelling silently overwritten on update, a
line page that needs a reload before it offers Run again after a crash, "1 rows", a few test gaps
the sabotage found, and a flaky `drop database` in the test preload that explains the builder's
"trace exited 1 once".

## Findings

Severity: **high** loses or changes data; **medium** a dead end or a leak of internals; **low** a
rough edge or wording; **info** worth knowing.

### F22 (medium) Planning an import into a table with a Link column is a 500
- Steps: as Vera, create "Orders V3" from `v3-orders.xlsx` with Supplier set to "Link to Suppliers
  V3" (works: the rows show "Supplier 2", matched on the key). Then upload `v3-orders-more.xlsx`
  (`Order, Supplier, Qty`) and plan it into Orders V3 (`destination: {kind: 'existing', tableId}`),
  which the wizard does the moment the file is chosen, since Orders V3 has 3 of 3 columns in common.
- Expected: Supplier mapped by name into the link column, its values matched as `reading-cell-values`
  › Links describes.
- Actual: `500 Something went wrong on our side. Nothing was changed; try again.` Server log:
  `error: A link column needs its linked table` at `src/server/cells/readers.ts:179`, from
  `readColumn` in `pipeline.ts:153`.
- Cause: `linkIndexes` (pipeline.ts:266) builds a `LinkIndex` only for file columns whose *choice*
  says `type: 'link'`. A column mapped onto an existing link column takes its type from the table
  (`choice.type = col.type`), so no index exists and the reader throws. Every plan into such a table
  fails, whatever the person chooses, so the table can't be imported into at all. No test imports
  into an existing table with a link column (`links.test.ts` covers "Link to…" on new tables only).

### F23 (medium, regression) A non-numeric path id answers 500 from outside `onError`
- Steps: `GET /api/imports/abc`, `GET /api/imports/1.5`, `GET /api/tables/1/imports/abc/undo`,
  `GET /api/tables/1/imports/1.5/file`, `PATCH /api/tables/1/rows-to-fix/abc`,
  `POST /api/tables/1/rows-to-fix/abc/comments`, `POST /api/imports/abc/run-again`,
  `POST /api/trash/abc/restore`, `POST /api/trash/1.5/restore`, `GET /api/admin/imports/abc/file`,
  `DELETE /api/imports/files/abc` (12 routes probed; every route with an `Id` in its path).
- Expected: 422 "Check the request: importId must be a whole number." (what checkpoint 2 saw for
  `/api/imports/abc`).
- Actual: `500` `text/plain` `Something went wrong!`, Elysia's own fallback, not the app's `INTERNAL`
  sentence. Server log: `TypeError: No default value` at `src/server/http/errors.ts:41`
  (`String(error.value)` inside `validationMessage`, the F19 fix), thrown from inside `.onError`, so
  nothing maps it. Nothing leaks, but 500s on bad input were the brief's rule, and this is a
  regression. Out-of-range numbers (`99999999999`, `0`) and bad query values (`?limit=abc`) still
  give 422, and `/api/tables/abc/...` gives 404 (the macro checks `tableId` itself).
  `bad-input.test.ts` sends `fileId: 'abc'` in a body, never a non-numeric path id.

### F24 (medium) Undo answers 500 when a trashed table links to the added rows
- Steps: import `v3-suppliers-more.xlsx` (5 rows) into Suppliers V3 as "Add every row" (import X);
  create "Orders More V3" with Supplier → Link to Suppliers V3 and 3 rows naming S-021…S-023.
  Undo X: refused as designed, "3 rows of Orders More V3 link to rows this import added." (422, and
  the dialog's "Undo the import" is disabled). Now "Remove table" on Orders More V3 (to the trash),
  and undo X again.
- Expected: either refused with the same sentence (the linking rows still exist and the foreign key
  is `ON DELETE RESTRICT`), or allowed with the links dealt with.
- Actual: the warning says `canUndo: true` with only "This removes the 5 rows this import added.",
  and the POST answers `500 Something went wrong on our side…`; server log `update or delete on
  table "t_3" violates foreign key constraint "t_5_c_16_fkey"`. The transaction rolled back (X still
  Done, 25 rows). Cause: `linksTo` (history.ts) joins `tables` with `isNull(tables.trashedAt)`, so
  a trashed linking table is skipped by the app check and caught only by the database.

### F25 (low) An update rewrites the match column with the file's spelling
- Steps: `v3-price-mixed.xlsx` with `code` = `p-101`, `P-102 ` (trailing space), `P-900`, blank,
  `P-103`, `P-103`; "Update matching rows" into Products.
- Result: matching ignores case and spaces as the spec says (3 updated; P-900 "matches no row in
  Products", the blank "is blank", row 7 "is also in row 6"). But P-101's Code is now stored as
  `p-101`: `record_history` shows `"1": {"from": "P-101", "to": "p-101"}`. The preview said nothing,
  and a file whose only difference is the key's letter case counts as "will be updated", not
  "unchanged". The spec says matching rows "get the file's prices and keep their other values"; the
  key is arguably one of those values. Decide, and either keep the stored key or say so. No test
  uses a key in another case (sabotage S2 below).
- Also: the waiting row for `P-900` reads "to be added" in Rows to fix, though an update-mode row
  can only ever update (its `resolvedAction` falls back to `add` when nothing matched).

### F26 (low) After a crash the open line page shows Interrupted without Run again
- Steps: watch `/imports/12` in a browser while a 50,000-row import runs; `kill -9` the server at
  "10,000 of 50,000 imported"; restart it 1.5 s later.
- Actual: the page showed "Failed to fetch" briefly, then "Importing · 11,000 of 50,000 imported",
  then **Interrupted** with "The server stopped during the import. Nothing was saved." 11 s after
  the kill (API: 10.05 s). But no "Run again" button: `canRunAgain` reads the stored status, which
  the sweep had not yet written (`imports.status` was still `importing`, `attempt 1` when I queried),
  and the page stops polling once the line reports `interrupted`, so it never learns. A reload showed
  "Run again" at once; pressing it gave Queued → "50,000 added" in 5.3 s, and the button was gone
  afterwards. Either compute `canRunAgain` from the same `dead` flag or keep polling until the
  stored status settles.

### F27 (low) "1 rows will be updated"
- The preview warning and `UNDO.updated` pluralise blindly: "1 rows will be updated. Undo can't
  restore their old values." (seen with `v3-new-products.xlsx`, 2 added · 1 updated).

### F28 (low) A nonsense fix code is accepted
- `POST …/rows-to-fix/fixes {fix: {kind: 'fill', columnId: 5, code: 'nonsense', value: 'x'}}` →
  `200 {saved: 0, stillOpen: 0}`. `code` is `t.String()`, not the `ReasonCode` set. Harmless, but a
  422 would match the rest of the API.

### F29 (low, test gaps) Four behaviours survive sabotage
- S2: key matching made case-sensitive on both sides → all 267 tests pass. No update test uses a
  key written in another case or with spaces.
- S5: the links check removed from `undo` → all pass. The Q27 refusal (decisions V2/V4) has no test;
  it works (see F24's first half), but nothing guards it.
- S9: the attempt condition dropped from the final Done update → all pass. The "woke up" test sets
  the status to `interrupted`, so the status half of the guard is tested, the attempt half is not.
- S14: the owner removed from `undoContext`'s rule → all pass. "The table's owner undoes it" asserts
  only the `canUndo` flag, which `lineView` computes with its own copy of the rule (F31).

### F30 (low) The test preload's `drop database … with (force)` is refused now and then
- In 2 of 14 full-suite runs (sabotage S8 and S14) every test passed but the run exited 1 with one
  "(unnamed)" failure: `error: permission denied to terminate process … Only roles with privileges
  of the role whose process is being terminated or with privileges of the "pg_signal_backend" role
  may terminate this process.` from `afterAll` in `test/preload.ts`. The login isn't a superuser, so
  `WITH (FORCE)` fails whenever a backend of another role (an autovacuum worker after the 50,000-row
  inserts is the likely one) is in the database. The database is then left behind for the next
  run's clean-up. This is the "one earlier trace run exited 1 once" in progress.md: `trace` reports
  the suite's exit code. Granting `pg_signal_backend`, retrying the drop, or dropping without force
  after closing the pool would make the exit code trustworthy.

### F31 (info) Rules written twice
- Who may undo: `lineView.canUndo` and `undoContext` each spell out "admin, importer or owner"
  (history.ts:64 and :116); S14 shows they can drift unnoticed.
- Who may download: `lineView.canDownload` and `originalFile` (history.ts:63 and :104).
- `RULE_CODES` is defined in both `pipeline.ts:471` and `rows-to-fix/index.ts:37`.
- `saveRows` has two callers (`saveIntoTable` and `saveWaiting`) rather than the one design.md §2.7
  names; the duplication is small (the `added_records` insert and the `recheckAffected` call) and
  F18 is fixed, so this is tidiness only.

### Also noted, not findings
- After undoing a new table, an admin is left on the trashed table's page ("Rows (20)", status
  Undone); a non-admin owner would get "Not found." there, since trashed tables have no rights.
- `assign` with a row id that doesn't exist answers `200 {assigned: 0}`; fine, but silent.
- The same-name race (F11) gave Ed "Purchasing already has a table called Race v3." with **no**
  "Import into Race v3" offer, because Ed has no rights on Vera's new table. That is correct by
  rights, so the offer only appears when the loser could import into the winner's table.
- A plan with `columns: {'2': {action: 'map', columnId: 999999}}` says "That column isn't in Products
  any more.", which reads as if it once was.

## Status of F1–F21

| # | Checkpoint 2 | Now, at f525ed4 |
|---|---|---|
| F1 | fixed | **holds**: plan and start with 999999 → 404; Vi planning Vera's file → 404 |
| F2 | fixed | **holds** for out-of-range (`99999999999` → 422 "must be at most 2147483647"); **regressed for non-numeric** (F23) |
| F3 | fixed | **holds**: 0-byte upload → 422 "This file is empty." |
| F4 | fixed | **holds**: percent read; `banana` → 422; `link` without a table → 422 "Choose the table Rating links to."; link to 999999 → 422 |
| F5 | fixed | **holds**: `Mars/Olympus` per column → 422 |
| F6 | fixed | **holds**: `Name, (blank), Name` → "Name", "Column 2", "Name (2)" |
| F7 | fixed | **holds**: name `"   "` → "Give the table a name.", `canImport false`, start 422 |
| F8 | half (reason yes, 62 s) | **fixed**: Interrupted 10 s after `kill -9`, with the reason; see F26 for the Run again button |
| F9 | fixed | **holds**: `XYZ` → 422; `ZZ` country → 422 |
| F10 | fixed | **holds**: "Check the request: fileId must be a whole number." |
| F11 | fixed | **holds**: loser Interrupted with the Q14 sentence (offer only when the loser has rights on the winner's table) |
| F12 | fixed | **holds**: id sequence, `tables`, `imports`, `rows_to_fix`, `record_history` unchanged by two plans |
| F13 | fixed | **holds**: 0.125 @ `0.0%` → Percent, sample `12.5%` |
| F14 | fixed | **holds**: FRAMEWORK-USAGE's hand-rolled list (tick, attempts, caches) matches the code; design.md §17 covers slices 5–7 |
| F15 | new | **fixed**: profile `Mars/Olympus` and `ZZ` → 422 |
| F16 | new | **fixed**: openpyxl `=A2*2` with no cached value → "2 of 2 don't fit", "has no saved value" (my own openpyxl file) |
| F17 | new | **fixed**: a stale version → 409 with the Q13 sentence (seen through the API as Vi and Vera) |
| F18 | new | **fixed** by its test (history row carries the import); not re-run by hand |
| F19 | new | **fixed** for numbers (`/api/imports/0` → "importId must be at least 1", `limit=0`, `q` too long); the same helper is what throws in F23 |
| F20 | new | **fixed**: "Fill all with the default (…)" appears only when a column has a default; `useDefault` on a column without one → 422 "Name has no default." |
| F21 | new | **fixed**: `ignored: ["Price keeps the name and type it has in Products."]` |

## Traceability (slices 5–7)

- `bun run trace --verbose`: 153 scenarios, 150 with a test, 3 without (the three Automations
  scenarios); 268 tests, 27 technical, 0 naming no scenario; exit 0 (three runs, see F30 for when it
  isn't).
- Spot-check of 20 tests, each read in full; every one asserts its THEN, not just that it ran:
  1. Columns map by name: `action: 'map'`, the column's id, `name 'Supplier Name'`, three samples, `'all 4 fit'`.
  2. I change a mapping: the stored `Supplier Name` of S-2 is `'Bharat Metals'`.
  3. A table column missing from the file: S-9's City `null`; S-1 keeps `City: 'Chennai'` with the new name.
  4. Update matching rows: `'10 updated'`; P-104 has `Price '1104'` and keeps Name, Discount, City.
  5. Update matching rows and add the rest: `'2 added · 8 updated'`.
  6. I choose a unique column to match on: `needsMatchColumn: true`, `canImport: false`, then `'1 updated'` with the column chosen.
  7. A blank cell keeps the value: P-104 `Price '777', Discount '4'`.
  8. Unchanged rows: `'7 will be updated · 3 unchanged'`.
  9. A key that matches nothing: `['Code: “P-900” matches no row in Products']` on row 3.
  10. The same key twice in the file: `['Code: “P-101” is also in row 3']` on row 10 (ten rows, repeats across the set).
  11. A large update needs typing: `needsTyping 1200`, `'Type 1200 to update 1,200 rows.'`, 1000 refused, 1200 → `'1,200 updated'`.
  12. A fixed row updates its record: status `'updated'`, P-104 `Price '120'`, Name kept.
  13. A corrected key is matched again: status `'updated'`, P-104 `Price '55'`.
  14. Download the original file: 200, `content-disposition` names the file, bytes equal to the upload.
  15. A viewer can't download the file: one line seen, `canDownload false`, the download 403.
  16. Undo a new table: `['This removes Suppliers and its 40 rows.']`, the table in the trash, `GET` 404.
  17. Rows from Rows to fix: 12 rows, then 10 after undo; discarded rows 3 and 4 with `'import undone'`.
  18. Rows left from one import: `'4 of 18 left to fix'` after 10 fixes and 4 discards.
  19. Only people who can fix: assignees contain Asha, not Sam; assigning Sam → `"Sam can't fix rows in Suppliers."`.
  20. An interrupted import: `['Interrupted', true]`, no table named "Interrupted one", `0` rows to fix; and Run again: `'Importing'` seen first, then `['Done', '10,000 added', false]`, a second Run again 422.
- Honest limits: "Others have edited the new table" uses an import by Sam as the "edit" (no grid
  editing exists); "The table's owner undoes it" asserts only the flag (F29/S14); "View only"
  asserts the destination list only if the plan succeeded, but the direct plan is asserted as "You
  can't import into this table."; "The table changed after the preview" bumps the design with SQL.

## Sabotage (in a separate copy of the clone, one at a time, full `bun test` after each, restored with git; `git status` clean after)

| # | One-line break | Caught? | Tests that failed |
|---|---|---|---|
| S1 | A blank cell in an update writes null | yes | 19, incl. "A blank cell keeps the value", "Update matching rows" |
| S2 | Key matching made case-sensitive (raw text on both sides) | **no** (267 pass) | none: F29 |
| S3 | An update row whose key matches nothing is added instead | yes | "A key that matches nothing", "A corrected key is matched again", the key reason case |
| S4 | Undo no longer deletes the added rows | yes | "Undo added rows", "Rows from Rows to fix" |
| S5 | Undo goes ahead although rows link to the added rows | **no** (267 pass) | none: F29 |
| S6 | The app's Imports page drops trashed tables' imports | yes | "A removed table's imports" |
| S7a | View-only tables offered as destinations | yes | "View only", "I search for a table" |
| S7b | Viewers listed as assignees | yes | "Only people who can fix" |
| S8 | The new table created outside the import transaction | yes | "An interrupted import", "Run again", "Closing the browser", "[technical] a worker shown as stopped saves nothing" (+ the F30 flake) |
| S9 | The final Done update no longer checks the attempt | **no** (267 pass) | none: F29 |
| S10 | "Update matching rows" no longer chosen for a keyed table | yes | 8, incl. "Update matching rows is chosen for me", "A large update needs typing" |
| S11 | A large update starts without the typed count | yes | "A large update needs typing" |
| S12 | A viewer can download the original file | yes | "A viewer can't download the file" |
| S13 | "left to fix" counts discarded rows as open | yes | "Rows left from one import" |
| S14 | The owner can no longer undo (POST path; the flag untouched) | **no** (267 pass; exit 1 only from the F30 flake) | none: F29, F31 |

## Real use (production build on port 50737, my own Chromium through Playwright, my own files)

- **Price list into Products, each mode (Vera).** `v3-price-list.xlsx` (Code, Price, Discount; P-104's
  Discount blank): Products chosen ("Products has the most columns in common with v3-price-list.xlsx",
  "3 of 3 columns match"); Map and mode: Code "Goes into Code", "Update matching rows · on Code"
  checked with "Chosen because Code is the key column."; preview "10 will be updated" and "10 rows
  will be updated. Undo can't restore their old values."; Import 10 rows → Queued → "10 updated" in
  569 ms; the table shows P-104 `Hinge 321.00 15 Mumbai` (new price, Discount kept). Then
  `v3-new-products.xlsx` with "Update matching rows and add the rest": preview "2 will be added · 1
  will be updated · 1 will go to Rows to fix", "City: isn't one of the options (1)"; summary "2 added
  · 1 updated · 1 sent to Rows to fix" with its link; Rows to fix (4) showed row 3 `City: “Pune”
  isn't one of the options`; "Add Pune as an option" → "1 saved.", Rows (13), Rows to fix (3). Then
  the same price list with "Add every row": "No rows would be added or updated; all 10 would go to
  Rows to fix.", "Code: already exists (10)", button "Send 10 rows to Rows to fix"; Cancel returned
  to Modules with the staged file gone. The re-import of an unchanged list previews "1 will be
  updated · 9 unchanged" (one row had been changed by the mixed-case import).
- **Undo a new table and restore it (Vera).** `v3-suppliers.xlsx` → "Suppliers V3" with Code as key:
  "20 added"; Imports tab: `v3-suppliers.xlsx · Vera · 2 Oct 15:22 · 20 added · Done · Download
  file · Undo`; Download file gave a file byte-identical to my upload; Undo: "This removes Suppliers
  V3 and its 20 rows."; "Undo the import" → "Import undone.", the line "Undone by Vera, 2 Oct 15:22"
  with no Undo; Trash listed it; Restore → "Table restored."; the table is back with Rows (20) and
  its history line still Undone.
- **Undo added rows when links exist (Vera).** Described under F24: refused with "3 rows of Orders
  More V3 link to rows this import added." and the dialog's confirm button disabled; the trashed
  variant is a 500.
- **History and downloads as three people.** Vi (viewer): the Imports tab lists the three lines with
  counts, "0 of 1 left to fix" and "3 of 3 left to fix", but no Download file, Undo or Remove table;
  the nav has no "Imports" and `/imports` says "Only admins can do this."; in Rows to fix all 15
  inputs are disabled, no group fixes, no Discard, and Vi commented "vi was here" (shown with name
  and time). Ed (editor): Download file on every line, no Undo on Vera's lines (he isn't the owner),
  inputs enabled, "Add Pune as an option" offered, Discard offered, his comment shown; after Vera
  assigned two rows to him ("2 assigned.", the person filter lists "Assigned to Ed"), his "Assigned
  to me" page shows "Products · 2 rows: Row 4: Code: “P-900” matches no row in Products; Row 5:
  Code: is blank". Vera (admin): the app's Imports page lists every import across tables, including
  Ed's Interrupted race line with "Run again", the Undone line, and after a "Remove table" the API
  shows `Race v3 (table removed)`; an admin can still open a trashed table, Ed gets 404.
- **Two people at once.** Vera and Ed each started a 4,000-row "Add every row" import into Products
  31 ms apart through the API: both lines showed Queued; Vera's ran at once (Importing 0.18 s → Done
  0.59 s); Ed's stayed Queued until 0.64 s, then Importing → Done at 1.02 s; both "4,000 added";
  Products went from 13 to 8,013 rows.
- **kill -9 mid-import.** 50,000 rows started through the API, the line page open in my browser;
  `kill -9` at "10,000 of 50,000 imported"; restarted on the same port, answering after 1.52 s; the
  API line read "Importing · 11,000 of 50,000" until **+10.05 s**, then Interrupted with "The server
  stopped during the import. Nothing was saved."; the page said the same at ~11 s. Database: no
  table "Killed V3", no `rows_to_fix`, no runtime table; the stored status caught up with the sweep.
  Run again from the page (after a reload, F26): Queued → 1,000 … 50,000 of 50,000 → "50,000 added"
  in 5.3 s; `attempt 2`, 50,000 records, 50,000 history rows, 50,000 `added_records`; row 50,000 is
  `V-50000 · Item 50000 · 67.5 · 2020-01-01` and row 1 `V-1 · 1.5 · 2020-01-02`, as written.
- **50,000 rows in the browser (clean, quiet machine).** File chosen → header step in 1.29 s (upload
  and first parse); preview in 34 ms; Import → Queued → "0 of 50,000" → 4,000 … 50,000 → "50,000
  added" **6.0 s** after the click, 11 distinct status texts; Open table: "Rows (50,000)", row 100
  `V-100 · Item 100 · 4.5 · 10/04/2020`.
- **Mixed-case keys (API).** See F25: 3 updated, 3 waiting with the right reasons.
- **Formula with no cached value, openpyxl (API).** "2 of 2 don't fit", "has no saved value".

## Bad input (slices 5–7 routes; signed in as the person named; every answer a 4xx with a plain sentence unless marked)

| Request | Result |
|---|---|
| undo warning / undo POST for import 999999; undo on table 999999; undo with a table id that doesn't own the import | 404 ×4 |
| undo warning for import `abc` | **500 `Something went wrong!`** (F23) |
| file of import 999999; file as Vi; file as Ed | 404; 403 "Only people who can edit this table can download its files."; 200 with the file name |
| `/api/admin/imports` as Vi, as Ed; admin file 999999; admin file as Vi | 403 ×2 "Only admins can do this."; 404; 403 |
| run-again 999999; on a Done import; by Vi and by Ed on Vera's | 404; 422 "Only an interrupted import can be run again."; 403 ×2 |
| remove table as Vi, as Ed; remove 999999 | 403 ×2 "You don't have the right to do this."; 404 |
| restore 999999; restore a live table; restore `abc` | 404; 404; **500** (F23) |
| assign `rowIds: []`; to an unknown user; to Vi; row 999999; as Vi; assignees as Vi | 422; 404; 422 "Vi can't fix rows in Products."; 200 `assigned 0`; 403; 403 |
| comment blank; 5,001 chars; row 999999; no body | 422 "Write a comment first."; 422 "body is too long"; 404; 422 |
| edit as Vi; `version: "abc"`; fixes kind `explode`; column 999999; add-option as Ed; fill with a missing default; nonsense code | 409 (stale, see F17); 422; 422; 404; 403; 422 "Name has no default."; **200 saved 0** (F28) |
| rows-to-fix `status=bogus`; export `importId=abc`; export as Vi | 422; 422; 200 (.xlsx) |
| start: mode `banana`; matchColumnId 2 (not unique) and 999999; confirmedCount -1 and `"abc"`; stamp missing; `toFix: -1` | 422 ×7, each with a sentence ("Rows can match only on the key column or a unique column.") |
| plan: Vi into Products; Ed adds a column; Ed new table in Sales; map onto column 999999; two file columns into one; Vi with no destination | 422 "You can't import into this table."; 422 "You can't change the columns of Products."; 422 "You can't create tables in Sales."; 422; problem "Two file columns go into Discount. Skip one of them."; 422 "You can't create tables in any module, and no table you can import into matches this file." |
| non-numeric ids on 12 routes | **500** (F23); out-of-range ids 422; `/api/tables/abc/...` 404 |
| unauthenticated: `/api/assigned-to-me`, `/api/trash`, `/api/admin/imports`, `/api/tables/1/imports`, `/api/imports/1` | 401 ×5 |
| the F1–F10 probes from checkpoint 1 | as before (table above) |

## Code quality

**Score: 7 / 10.**

- **Deep modules, mostly.** `records` (295 lines: `checkRows`/`saveRows`, one seen-keys map, keys
  loaded with `= any($1)` on `fb_norm`, update/unchanged/blank-keeps-stored resolved in one `check`),
  `designs` (221: all DDL, locks, trash), `cells` (556), `spreadsheet` (310) and `access` (163) hide
  what they should. `imports` is 1,249 lines across `pipeline.ts` (516), `job.ts` (226),
  `history.ts` (187), `index.ts` (141), `destinations.ts`, `choices.ts`, `files.ts`; `rows-to-fix`
  is one 441-line file. The biggest function, `prepare` in `pipeline.ts` (about 120 lines), parses,
  detects the header, names columns, resolves the destination, validates choices, builds link
  indexes, resolves every column, builds intents and the resolved choices. It is where F22 lives:
  the link index is built from the *choices* in one helper while the column's type is resolved from
  the *table* in another, and the two don't meet. No file is a god file, but `pipeline.ts` and
  `rows-to-fix/index.ts` are the ones to watch; both would split cleanly (prepare / views; the save
  path / the list and fixes / people).
- **One save path.** In `src/`, `records.saveRows` has two callers, both in `rows-to-fix`
  (`saveIntoTable` for imports, `saveWaiting` for fixes), and `saveIntoTable` has one caller
  (`job.ts`). Both re-read with `readColumn` under the import's stored settings, both record
  `added_records`, both re-check affected rows. Good enough; design.md says one.
- **Rules written once, mostly.** Every sentence is in `shared/wording.ts` and the tests assert on
  it; problems are stored structured; the browser renders the plan and re-implements nothing (the
  wizard's state is the `ImportChoices` in the URL, which is how I could drive it). Exceptions:
  F31's three duplicated rules.
- **Framework-native.** Macros for `signedIn`/`admin`/`table`, `t` schemas on every body, params
  and query with named models, one `.onError` (F23 is a bug inside it, not a departure), Eden with
  `parseDate: false`, Drizzle with `sql.identifier`, pg-boss with `fromDrizzle(tx, sql)`,
  LISTEN/NOTIFY, group concurrency and a dead-letter queue; the hand-rolled tick, sweep, attempt
  counter and caches are listed with reasons and match the code. Only 2 `as never`/`as any` in the
  server.
- **Correctness under concurrency** is where the build is strongest: advisory locks, `groupConcurrency
  1` per table, versions on waiting rows, the attempt guard on the final update, the re-plan under
  the lock when the design changed, and a crash that is noticed in 10 s. Sabotage S8 and the kill
  test confirm the transaction boundary.
- **Worth tightening** (beyond the findings): `validationMessage` (F23) is fragile string-matching
  on Elysia's messages; `applyFix`, `listRows` and `recheckAffected` load every open row of the table
  and filter in memory; `lineView` runs a `rightsOn` query per line and `offerFor` another for each
  interrupted new-table line; `resolvedAction` falling back to `add` for an update-mode row leaks
  into the UI ("to be added").

## Overall judgement for the stack comparison

- **Code quality: 7 / 10.** Clear module map, thin controllers, the spec's sentences in one place,
  tests that assert outcomes (11 of 14 sabotages caught), honest docs. Taken off: a 516-line pipeline
  whose two halves disagree about link columns (F22), rules spelled twice (F31), a 500 inside the
  error handler (F23), and the test harness's flaky exit (F30).
- **Remaining risk areas.** (1) Link columns on existing tables: untested and broken (F22), and the
  only place the trash and foreign keys meet (F24). (2) Error mapping: the one `onError` is the whole
  defence against 500s, and it can throw. (3) The known-dead path is three mechanisms (tick + sweep,
  heartbeat + dead letter, attempt guard) that must agree; they did in my kill test, and the UI
  reads the stored status in one place and the computed one in another (F26). (4) In-memory
  filtering of waiting rows will slow down on tables with thousands of open rows. (5) Everything is
  one Bun process: a cold 50,000-row parse (1.3 s here) blocks the event loop, and a second machine
  would need the sweep and the queue to be reconsidered.
- **Would I build on it?** Yes, after F22–F24. The shape is right: one plan endpoint, one save path,
  one wording module, real Postgres tables with transactional DDL, and a job queue that behaves under
  `kill -9`. The three blocking findings are a dozen lines between them, and the test suite is the
  kind that catches regressions (it caught 11 of my 14 breaks in 82 s each). What I would ask for
  before the next change: a test that imports into a table with a link column, non-numeric path
  ids in `bad-input.test.ts`, the links-undo refusal under test, and the drop-database flake fixed so
  that a red `trace` means something.

## Commands and timings (fresh clone, README order)

| Step | Result | Time |
|---|---|---|
| `git clone` + `git checkout f525ed4` | ok, `git status` clean | — |
| `bun install` | exit 0, 309 packages | 0.97 s |
| `.env` from the secrets file, database name rewritten to `fb2_elysia_t_v3chk`; `BETTER_AUTH_SECRET` appended; database created | ok | — |
| `bun run db:migrate` | exit 0, "Migrations applied." | 0.14 s |
| `bun run seed` | exit 0; `SEED_PASSWORD` generated into `.env`; Siraj, Asha, Sam; Purchasing (with Products), Sales | 0.39 s |
| `bun test` | exit 0; **267 pass, 1 skip (the opt-in speed test), 0 fail**, 508 expect() calls, 36 files | 81.7 s (with the other checks running); **81.6 s alone** |
| `bun run typecheck` | exit 0 | 1.19 s |
| `bun run test:e2e` | exit 0; **11 passed** (sign-in ×3, slices 1–7) on a free port with its own database; the log shows the forced failure's stack from the once-only fault, which is expected | 32.0 s (Playwright 28.7 s) |
| `bun run trace --verbose` | exit 0; 153 / 150 / 3; 268 tests, 27 technical, 0 orphans | 82.5 s; two more runs 82.2 s and 82.8 s, both exit 0 (the flake is F30) |
| `bun run build` | exit 0 ("built in 232 ms") | 0.43 s |
| `git status --porcelain` after all of the above | empty (`e2e/.auth`, `test-results`, `dist` are ignored) | — |
| `NODE_ENV=production PORT=50737 bun src/server/index.ts` | answering in under 2 s; restart after `kill -9` answering in 1.52 s | — |
| 50,000-row plan (API, cold) | "50,000 will be added" | 0.34 s |
| 50,000-row import (browser, quiet machine) | Import click → "50,000 added" | 6.0 s |
| 50,000-row Run again (browser) | → "50,000 added" | 5.3 s |
| `kill -9` → line says Interrupted | API / page | 10.05 s / ~11 s |
| 4,000-row import into Products | Queued → Done | 0.5 s each, serialised |
| 10–20-row imports (browser) | Import click → summary | 0.56–0.59 s |
| sabotage runs (14 × full `bun test`) | each | 80.5–82.9 s |

(The five README checks ran concurrently the first time; `bun test` and `trace` were re-run alone.)

## Cleanup

Database `fb2_elysia_t_v3chk` dropped; my production server (pid 70763, then its restart) stopped;
my Chromium instances closed by their scripts; the scratch folder `scratchpad/v3verify` (the clone,
the sabotage copy, my files, logs, screenshots, cookie jars and generated passwords) deleted. The
only test database seen with my prefix during the run belonged to my own in-progress `bun test`.
The shared Playwright MCP browser tab (another session's, on port 8147) was not used or touched
after I noticed it. Only this file is committed.
