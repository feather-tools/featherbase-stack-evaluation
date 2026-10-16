# Verification 3: v2-loco, final checkpoint (slices 5–7, and the K9, K12–K18 fixes)

Checked: `featherbase-stack-implementations/v2-loco`, commit **83e7336**, cloned
fresh into a scratch folder.
- I never wrote to the builder's checkout and never connected to `fb2_loco`.
- My database was `fb2_loco_t_v3chk`, made with the fb2_loco login. In the env
  copy only the database name was changed (in the URL and in `DB_DATABASE`), and
  I checked that by grep without printing the line. The URL and password were
  read from the file without sourcing it, and every command ran through a
  wrapper that masks both.

Spec: the clone's `openspec/changes/import-excel-or-csv/specs/`, which I compared
read-only against 2c1d679 of the main repo: all three files are byte-identical.
That is 195 scenarios (128 + 36 + 31).

Context I read:
- VERIFY-1, VERIFY-2 (K1–K18) and the Loco design review (items 14, 18, 22, 23);
- decisions V1–V14;
- design.md, FRAMEWORK-USAGE.md, README, docs/progress.md and
  docs/spec-questions.md (L1–L23);
- Elysia VERIFY-3/4/5 and Adonis VERIFY-3/4, for the same bar.

Stack: Loco 1.2.0, rustc 1.99.0, Postgres 17, Node 24.12 / pnpm, Playwright
1.63 (the clone's own install). Date: 2026-10-03, 14:10–16:10 IST.

Method:
- **Setup.** I followed the README from scratch, then created five users of my
  own with one generated password, through `task user:create`:
  - Vera (admin);
  - Asha V (creates tables in Purchasing);
  - Sam V, Ed V and Ad V (no rights).

  Rights were granted per table with SQL, since there is no rights screen, as
  each check needed:
  - view only;
  - edit only;
  - add only;
  - change columns.
- **Server.** I ran a copy of the built binary from the clone directory, on port
  5397:
  - first `start --all`;
  - then, for the frozen-worker test, a plain `start` (HTTP only) plus separate
    `start --worker` processes.
- **Browser.** Headless Chromium driven by my own Playwright scripts:
  - real `click()`, `fill()`, `selectOption()` and `setInputFiles()`;
  - two people in two contexts;
  - a captured download, compared byte for byte.
- **Files.** All built with openpyxl:
  - formatted numbers;
  - an error cell;
  - a formula with no saved value (`<v/>`);
  - 50,000-row workbooks;
  - a 500,000-styled-empty-row sheet, patched into the sheet XML.

  The CSVs were hand-written in UTF-8, Windows-1252 and UTF-16, with comma,
  semicolon and tab delimiters.
- **Stored values.** Read with psql against my own database.
- **Coverage and code reading.** Two read-only helper agents produced:
  - the per-scenario test map;
  - a `codebase-design` read.

  I re-checked their key claims myself: the grep for the unasserted sentences,
  and the edit race, which I reproduced (K19).

## Verdict: NOT YET

Slices 5–7 are close to the Elysia and Adonis bar, and the four VERIFY-2
findings that mattered most are fixed:
- **K12 is fixed structurally.** A waiting row keeps the held cell, and only
  typed text is read as text.
  - In the browser: 3.5 formatted `0`, ₹12.345, `#N/A` and a formula with no
    saved value all keep their real reasons right after the import, after Fill
    all and after an edit of another cell.
  - No Save is offered for them.
  - Nothing is stored.
- **K15 is fixed.**
  - Through the browser's "Link to Products (Sales)", the preview said "5 will
    be added · 3 will go to Rows to fix".
  - The column has `link_to_table_id`, and the table has
    `FOREIGN KEY … REFERENCES data.t_3(id) ON DELETE RESTRICT`.
  - A typed "P-4" fix stored record 4.
- **K16 and K9 are fixed.**
  - Windows-1252, UTF-16, semicolon and tab CSVs all read the same columns;
    "Delhi; North" and "Café" are stored right.
  - 500,000 styled empty rows: upload 3.5 s, review 3.5 s, +19 MB RSS, against
    9.5 s, 9.5 s and +122 MB before.
- **K13, K14, K17 and K18 are fixed.** Each is guarded by a named test, and my
  sabotage confirmed it for K13, K14 and K16.
- **Update mode works.**
  - V7: "p 101 " updates P101 and the Code stays "P101"; "p102" with equal
    values is unchanged.
  - A blank Discount keeps 5.
  - "P-103" matches nothing.
  - The typed confirmation is enforced on the server (1199 refused, 1200
    accepted) and in the browser (Import enabled only on 1200).
- **History, download, undo and trash work.**
  - History lines and download are right; the downloaded file is
    byte-identical.
  - Undo works with its warnings, including "Asha V changed 1 of the 3 added
    rows since.".
  - V14 holds, including with Orders in the trash.
  - Trash and restore bring the Rows to fix back.
  - Rights hold at import and at run time (S18).
  - Assign, comment and who can fix are right.
  - "The table changed after the preview", "A mapped column is gone", "Someone
    took the name first" (V13, with two real people) and "Changing the table
    during an import" all give the spec's sentences.
  - Queued → "Reading the file…" → Queued → "n of 50,000 imported" is right.
  - V10 was checked with a real import into a table with 50 waiting rows: the
    fix was refused after 3.14 s and the edit was kept. V11 holds in three
    rounds.
- **The hard parts hold.**
  - `kill -9` at 20,000 of 50,000 left nothing behind. The line showed
    "Interrupted", "The server stopped during the import. Nothing was saved.",
    on the first read after restart. Run again went Queued → Reading → Importing
    → "50,000 added", and a double click made one job.
  - A frozen worker never commits late: one table, exactly 50,000 rows.
  - No deadlock between a fix, an undo and an import on linked tables.

What keeps it from ACCEPT is one High finding, on the single row-save path the
brief cares most about:

- **K19 (High): a fix and a Save on the same row add it twice.**
  - `rows_to_fix::edit` keeps the edit in one transaction, then saves it in a
    second one, without re-locking the row or checking that it is still open.
  - A Save by someone else in between adds the record, then the edit adds it
    again.
  - 187 of 200 races doubled the row on a table with no key: 384 records for
    197 distinct rows.
  - On a keyed table the unique index prevents doubles, but two of the races
    ended in Postgres `deadlock detected` and answered **500**.

Medium and Low findings, none of them blocking on its own:
- **K20 (Medium):** a trashed table's waiting rows can still be fixed, and the
  fix adds records to the trashed table.
- **K21 (Medium):** a Link column shows record ids in the table view, not the
  display column ("records of the new table show as their Name").
- **K22 (Low):** a frozen worker shows "Importing" forever and holds its
  transaction. If its lock connection dies and the import is run again, the
  thawed worker knocks the live retry over with "The import line changed while
  it ran.".
- **K23 (Low):** head-of-line blocking (item 23) is real with 4 workers. It is
  a documented trade-off, measured here for the first time.
- **K24 (Low, tests):** two sabotages survived, X2 (S18's Edit half) and X4
  (the attempt guard), and two reason sentences are never asserted.
- **K25 (Low):** rough edges.

Fix K19 with a test that races an edit against a Save on a table with no key.
Then fix K20, with a test that a trashed table's rows refuse fixes. K21–K25 can
follow.

## Status of K9 and K12–K18

| # | VERIFY-2 | Now | Evidence |
|---|---|---|---|
| K9 | sidecar read the whole sheet XML | **fixed** | 500,000 styled empty rows (43.6 MB sheet XML, 4 MB file): upload 3.48 s, review 3.51 s, peak RSS 61 → 79 MB (+19 MB) on a freshly restarted process; "40 will be added", header row 1 |
| K12 | Rows to fix re-read misfits from displayed text | **fixed** | VERIFY-2's table (below); `rows_to_fix.current_cells` now holds `{"held": {"t": "Error", "v": "#N/A"}, "typed": null}`; sabotage X5 (re-read held cells as text) is caught by `held_values::waiting_rows_dont_fit_now_when_only_their_values_are_wrong` and `…_keep_their_held_values_through_fill_all` |
| K13 | Cancel discarded, no reason needed, added rows discardable | **fixed** | e2e `slice-4` clicks Cancel and the row stays; the empty reason is refused (X7 caught by `discarding_needs_a_reason_and_a_waiting_row`) |
| K14 | no re-check after a saved key | **fixed** | X8 (both `recheck_table` calls removed) caught by `a_saved_key_rechecks_the_other_waiting_rows` |
| K15 | link target lost at import | **fixed** | below; X6 (`link_to_table_id: Set(None)`) caught by five tests including `a_link_survives_the_import` and `links_into_an_existing_link_column` |
| K16 | Windows-1252 refused, ; and tab misread | **fixed** | cp1252 (comma), cp1252 (semicolon), UTF-8 tab and UTF-16 LE tab all give Name, Code, City, Amount with "Café 1", "00041", "1,231.5"; stored "Delhi; North" and `Quote "Q"`; X9 caught by `csv_files_from_excel_read_the_same`; a browser test reads a semicolon file |
| K17 | three sabotages survived; no browser tests | **fixed** | a Playwright suite (10 tests) runs from `scripts/e2e.sh`; the item-20 stale-save test exists (`slice-4 … a stale save after a refetch`); the new gaps are in K24 |
| K18 | rough edges | **largely fixed** | stale save shows "The row as it is now" (e2e); V10 timeout now shows the kept edit's own problems; not every K18 item re-tested by hand |

**K12, VERIFY-2's exact table** (`shown.xlsx`, 12 rows, browser, real clicks):

| Cell | Preview | Right after import | After "Fill all with… Filled" on Name | Stored |
|---|---|---|---|---|
| 3.5 formatted `0` (Qty, Whole number) | "Qty: has decimals (1)" | "Qty: “3.5” has decimals; Name: is blank" | "Qty: “3.5” has decimals" | not stored |
| ₹12.345 (`[$₹-4009]#,##0.00`) | "Amount: has more decimals than ₹ allows (1)" | "Amount: “12.345” has more decimals than ₹ allows; Name: is blank" | same reason, Name filled | not stored |
| `#N/A` error (Note, Text) | "Note: is an Excel error (1)" | "Note: “#N/A” is an Excel error; Name: is blank" | same reason | not stored |
| formula with no saved value (Total) | "Total: has no saved value (1)" | "Total: has no saved value; Name: is blank" | same reason | not stored |

- Summary "8 added · 4 sent to Rows to fix". "Round all 1" was offered twice,
  for Qty and for Amount (K25).
- The variant with Name not required showed the same four reasons and **no
  "Fits now" and no Save**.
- Editing another cell of each row over the API (Code, Note or Name) left each
  row open with its own reason.
- `data.t_2` holds only the 8 clean rows.

**K15** (browser):
- Products (Code key, Name display) was in Sales.
- `orders.xlsx` went to a new table "Orders", with Product set to Link through
  the "Table Product links to" select.
- The columns step said "3 of 8 don't fit".
- The preview said "5 will be added · 3 will go to Rows to fix", with "Product:
  matches more than one row in Products (1)" and "Product: matches no row in
  Products (2)".
- After the import, the waiting rows read "Product: “Acme” matches more than
  one row in Products", "“12” matches no row" and "“nothing” matches no row".
  So "12" is not matched by record id.
- Fixing "Acme" to "P-4" added the row, linked to record 4.
- `columns.link_to_table_id = 3`, and `t_4_l_17 FOREIGN KEY (c_17) REFERENCES
  data.t_3(id) ON UPDATE RESTRICT ON DELETE RESTRICT`.
- ON DELETE RESTRICT is now reachable through the product: undoing the Products
  import is refused (V14, below).

## Slices 5–7 against their scenarios

### Slice 5: into an existing table

`Catalog` (Sales) had 12 rows, P101–P112, with Code as key and Barcode unique.
I reviewed `prices.xlsx` (9 rows) against it:
- **Destination:** Catalog chosen, "5 of 5 columns match", each column "Catalog's
  column".
- **Mode:** "Update matching rows" on Code chosen for me. Offered: "Add every
  row", "Update matching rows", "Update matching rows and add the rest". Match
  columns: Code, then Barcode.
- **Update:**
  - "3 will be updated · 2 unchanged · 4 will go to Rows to fix";
  - "3 rows will be updated. Undo can't restore their old values.";
  - groups "Code: is also in an earlier row (1)", "Code: is blank (1)", "Code:
    matches no row in Catalog (2)", "Barcode: already exists (2)".
- **Update and add the rest:** "1 will be added · 3 will be updated · 2
  unchanged · 3 will go to Rows to fix".
- **Add:** "1 will be added · 8 will go to Rows to fix", with "Code: already
  exists (5)".
- **After the update import** ("3 updated · 2 unchanged · 4 sent to Rows to
  fix"):

  | File row | Result |
  |---|---|
  | "p 101 ", 201 | P101 price 201, **Code still "P101"**, history `{"25": 101 → 201}` only |
  | "p102", same values | unchanged, version 1, no history (V7) |
  | "P-103" | waits, "Code: “P-103” matches no row in Catalog; Barcode: “BC103” already exists". Typing "P103" → **updated**, history note "fixed in Rows to fix" |
  | P104, blank Discount | price 204, **Discount kept 5** |
  | blank Code | waits, "Code: is blank" |
  | P105 twice | the second waits; after the import's re-check it has an empty reason and "Fits now" (L17, see K25) |
  | P200 | waits, "Code: “P200” matches no row in Catalog" |
- **Typed confirmation** (`Bulk`, 1,200 rows):
  - preview "1,200 will be updated", button "Import 1,200 rows";
  - over the API, no typed count and 1199 both get 400 "Type 1200 to confirm
    updating 1,200 rows.", and 1200 gives "1,200 updated";
  - in the browser the button stays disabled for an empty field and for 1199,
    and is enabled on 1200, leading to "1,200 updated".
- **"Add as an option"** is covered by the builder's slice-5 browser test, which
  passed.

### Slice 6: history, download, undo, trash

- **Imports tab** (browser):
  - each line has file, who, when ("3 Oct 14:58" in IST), counts, status, "3 of
    4 left to fix", "Download file" and "Undo";
  - the downloaded `prices.xlsx` is **byte-identical** to the upload.
- **Undo of an update import.** The dialog says "3 rows were updated; undo can't
  restore their old values". A fourth record was updated through that import's
  Rows to fix, and the sentence doesn't count it (K25).
- **Undo of added rows.**
  - Setup: Vera ran `addrows.xlsx` in update-and-add mode, giving "2 added · 1
    updated · 2 sent to Rows to fix". I fixed one waiting row, which added it,
    and Asha V then updated P300.
  - The warning read: "This removes the 3 rows it added.", "Asha V changed 1 of
    the 3 added rows since.", "1 row was updated; undo can't restore its old
    values".
  - After the undo, all three added rows are gone, including the one fixed
    later. P107's update stays. The open waiting row is "discarded" with "import
    undone". The line says "Undone by Vera, 3 Oct …".
- **Links block undo (V2/V14).**
  - Undoing the import that created Products: the browser dialog shows "This
    removes Products and its 5 rows." and "6 rows of Orders link to rows this
    import added.", and **Undo import is disabled**.
  - With Orders **in the trash**, the API still gives 409 with the same
    sentence, and Products stays.
- **Trash and restore.**
  - Removing "Shown B" marks its line "table removed" on the Imports page.
  - Restore clears the mark and its 4 open rows are back.
  - Sam V gets 403 on the app's Imports page and has no Imports link.
  - **But** a trashed table's Rows to fix still list and still save (K20).

### Slice 7: people, rules, size

- **Who can import** (Catalog, file with an extra "Notes" column):

  | Person | Destination | Modes | Notes column | Imports tab |
  |---|---|---|---|---|
  | Sam V (view) | not offered; falls back to new with "You can't create tables in Purchasing." (but he asked for Sales, K25) | none | — | lines, no Download, no Undo |
  | Ed V (edit only) | Catalog | update only | skip only | Download, no Undo |
  | Ad V (add only) | Catalog | add only | skip only; a forced `add_column: true` is ignored and no column is added | no Download |
  | Vera (admin) | Catalog | all three | can add | Download and Undo |
- **Rights lost.**
  - At start, Ad V lost Add after the preview: 400 "You can no longer add
    records to Catalog or edit them.".
  - At run time (S18), Asha V's import was queued behind Vera's 50,000-row
    update; revoking her edit right made it end `interrupted`, "You can no
    longer edit records in Big.".
- **Assign and comment.**
  - Assignees offered: Ad V, Asha V, Ed V, Siraj, Vera, without Sam V.
  - Assigning to Sam V gives 400 "Sam V can't fix these rows."; Sam assigning
    gives 403.
  - Sam commented through the browser (Comment, then Add): "1 comment Sam V …:
    Sam was here". He has no Fix and no Discard; edit and discard give 403.
  - "Assigned to me" filters to Asha V's row. The browser's "Assign to" select
    worked, and the row shows "Assigned to Ed V".
- **Who can fix.**
  - Ad V (add only) on an update row, and Ed V (edit only) on an add row: the
    edit is kept, the row stays open, `can_save: false`, and nothing is stored.
  - The reverse pairs have `can_save: true`.
- **The table changed after the preview.** Email was made required (column API,
  L20) after a preview of "10 will be added". The import ended "8 added · 2 sent
  to Rows to fix" with "2 more rows went to Rows to fix because the table
  changed after the preview".
- **A mapped column is gone.** After City was removed, start gave 400 "City no
  longer exists in Vendors; start a new import.".
- **Someone took the name first** (V13, two real people starting at once):
  - The winner is "done 10 added". The loser's line is "interrupted",
    "Purchasing already has a table called Race Vera.", with `import_into:
    Race Vera` for Vera (admin).
  - Ad V, who can't view the winner's table, is offered no "Import into". After
    I gave him Add on it, it was offered, and "Import into" uploaded the stored
    file again as his.
  - In the browser, the Imports page shows "Interrupted: Purchasing already has
    a table called Race Vera. Run again · Import into Race Vera", and "Import
    into" opens the wizard.
- **Queued.** Sampled every 0.25 s: "Queued" (0.0 s) → "Reading the file…" (1.0
  s) → "Queued" (4.4 s, waiting for the other import) → "0 of 50,000 imported"
  (15.1 s) → "1,000 of 50,000 imported" → "49,950 updated · 50 sent to Rows to
  fix".
- **Changing the table during an import.**
  - Sam V (Change columns right) adding a column gives 409 "An import into Big
    is running; try again in a moment.".
  - An undo of an earlier import into Big gives the same 409.
- **V10, now with a real import into a table that has 50 waiting rows.**
  - A fix answered after **3.14 s** with "An import into Big is running; try
    again in a moment.".
  - The row kept the typed "x", status open.
  - The same fix after the import: `updated`.
- **V11, three rounds.** Two PATCHes at once, "R9k0" and "r9k0 ", on two rows of
  a keyed table: one added, the other 200 open with "Ref: “R9k0” already
  exists".
- **Run again.** See the hard parts below. A double click gives one job: the
  second press gets 409 "This import isn't interrupted, so it can't run
  again.".

## Hard parts

- **`kill -9` partway through a 50,000-row new-table import** (`start --all`):
  - Killed at "20,000 of 50,000 imported". The line was `importing` with
    `claimed_at` set.
  - The counts of tables, columns, rows_to_fix, added_records and `data.*`
    tables were unchanged (9 / 37 / 530 / 51,267 / 9).
  - The server was up again in 0.34 s. The first read gave `interrupted`, "The
    server stopped during the import. Nothing was saved.", `can_run_again:
    true`, on the line and on the Imports page.
  - Run again: Queued (0.0 s) → Reading (0.4 s) → importing (3.4 s) → "50,000
    added" (8.4 s), then `can_run_again: false`.
- **Frozen worker and late commit** (HTTP-only server with separate worker
  processes):
  - I sent SIGSTOP to worker W1 at "10,000 of 50,000".
  - For 80 s the line stayed "Importing 10,000 of 50,000 imported", with no Run
    again. W1's transaction sat `idle in transaction` with no timeout (K22).
  - I then ended only W1's session-lock connection (`pg_terminate_backend`). The
    line read "interrupted … Nothing was saved.", and Run again was picked up by
    a second worker, W2, which showed Queued while W1 still held the name lock.
  - On SIGCONT, W1's final `… WHERE status = 'importing'` matched nothing and it
    rolled back: **no late commit**, no table, no stray `data.t_*`.
  - But W1's error handler then set the line to `interrupted` with "The import
    line changed while it ran.", which knocked W2's live retry over (K22).
  - A third Run again finished "50,000 added", with exactly 50,000 rows and one
    table.
- **Two imports at once into one existing table.** Vera's and Asha V's
  50,000-row updates into Big ran one after the other, both "49,950 updated · 50
  sent to Rows to fix".
- **Head-of-line blocking (item 23, untested by the builder).**
  - I started five 50,000-row imports into Big, then a one-row import into
    Vendors. That took **24.8 s**, not about 1 s, because the running import
    and three waiting ones held all four workers.
  - Requests stayed fast throughout (Rows to fix lists ≤ 314 ms). See K23.
- **Deadlock probe on linked tables.**
  - Setup: an add import of P-6 and P-7 into Products, then a 30,000-row Orders
    import linking to them. During it, in parallel, an undo of that Products
    import and a fix of an Orders waiting row to "P-6".
  - The undo waited 2.2 s, then refused with "15,002 rows of Orders link to rows
    this import added." (counted after the import committed).
  - The fix waited 3.37 s and was added.
  - The import finished "22,501 added · 7,499 sent to Rows to fix".
  - No deadlock, no 500, no row stuck waiting on a lock.
  - The only deadlocks in the whole run came from K19's edit-versus-Save race.

## Findings

Severity: High = wrong or lost data, or a flow a person cannot complete.
Medium = a documented promise not kept, a rights leak, or a flow that leads to
a failure. Low = cosmetic, advisory or test-quality.

### K19 (High): an edit and a Save on the same waiting row add it twice

- **Steps:** a table "Race2" with no key, 200 waiting rows, each with `#N/A` in
  a choice column. For each row, at the same moment:
  - one session PATCHes the row with "fine" (it now fits);
  - another session presses Save (`POST /api/rows-to-fix/<id>/save`, repeated
    while the answer is "open").
- **Expected:** each row joins the table once, as the spec says: "A fixed row
  joins the table through the normal save."
- **Actual:**
  - 187 edits answered `added`, and 187 Saves also answered `added`.
  - `data.t_15` has **384 records for 197 distinct Refs**, and `added_records`
    has 384 entries.
  - On the same race with Ref as the key (Race3), the unique index prevented
    duplicates. But two requests failed with Postgres `40P01 deadlock detected`
    at `rows_to_fix/mod.rs:1135` and answered **500**, one Save and one PATCH.
- **Why:**
  - `rows_to_fix::edit` (`src/models/rows_to_fix/mod.rs:923–990`) has two
    steps.
  - Step 1 locks the row, keeps the typed text, bumps the version and commits.
  - Step 2 opens `begin_fix` and calls `check_and_save` with the `kept` model.
    It never re-locks the row and never re-checks `status = 'open'` or the
    version.
  - `save` (which does lock the row) can run between the two steps, see the
    kept text fit, and add the record. Step 2 then adds it again.
- **How likely:** the window is the length of step 2. It is widest while an
  import holds the table, when step 2 waits up to 3 s. A second person sees
  "Fits now" and Save as soon as step 1 commits. The race came off 187 times in
  200.
- **Fix:** in step 2, select the row `FOR UPDATE` again and proceed only if it
  is still `open` at the kept version. Add a test that races an edit against a
  Save on a table without a key.

### K20 (Medium): a trashed table's Rows to fix still accept fixes

- **Steps:** trash "Shown C" (`DELETE /api/tables/2`), then:
  - `GET /api/tables/2/rows-to-fix`;
  - PATCH a waiting row with a value that fits;
  - POST a group fix.
- **Expected:** the spec says undo "sends the table, with its Rows to fix, to
  the trash", and a removed table can't be imported into ("Pressing Import is
  refused … a removed table"). A trashed table's rows shouldn't be fixable.
- **Actual:**
  - `GET /api/tables/2` answers 200.
  - The list answers 200 with `can_fix: true`.
  - The PATCH answers 200 `added`, so `data.t_2` gained a record while the table
    sat in the trash.
  - The group fix answers 200 `{"saved": 0}`.
  - The sidebar hides the table, so a person reaches this through a page opened
    before the undo or through a link.
- **Fix:** `load_row` / `begin_fix` should refuse a table with `deleted_at` set,
  as the import path does with `gone()`.

### K21 (Medium): a Link column shows record ids, not the linked record's display column

- **Steps:** after K15's import, open Orders → Rows.
- **Expected:** "The display column is chosen": "records of the new table show
  as their Name".
- **Actual:** Product shows `1, 2, 1, 2, 5, 4`, the ids. The scenario's test
  checks only the review (the coverage map rates it PARTIAL).
- **Note:** this is the same class as Adonis H7, rated Low there. It is Medium
  here because it is the only way a person can see what a link stored.

### K22 (Low): a frozen worker keeps its line "Importing" and can knock over the retry

- A worker stopped with SIGSTOP holds its session lock and an `idle in
  transaction` connection, with no `idle_in_transaction_session_timeout` on the
  import job.
- So the line says "Importing 10,000 of 50,000" indefinitely, with no Run again
  and no word.
- For an existing table, every fix, undo and column change on it answers "An
  import into … is running" for as long as that lasts. Adonis H8 was this; Adonis
  fixed it with a transaction timeout of about 60 s.
- When the lock connection does die, the attempt guard works, so there is no
  double commit. But the stale worker's error handler (`run.rs:316–324`) writes
  `interrupted` over the new attempt's `queued` line. The live retry then fails
  with "The import line changed while it ran." after doing all its writes, and a
  third Run again is needed.
- Tying each status write to the attempt (`claimed_at`, or an attempt number)
  would close it.

### K23 (Low): head-of-line blocking with four workers

- An import waiting for another import into the same table blocks inside
  `pg_advisory_xact_lock`, holding a worker and two pool connections.
- With four imports waiting on one table, an import into any other table waits
  too: 24.8 s for one row in my run.
- The builder recorded this trade-off (`num_workers: 4`, a config comment and
  progress.md), as item 23 allowed, but didn't test it.
- The other table's line shows "Queued" during the wait, which is accurate.

### K24 (Low, tests): what the suite doesn't pin

- **X2 survived.** With S18's Edit half removed (the run-time "You can no longer
  edit records in …" check), all 221 tests pass. Only the Add half has a test
  (`import_the_rows_as_things_change.rs:303`). I confirmed the behaviour by
  hand.
- **X4 survived.** With the attempt guard removed (`AND status = 'importing'` in
  the final update), everything passes. The guard is what stopped the late
  commit in my frozen-worker test.
- **Two reason sentences are never asserted.** "matches more than one row in
  <table>" appears only as an enum value, and "is also in row <n>" only in
  comments. So "The same key twice in the file" and "Each reason" are PARTIAL.
- **Other partial scenarios** (from the coverage map, spot-checked):
  - Run again's "Queued" → "Importing" sequence;
  - "n of 50,000 imported" while running (the e2e regex also accepts "Queued");
  - the saved-after-the-lock half of "Fixing while an import runs";
  - "I change the order" stored value;
  - "I rename a column" on the created table.
- **Faked setups.** In tests jobs run inline (`ForegroundBlocking`), so
  "Closing the browser" and real queueing are never exercised. "An import is
  running" is a held advisory lock, and undone lines are set by SQL. My manual
  checks above cover the real behaviour.

### K25 (Low): rough edges

- **Two buttons labelled "Round all 1"** (Qty and Amount) with nothing to tell
  them apart.
- **An Excel error's text becomes a choice option.** A column whose cells are
  `#N/A` and "fine" was suggested as Single choice with options `["#N/A",
  "fine"]`. The `#N/A` rows still wait as "is an Excel error", but typing
  "#N/A" would now fit as an option.
- **Undo's "3 rows were updated"** counts only the import's own updates, not a
  record updated later from its Rows to fix.
- **Sam V reviewing into Sales** is told "You can't create tables in
  Purchasing.".
- **Comments.** Their times are shown in UTC ("09:50") where history lines use
  the viewer's zone ("15:17"), and Enter in the comment box doesn't submit.
- **L17: a key repeated in an update file.** After the post-import re-check the
  second row shows an empty reason and "Fits now", never the spec's "Code:
  “P-101” is also in row 3". The preview group reads "Code: is also in an
  earlier row (1)" (L11).

  These are builder decisions recorded in spec-questions. Ratifying the
  behaviour, filing it as a defect or raising it as an open question is the
  coordinator's call.
- **"You can no longer add records to Catalog or edit them."** is the start
  refusal even in pure Add mode.
- **Code-read only, not verified** (helper agent):
  - `records::update_row` has no version check, so two updates to one record
    can lose one;
  - a unique Date & time column may miss "already exists" and be refused with
    an empty reason;
  - the export can 500 on a cell over 32,767 characters;
  - `access.require` returns 401 where hand-rolled refusals return 403.

## Sabotage (one at a time, full `scripts/test.sh`, restored with `git checkout`, tree checked clean after each)

| # | Change | Caught by |
|---|---|---|
| X1 | S15: no `added_records` written by the import | 6 tests: `undo_added_rows`, `rows_from_rows_to_fix`, `others_have_edited_added_rows`, `other_rows_link_to_added_rows`, `links_from_a_trashed_table_still_count`, `columns_the_import_added_stay` |
| X2 | S18: the run-time Edit-right re-check skipped | **not caught** (K24) |
| X3 | V7: the match column rewritten and counted as a change | `letter_case_and_spaces_in_a_key`, `the_stored_spelling_of_the_key_stays`, `keys_that_cant_update`, `i_choose_a_unique_column_to_match_on`, `each_reason_for_keys_and_unique_values` |
| X4 | Attempt guard: final `WHERE … AND status = 'importing'` removed | **not caught** (K24) |
| X5 | K12: held cells re-read as their text | `waiting_rows_dont_fit_now_when_only_their_values_are_wrong`, `waiting_rows_keep_their_held_values_through_fill_all` |
| X6 | K15: link target not stored | `a_link_survives_the_import`, `links_into_an_existing_link_column`, and three undo/link tests |
| X7 | K13: empty discard reason accepted | `discarding_needs_a_reason_and_a_waiting_row` |
| X8 | K14: no re-check after a saved key | `a_saved_key_rechecks_the_other_waiting_rows` |
| X9 | K16: no Windows-1252 fallback | `csv_files_from_excel_read_the_same` |
| X10 | V14: links ignored when undoing a created table | `other_rows_link_to_a_table_the_import_created` |
| X11 | Typed confirmation not checked on the server | `a_large_update_needs_typing` |
| X12 | A blank cell in an update overwrites the stored value | `a_blank_cell_keeps_the_value`, `unchanged_rows`, `update_matching_rows` and 5 more |
| X13 | Undo leaves the import's waiting rows open | `rows_from_rows_to_fix` |
| X14 | Rows can be assigned to anyone | `only_people_who_can_fix` |
| X15 | Run again not conditional on `interrupted` | `an_interrupted_import_runs_again` |
| X16 | V10: a fix waits 30 s, not 3 s | `fixing_while_an_import_runs` |

14 of 16 were caught, each by a test named after the scenario it broke. The two
holes are a rights check at run time (X2) and the attempt guard (X4), which are
also the two that need a real background worker to test. Runs took 113–174 s
each.

X10 was first lost to a full disk (see the verifier's notes). It was re-run
with incremental compilation and debug info off, and then caught.

## Scenario coverage

**191 of 195 scenarios have a test** named after them (`/// Scenario: …`, 181
doc comments plus table-driven and shared tests). The four without a test are:
- the three excused Automations scenarios (7.3, L23);
- "An .xls file, where .xls is read", which is the branch this build correctly
  doesn't implement; its sibling "… where .xls isn't read" is tested with the
  exact sentence.

Of the 191: **180 assert every THEN with the spec's wording, and 11 only part
of it.**

| Gap (PARTIAL) | What isn't asserted |
|---|---|
| The same key twice in the file | "Code: “P-101” is also in row 3" (K25/L17) |
| Reasons a value doesn't fit: Each reason | "matches more than one row in <table>", "is also in row <n>" |
| Run again | "Queued" until it starts, then "Importing" |
| Waiting for another import | "then “<n> of <total> imported”" |
| A large file | "<n> of 50,000 imported" while it runs |
| Closing the browser | that the import continues (jobs run inline in tests) |
| Fixing while an import runs | "saved as soon as the import lets it" |
| A fixer who can't change the table | the "Make Notes Long text" half is vacuous (no long value) |
| I change the order | "11/02/2021" stored as 2 November |
| The display column is chosen | "records … show as their Name" (K21) |
| I rename a column | the created table's column name |

I checked this by grep and by reading the slice 5–7 test files. These are
FULL: every update-mode scenario, the typed confirmation, every undo scenario
(including V14 and the trashed-table case), history and download rights,
assign and comment, who can fix, the table changed after the preview, a mapped
column gone, someone took the name first, changing the table during an import,
and the interrupted import.

## Commands and timings (fresh clone, debug profile)

| Step | Command | Result | Time |
|---|---|---|---|
| clone | `git clone … && git checkout 83e7336` | clean; spec = 2c1d679 | <1 s |
| local config | `./scripts/write-local-config.sh` | wrote `config/development.local.yaml` (gitignored) | <1 s |
| frontend | `pnpm install --frozen-lockfile && pnpm build` | ok | 7.1 s |
| build | `cargo build` | exit 0 | 80.4 s (cold) |
| migrate | `cargo loco db migrate` | 16 migrations | 3.9 s |
| seed | `cargo loco db seed` | 4 users, 2 modules | 2.8 s |
| tests | `./scripts/test.sh` | **49 unit + 221 integration passed** (builder: 220), database dropped | 164 s (113 s running) |
| lint | `cargo clippy --all-targets -- -D warnings` | no warnings | 35.0 s |
| browser | `./scripts/e2e.sh` | **10 passed** (as claimed), database dropped | 54 s (42.5 s running) |
| run | `PORT=5397 featherbase-cli start --all` (copied binary) | `/_ping` ok, UI 200, `/api/me` 401; restart after `kill -9` in 0.34 s | — |
| 50,000-row new table | API | "50,000 added" | 15.6 s incl. upload and review |
| 50,000-row update | API, review / run | "49,950 updated · 50 sent to Rows to fix" | 6.1 s / 24.3 s |
| 500,000 styled empty rows | upload / review | +19 MB RSS | 3.48 s / 3.51 s |
| sabotage | 16 × `scripts/test.sh` | see above | 113–174 s each |
| git | `git status --porcelain` after each step | clean | — |

## Code quality (codebase-design vocabulary)

**Score: 7 / 10.** The deepening VERIFY-2 asked for happened. The weak points
that remain are the ones K19 and K22 expose: the seams between transactions in
Rows to fix and in the job.

- **One reader and one rule checker: now true.**
  - `cell_values::read` (`src/spreadsheet/cell_values/mod.rs:270`) has two
    callers: the planner (`plan.rs:504`) and Rows to fix
    (`rows_to_fix/mod.rs:269`).
  - Required, unique and key rules live only in `models/table_rules.rs`:
    `check` / `check_indexed`, and `decide` for update matching (V7, item 14).
    The planner, Rows to fix and `records::check_rows` all call it.
  - Links are read inside the reader through a `LinkLookup`, not a second
    path.
  - This is the structural fix behind K12 and K15: the two paths can no longer
    disagree, and X5 and X6 prove the tests know it.
- **The waiting-row cell model is now sound.** `Current { held, typed }`
  (`rows_to_fix/cells.rs:56`): the reader reads the typed text, or else the held
  cell. That is VERIFY-2's suggested seam, exactly.
- **One row-save path: yes, with gaps.**
  - Every INSERT, UPDATE and DELETE on `data.t_*` goes through `records::save`
    (`records.rs:313`; `insert_rows`, `update_row`, `remove_row`), with history
    and version. Its callers are the job's batches, undo's removes (item 18) and
    Rows to fix.
  - Trash and restore touch only the `tables` row.
  - Group fixes that change a column now go through `table_design::add_option`
    / `make_long_text`.
  - The gaps sit around the path, not in it:
    - K19's two-transaction `edit`;
    - updates without a version check (code read);
    - `added_records` still inserted in two places, both right after `save`.
- **`rows_to_fix` size:** `mod.rs` 1,519 lines plus `cells.rs` 152, against 1,333
  before.
  - It lost the reading job: `evaluate` is now about 90 lines of glue.
  - It gained assign, comment, re-check and the update rows, so it is bigger.
  - It still mixes workflow (edit, save, group fixes, re-checks) with
    presentation (view, offers, the xlsx export).
  - Splitting views and export out, as Adonis VERIFY-4 also suggests for its
    `RowsToFix`, would make it deep in one job.
- **Duplicated rules and sentences:**
  - "You don't have the right to do that." is spelled in six places
    (`forbidden()` copied in `rows_to_fix`, `undo.rs` and `history.rs`).
  - `import_running` and `is_lock_timeout` are each written twice, and the
    latter matches on error text.
  - The undo right (mine, owner or admin) is derived in both `undo.rs:65` and
    `run.rs:859`. They agree today.
  - Reasons and group texts still come from one `reasons.rs`.
- **Hand-rolled parts, all justified:**
  - the xlsx number-format sidecar (calamine reduces formats to "date or not");
    it now streams and stops at the last kept row (K9);
  - CSV encoding (BOM, UTF-16 without BOM, then Windows-1252 via `encoding_rs`)
    and delimiter sniffing (the `csv` crate doesn't sniff);
  - session advisory locks for liveness (Loco's queue has no heartbeat);
  - NUL escaping.

  The liveness design is good at "dead" (kill -9) and weak at "frozen" (K22).
- **SQL only from ids: yes.**
  - Identifiers are `t_<id>`, `c_<id>` and `k_<id>`, built from i64s; values
    are bound.
  - `undo.rs` formats i64 id lists into `IN (…)` instead of binding them. That
    is safe, but unbounded in size.
  - No person-typed text reaches SQL. The new-table name lock uses a bound
    `hashtext($2)`.
- **Lock order** follows design §6 for fixes and undo: table advisory lock
  shared, then `tables`, then `imports`, then the row to fix, then the record.
  My deadlock probe on linked tables found none. The only deadlocks came from
  K19's unlocked second step.
- **Compared with the others' final notes:**
  - Elysia (VERIFY-4, 8/10) ended with one `prepare()` shared by plan and job,
    rules in one `rules.ts`, and one `inTableTransaction` for every
    Rows-to-fix write.
  - Adonis (8/10) ended with rights in one `tableRights` but the mode-to-right
    mapping written three times, and `RowsToFix` at 871 lines.
  - Loco now matches Elysia on one reader and one rule module, and is cleaner
    than Adonis on rights (one `access`). It trails both on transaction
    discipline inside Rows to fix (K19) and on the frozen-worker path (K22),
    which is where its point goes.

## The verifier's own notes

- **Tooling, all in my scratch folder:** a Python venv (openpyxl, requests) and
  Playwright scripts using the clone's own `@playwright/test`. Nothing was
  downloaded for the browser.
- **No credentials shown.** The fb2_loco password never appeared in output; the
  wrapper masked URLs and the password in every psql, cargo and server line. My
  users' generated password lived in a 0600 file in scratch.
- **The disk filled up during sabotage.** Free space went from about 36 GB at
  the start to 0, mostly from activity outside this check; my clone was 7.4 GB
  of it.
  - Bash could no longer start, so I used one Terminal-panel command, with
    approval, to stop my own server processes by PID and delete my clone's
    `target/`.
  - The X10 run's test database was left behind by the failed build, and I
    dropped it.
  - The remaining sabotages ran with `CARGO_INCREMENTAL=0` and debug info off
    (`target/` 1.8 GB), under a watchdog that would stop my own cargo processes
    below 2.5 GB free. It never fired.
- **Two helper agents** made the scenario map and a code read, read-only. I
  re-ran their key claims: the unasserted sentences by grep, the edit race by
  reproducing it (K19), and the lock-order claims by the deadlock probe.

## Cleanup

- Stopped my server and both worker processes by PID (16578, 16580, 18415, and
  earlier 99321, 7126 and 16346), and the watchdog. Port 5397 is free.
- Dropped `fb2_loco_t_v3chk` and the leftover `fb2_loco_t_1791022531_70157`.
  Every other `fb2_loco_t_*` database was dropped by its own run, so only
  `fb2_loco` remains.
- Deleted `target/` (the equivalent of `cargo clean`), then the whole scratch
  folder: the clone, the copied binary, the env copy, the password file, the
  venv, the generated files, logs and screenshots. No screenshot was saved in
  any git worktree.
- Closed the Terminal-panel tab I opened.
- The builder's checkout and `fb2_loco` were not touched.
