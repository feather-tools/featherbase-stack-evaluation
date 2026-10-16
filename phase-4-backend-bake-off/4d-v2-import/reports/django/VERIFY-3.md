# Verification 3: v2-django, final checkpoint (slices 5–7, and the D13–D23 fixes)

Checked: `featherbase-stack-implementations/v2-django`, commit **b48fb73**, cloned
fresh into a scratch folder.
- I never wrote to the builder's checkout and never connected to `fb2_django`.
- **Database:** my own `fb2_django_t_v3chk`, made with the fb2_django login.
  - The env file was copied with `cp`; sed changed only `DB_DATABASE` and the database in
    `DATABASE_URL`. I checked this by key match, and the values were never printed.
  - Every psql call went through a wrapper that refuses any database outside
    `fb2_django_t_*` (and the `postgres` maintenance database) and masks the password.
- **Spec:** the clone's `openspec/changes/import-excel-or-csv/specs/`. I compared it
  read-only with 2c1d679 of the main repo, and all three files are byte-identical:
  195 scenarios (128 + 36 + 31).
- **Context I read:**
  - VERIFY-1, VERIFY-2 (D1–D23) and the Django design review;
  - decisions V1–V21;
  - the final checks of the other builds: Elysia VERIFY-3/4/5, AdonisJS VERIFY-3/4 and
    Loco VERIFY-3/4;
  - from the clone: tasks.md, design.md, FRAMEWORK-USAGE.md, README, docs/progress.md
    and docs/spec-questions.md.
- **Stack:** Django 6.1, Django Ninja, Procrastinate, Python 3.14.8 with uv, Postgres 17,
  Node 24.12, and Playwright from the clone's own install.
- **Date:** 2026-10-14, 17:35–19:45 IST.

Method:
- **Setup.** I followed the README from scratch.
  - Every seeded user got one generated password (kept in a 0600 file in scratch), and I
    added five users of my own with it: Vera (admin), Ed, Ad, Vic and Fay.
  - I gave rights per table with `manage.py grant` (view, view+add, view+edit,
    view+change_columns, the presets). I revoked them with SQL on `tables_tableright` /
    `tables_moduleright`, because `grant` only adds.
- **Processes.** I started each from the venv so I could kill or freeze it by its own PID:
  - Django (`runserver`, port 5491);
  - the imports worker (concurrency 4);
  - the maintenance worker;
  - Vite (port 5492).

  A second imports worker ran only during the frozen-worker test. For the forced failure,
  the worker ran with `DJANGO_DEBUG=1` and `FEATHERBASE_FAIL_IMPORT_AFTER_ROW=5000`.
- **Browser.** My own Playwright scripts in headless Chromium, in the Asia/Kolkata time
  zone:
  - real `click()`, `fill()`, `press()` and `setInputFiles()`;
  - two or three people in separate contexts;
  - request and response capture where the body mattered.
- **Files:** all mine, made with openpyxl (write-only mode for the 50,000-row ones) and
  CSVs written byte by byte. I didn't use `tests/make_file.py`.
- **Stored values:** read with psql.
- **Sabotage:** 17 changes, applied one at a time in four git worktrees of my clone (each
  with its own test database). Each went through the full `pytest` and was restored with
  `git checkout`, and the tree was clean after each. X17, in the web client, went through
  the slice 4 browser tests.
- **Helpers.** Two read-only helper agents produced a per-scenario test map for slices 5–7
  and a `codebase-design` code read. I re-checked their key claims by running them. Their
  V11, group-fix-count and lost-update leads are reproduced below.

## Verdict: NOT YET

The VERIFY-2 findings are fixed, and most of slices 5–7 meets the bar the other three builds
met:
- **D16 at scale is fixed for the list, a fix and Fill all.** One import sent 50,000 rows to
  Rows to fix:
  - the list answers in 0.10–0.13 s, page 1 or page 500, with Django flat at 277 MB;
  - fixing one row and its recheck took 27 ms, after which row 50,001 read "Code:
    “W-000001” already exists";
  - Fill all saved 49,998 rows in 13.6 s.

  Only the export is still slow (D28).
- **D18 and D19 are fixed in the browser.**
  - A real refetch (a reconnect, focus never left the cell) under Siraj's open editor, after
    Vera saved the same cell: Siraj's Enter is refused with "Vera changed this row while you
    were editing it. Your change wasn't saved.", and the database keeps "vera B".
  - Enter then Tab, and Enter then a click elsewhere, save once with no false conflict.
- **D20 is fixed.**
  - "=1+2", "+44 1", "-5 dashes", "@SUM(A1)" and `=HYPERLINK(…)` export as text;
    the sheet XML has no `<f>`.
  - NUL becomes "�".
  - xlsx numbers are numeric cells.
- **Update mode works.**
  - V7: "p 101 " updates P101, the Code stays "P101", and its history holds only the price.
  - "p102" with equal values is unchanged (version 1).
  - A blank Discount keeps 5.
  - The typed confirmation is enforced by the server ("Type 1200 to import these rows." for
    none, 1199 and 1201) and in the browser (Import is enabled only on "1200"). 1,000
    updates need no typing.
- **History and undo work.**
  - Download is byte-identical, and only editors can download.
  - The three "others" wordings, the 1-of-3 added-rows warning and V16's "5 rows were
    updated" are right.
  - V14 holds with the linking table in the trash.
  - V17 gives "Restored as “Sup40 (2)”…".
  - "table removed" comes and goes on the admin Imports page.
- **Rights hold** at start and for Run again. So do assign (only people holding every right
  the rows need), comments and who can fix.
- **The hard parts hold.**
  - `kill -9` at 15,000 of 50,000 left nothing behind, and the first read said Interrupted.
  - A frozen worker never committed late, and its thaw didn't knock over the live retry.
  - Five imports into one table ran in start order.
  - There is no head-of-line blocking: 0.3 s for another table's import while four waited.
  - The linked-table deadlock probe and 300 edit-against-Save races gave no deadlock and
    no 500.

What keeps it from ACCEPT is one High finding, and a Medium with the same root:

- **D24 (High): the import can go to a table other than the one previewed.**
  - When someone keeps the destination the review suggested, the browser sends no
    destination (`{"choices":{}}`), and Start decides it again.
  - The preview said a new table "Omega", "3 will be added". Vera then created "Greekish"
    with the same columns. Siraj's Import put his rows into **Vera's** table ("Imported
    omega.xlsx into Greekish · 3 sent to Rows to fix"), and no Omega was created.
- **D25 (Medium): losing Edit while queued turns a kept "Update matching rows" into "Add
  every row"** (Adonis H1). This is the same root: the mode shown as the default isn't
  stored, so the job works it out again.

Medium findings, to fix with them:
- **D26:** V15 is broken.
  - In an update, the second row with a key whose first row was applied shows "Fits now"
    with no reason.
  - Its Save applied a hidden second update (P105: 205 → 305).
- **D27:** V11 has regressed since VERIFY-2.
  - Both an edit race and a Save race leave the loser "Fits now" with an empty reason.
  - Pressing Save only then shows "already exists".
- **D28:** the export of 50,000 waiting rows takes 434 s in one request, because
  `_append` makes it quadratic.
- **D29:** the Rows to fix screen never shows Updated or a row's action, and labels any
  row that isn't open or discarded as "Added".

Low: D30–D33. Five sabotages survive: the run-time rights check, V7's key spelling, V13's
view right, V16's added-row exclusion and D18's client fix.

Fix D24 and D25 together: store the resolved destination, table and mode in the choices at
Start, or refuse a Start whose resolved destination or mode differs from the preview's.
Then fix D26, D27 and D29, and add tests for X2, X3, X10 and X17.

## Status of D13–D23 and X22

| # | VERIFY-2 | Now | Evidence |
|---|---|---|---|
| D13 | preview groups followed first appearance | **fixed** | A file whose first rows lack a required Name, followed by "n/a" and a repeated key, gives "Rating: isn't a whole number (1)", "Code: is also in row 2 (1)", "Name: is blank (2)": value problems first, then rule problems in column order (V5) |
| D14 | link rows not rechecked | **fixed** | Uses → Parts: "Part: “Q-3” matches no row in Parts" and "“Thing” …". After the Parts row Q-3 "Thing" is fixed and added, both Uses rows show "Fits now" with Save (`can_save: true`). Sabotage X14 is caught |
| D15 | a race conflict said "Someone" | **fixed** | 30 edit races between Siraj and Vera: each of the 30 409s names the other person correctly |
| D16 | Rows to fix didn't scale | **fixed, except the export (D28)** | 50,000 waiting rows from one import (upload + review 5.7 s, import 12.3 s). List page 1 0.10–0.13 s and page 500 0.13 s, with 277 → 277 MB. One fix and its recheck: 27 ms. Fill all: 49,998 saved in 13.6 s (277 → 305 → 280 MB). In the browser the tab opens in 235 ms. The export took **433.8 s**. X5 and X6 are caught |
| D17 | the tab showed only 100 rows | **fixed** | Browser: "Rows to fix (160)", "Rows 1–100 of 160", Next, "Rows 101–160 of 160". Fixing and discarding rows on page 2 updates the count ("…of 158"). Agent code read: if a group fix shrinks the list below the current page, the page shows "No rows are waiting." with no pager (not reproduced) |
| D18 | an open editor overwrote another's save | **fixed** | Browser, two people, one real refetch (a reconnect) with focus kept in the cell: Siraj's Enter got "Vera changed this row while you were editing it. Your change wasn't saved.", and the row shows "vera B"; the database has `{"typed": "vera B"}`, by Vera. The builder's test doesn't catch the old bug (X17, D33) |
| D19 | Enter then Tab gave a false conflict | **fixed** | Enter+Tab on row 16 and Enter+click on row 19: each row was added once (version 2), with no conflict alert for it. Two successive own saves on row 22 keep both values (version 3) |
| D20 | export 500 on NUL; "=" became a formula | **fixed** | Above. Numbers from an xlsx are numeric cells (Price 1, 200). A CSV's "12.5" stays text, which is right for a CSV. X13 is caught |
| D21 | an edit-only fixer was offered a no-op Save | **fixed** | Ed (view + edit) fixes a row to be added: `fits_now: true, can_save: false`, and his Save gets 403. Siraj sees `can_save: true` |
| D22 | rough edges | **fixed** | "1 different value"; link targets read "Bulk in Sales", "Catalog in Sales", …; a taken name gives "Purchasing already has a table called Fixes." with `import_into` and `blocked` |
| D23 | docs and duplicated rules | **fixed** | FRAMEWORK-USAGE now lists the CSV binary heuristic, `_text_dates.py` and `links.py`. `KEY_REASONS` is gone. `NAME_LIMIT` and the 50 MB limit each have one source on the server (the web keeps its own 50 MB). The unstorable-character regex remains in two places, one adding its own escape character |
| X22 | Queued with no worker was untested | **fixed** | `test_liveness.py::test_queued_with_no_worker_stays_queued` |

## Slices 5–7 against their scenarios

### Slice 5: into an existing table

`Catalog` (Sales) has 12 rows, P101–P112, with Code as key and Barcode unique.
`prices.xlsx` has 9 rows.
- **Review:**
  - destination Catalog;
  - every column "Maps to …";
  - "Update matching rows" chosen;
  - modes "Add every row", "Update matching rows", "Update matching rows and add the rest";
  - match options Code and Barcode.
- **Previews:**
  - Update: "3 will be updated · 1 unchanged · 5 will go to Rows to fix", with "3 rows will
    be updated. Undo can't restore their old values.". The groups are "Code: matches no row
    in Catalog (2)", "Code: is blank (1)", "Code: is also in row 7 (1)", "Barcode: already
    exists (2)" and "Barcode: is also in row 7 (1)".
  - Update and add: "1 will be added · 1 will be updated · 3 unchanged · 4 will go to Rows to
    fix", button "Import 2 rows" (after the first import).
  - Add: "1 will be added · 8 will go to Rows to fix", with "Code: already exists (6)".
  - Matching on Barcode: "4 will be updated · 1 unchanged · 4 will go to Rows to fix",
    including "Barcode: “BCX” matches no row in Catalog; Code: is blank".
- **After the update import** ("3 updated · 1 unchanged · 5 sent to Rows to fix"):

  | File row | Result |
  |---|---|
  | "p 101 ", 201 | P101 price 201, **Code still "P101"**, history `{"3": ["101","201"]}` only |
  | "p102", equal values | unchanged, version 1, no history |
  | "P-103" | waits, "Code: “P-103” matches no row in Catalog; Barcode: “BC103” already exists". Typing P103 and BC103 → **updated**, P103 price 203 |
  | P104, blank Discount | price 204, **Discount kept 5** |
  | blank Code | waits, "Code: is blank" |
  | P105 twice | the second **shows "Fits now" with no reason** (D26) |
  | P200 | waits, "Code: “P200” matches no row in Catalog" |
  | P106 with BC107 | waits, "Barcode: “BC107” already exists". Typing BC106 in the browser → updated |
- **Mapping and columns** (`notes.xlsx`: code, PRICE, Vendor, Notes):
  - "code" → Code and "PRICE" → Price;
  - Vendor and Notes start as Skip;
  - mapping Vendor → Name and "Add as a new column" for Notes gives "1 updated", with P110
    Name "Renamed", Price 999 and a new Notes column holding "hello".
- **Typed confirmation** (`Bulk`, 1,200 rows):
  - preview "1,200 will be updated", `typed_count` 1200, button "Import 1,200 rows";
  - in the browser, "Type 1200 to import these rows" is shown, and the button is disabled for
    an empty field, "1199" and "1,200", and enabled for "1200";
  - then "1,200 updated".
- **Update rows in Rows to fix:**
  - "A fixed row updates its record" and "A corrected key is matched again" work over the API
    and in the browser.
  - The rows then disappear from the screen. There is no Updated status filter and no
    "to update its record" label (D29).

### Slice 6: history, download, undo, trash

- **Imports tab:**
  - each line has file, who, when (IST in the browser, e.g. "14 Oct 17:59"), counts, status,
    "2 of 5 left to fix", Download file and Undo;
  - the download of `prices.xlsx` is byte-identical;
  - Vic (view) and Ad (view + add) get no Download, and 403 on the file;
  - Ed (edit) gets Download but no Undo;
  - Siraj (admin) gets both.
- **Undo warnings:**
  - Sup40 (40 rows, made by Siraj), after Asha, then Ravi, then Sam updated rows through
    their own imports (V17 Q8): "Asha changed 3 rows since." → "Asha and Ravi changed 5 rows
    since." → "Asha, Ravi and 1 other changed 7 rows since."
  - `prod-add.xlsx` (update and add; one waiting row fixed later; Asha updated one added row
    after): "This removes the 3 rows this import added.", "Asha changed 1 of the 3 added rows
    since.", "2 rows were updated; undo can't restore their old values".
    - After the undo, P-201, P-202 and the fixed P-203 are gone, P-101/P-102 keep 50/51, and
      the line reads "Undone by Siraj, 14 Oct …".
  - Undoing the price import: "5 rows were updated" (3 by the import, 2 through its Rows to
    fix: V16 correct). The first sentence reads "This removes the 0 rows this import added."
    (D33).
- **Links block undo (V14):**
  - Undoing the Parts import gives the warning `refused: "2 rows of Uses link to rows this
    import added."` and POST 409 with the same sentence.
  - With Uses **in the trash**, the same 409 is given, and Parts stays.
  - In the browser the dialog shows "This removes Parts and its 3 rows." with the refusal,
    and **Undo import is disabled**.
  - A trashed table's Rows to fix answer 404.
- **Trash and restore:**
  - Remove table in the browser: the admin Imports page shows "uses.xlsx Uses table removed …".
  - Restore: "Uses is back.", the mark is gone, and its 2 waiting rows are back.
  - V17: Sup40 undone, a new Sup40 made, then the old one restored → `Restored as “Sup40
    (2)”: Purchasing already has a table called Sup40.`.
  - Sam has no Imports link, and `/imports` says "Only an admin can see every import."

### Slice 7: people, rules, size

- **Who can import** (`notes.xlsx` into Catalog, started from Sales):

  | Person | Destination | Modes | Add as a new column | Search "cat" |
  |---|---|---|---|---|
  | Vic (view only) | not offered; new table blocked: "You can't create tables in Sales." | none | — | nothing |
  | Ed (view + edit) | Catalog | update only | not offered | Catalog |
  | Ad (view + add) | Catalog | add only | not offered | Catalog |
  | Asha (creates in Purchasing) | her own tables; `new_table_modules: [Purchasing]` | all three | — | nothing |
- **Rights lost:**
  - With an explicit "Update matching rows", Asha lost Edit while queued behind Vera's
    50,000-row update: "Interrupted", "You can't edit records of Big.".
  - With the mode **left at its default**, the same loss ran as an add (D25).
  - Run again after Asha lost the right to create tables: 409 "You can't create tables in
    Purchasing."; after it was given back: Queued → "10,000 added".
- **Assign and comment (API and browser):**
  - Assignees for Catalog's update rows: Ed, Siraj and Vera (not Ad, who can't edit, and not
    Vic). Assigning to Vic gives "Vic can't fix these rows.", and to Ad "Ad can't fix these
    rows.".
  - In the browser: filter by prices.xlsx, then "Assign the rows from prices.xlsx to…" Vera
    gives "2 rows assigned to Vera". Vera's "Assigned to me" lists rows 6 and 9 with
    "Assigned to Vera".
  - Vic has no inputs and no Discard. His comment shows "Vic 14 Oct 19:10: Vic was here"
    (UTC right after posting, D33). His edit, discard and assign each get 403.
- **Who can fix:** Ad (add only) fixing an update row gets "Fits now", `can_save: false`, and
  403 on Save with "You can't edit records of this table.".
- **The table changed after the preview:**
  - Email was made required after a preview of "4 will be added".
  - The import ended "2 added · 2 sent to Rows to fix" with "2 more rows went to Rows to fix
    because the table changed after the preview".
- **A mapped column is gone:** the builder's test passes. My own attempts hit D24 instead:
  "Code no longer exists in Fixes" and "Pin no no longer exists in Pins", each naming a table
  the person never chose.
- **Someone took the name first (V13, two people starting at once):**
  - The winner gets "5 added".
  - Asha's line: Interrupted, "Purchasing already has a table called Race T.", and no
    "Import into", because she can't view Siraj's new table. That is right by V13.
- **Waiting for another import:**
  - Asha's import behind Vera's showed "Queued" on her line and on the table's Imports tab
    ("asha-small.xlsx Queued", "big-upd2.xlsx Importing 0 of 50,000 imported").
  - Five updates into Big ran one after another, claimed in start order (51 → 55).
- **Changing the table during an import:**
  - Once the import holds the table (from "1,500 of 50,000"), Sam's Add column gets 409 "An
    import into Big is running; try again in a moment." at once, and an undo gets the same
    sentence after 3.08 s.
  - During the job's first seconds, while it reads the file but already shows "Importing 0
    of 50,000", both went through (D30).
- **A large file:** sampled every 0.25 s: "0 of 50,000 imported" (0.2 s) … "1,500" (8.2 s) …
  "50,000 of 50,000 imported" (12.3 s) → Done (13.6 s), "50,000 added".
- **Interrupted and Run again:**
  - The forced failure after row 5,000 of 10,000: Interrupted, "The server stopped during the
    import. Nothing was saved.", no table, no rows to fix. Run again: Queued, then "10,000
    added".
  - After `kill -9` (below), two simultaneous Run again presses made one job, and a third
    press got 403 "You can't run this import again.".
- **V10, with a real import into Big:**
  - A fix sent while the import held the table: 409 "An import into Big is running; try
    again in a moment." after 3.09 s, with `{"typed": "5"}` kept.
  - A fix sent near the end waited and was "added", the "saved as soon as the import lets
    it" half.
  - After the refusal, the row shows "5" beside the old reason (D33).
- **V11:** see D27.

## Hard parts

- **`kill -9` of the imports worker at "15,000 of 50,000 imported"** (new table Kill50k):
  - The counts of tables, columns, rows to fix, added records and `t_*` tables were
    unchanged (25 / 79 / 50,244 / 101,325 / 25), and there was no Kill50k.
  - The first read, 0.5 s later, said "Interrupted", "The server stopped during the import.
    Nothing was saved.", `can_run_again: true`.
  - After I restarted the worker, Run again sat in "Queued" for 46.5 s while the minute sweep
    freed the dead job's lock (as Elysia F32). It then went 0 → 500 → … → 50,000 → Done at
    59.8 s: one table, 50,000 distinct keys, attempt 2, one rerun job.
- **Frozen worker and late commit** (the attempt guard):
  - I sent SIGSTOP to W1 at "10,500 of 50,000" and started W2.
  - The line said "Importing 10,500 of 50,000" until the stall rule fired at +332 s:
    "Interrupted … Nothing was saved."
  - Run again went to W2. At "5,000 of 50,000" of that retry I sent SIGCONT to W1.
  - W1's job ended with "the connection is closed" and Procrastinate's "Job was not found",
    and wrote nothing.
  - The retry finished "50,000 added": one table, exactly 50,000 rows, `attempt 2 | done`.
    There was no late commit, and the retry wasn't knocked over (Loco K22 doesn't happen
    here).
- **Two or more imports into one existing table:** five 50,000-row updates by Siraj and Vera,
  started 0.3 s apart, were claimed in start order at 18:44:14, :20, :30, :40 and :50.
- **Head-of-line blocking:** with those five queued on Big, a one-row import into Catalog
  finished in **0.3 s**. Procrastinate's per-table `lock` keeps a waiting job off the workers.
  - Agent code read: a job waiting for a *linked* table's shared lock does hold a worker, up
    to the 60 s `lock_timeout`, and a timeout is reported as "The server stopped…". This is
    code-read only.
- **Deadlock probe on linked tables:**
  - Setup: LinkP (5 rows plus L-6 and L-7 from a second add import) and OrdersL linking to it.
    Vera then ran a 30,000-row OrdersL import, mostly "L-6".
  - At "1,500 of 30,000", in parallel:
    - the undo of LinkP's L-6/L-7 import → 409 after 3.09 s, "Someone is saving rows of
      LinkP; try again in a moment." (D33 wording);
    - a fix of an OrdersL waiting row to "L-6" → 409 after 3.26 s, "An import into OrdersL is
      running…", edit kept.
  - The import finished "22,500 added · 7,500 sent to Rows to fix". The undo afterwards was
    refused with "22,500 rows of OrdersL link to rows this import added.".
  - `pg_stat_database.deadlocks` stayed 0 for the whole run, and the server log has no 500.
- **K19, 300 edit-against-Save races.** There were three tables of 100 waiting rows each. On
  half the rows, a fixer without the saving right made the row fit first ("Fits now"). Each
  race then started on a thread barrier: Siraj's Save against Vera's fixing edit, at the same
  version.

  | Table | Rows | Outcomes |
  |---|---|---|
  | RaceF (no key) | Fits now (50) | 46 × Save added + edit 409; 4 × edit added + Save 409 |
  | RaceF | plain (50) | 50 × Save 200 "open" (no-op) + edit 409 |
  | RaceK (key) | Fits now (50) | 49 / 1, the same shapes |
  | RaceK | plain (50) | 47 × Save open + edit 409; 3 × edit added + Save 409 |
  | RaceU (update rows) | Fits now (50) | 45 × Save updated + edit 409; 5 × edit updated + Save 409 |
  | RaceU | plain (50) | 47 / 3, the same shapes |

  RaceF and RaceK have 50 and 53 records, equal to their added rows. RaceU has 52 records at
  version 2 for 53 "updated" rows (one fix set a value the record already held, which V16
  counts as updated), and none at version 3. There were no 500s and no deadlocks.

## Findings

Severity: High = wrong or lost data, or a flow a person cannot complete.
Medium = a documented promise not kept, a rights leak, or a flow that leads to
a failure. Low = cosmetic, advisory or test-quality.

### D24 (High): Start decides the destination again, so rows can go to a table nobody previewed

- **Steps** (browser, Siraj; then Vera over the API):
  1. Upload `omega.xlsx` (Omega, Psi, Chi) to Purchasing. The review suggests "The new
     table “Omega” will be in Purchasing.". Next, then Preview: "3 will be added", "Import 3
     rows".
  2. Before Siraj presses Import, Vera creates a table "Greekish" with columns Omega, Psi
     and Chi.
  3. Siraj presses **Import 3 rows**.
- **Actual:**
  - The request body is `{"choices":{},"snapshot":…}`, and the server answers 202.
  - The Done step says "Imported omega.xlsx into Greekish · Done · 3 sent to Rows to fix · 3
    more rows went to Rows to fix because the table changed after the preview".
  - No Omega table exists. The 3 rows wait in **Vera's** table, where any of its fixers can
    add them.
  - With matching types they would have been added to Greekish directly. The API variant
    (Greek → Letters) did the same.
- **Other cases of the same cause:**
  - A suggested *existing* table that stops being the best match: Siraj previewed into Stock,
    Vera made "Pins", and Start answered 409 "Pin no no longer exists in Pins; start a new
    import." That sentence is about a table he never chose, and Pin no exists in Stock.
  - The same happened with "Code no longer exists in Fixes".
- **Why:**
  - The web sends a choice only when the person changes it (`ImportWizard` / `ColumnsStep`
    send `choices`, not the review's resolved defaults).
  - `start.start` calls `prepare()` → `destination.choose(...)` with `kind=None` and
    `table_id=None`, so the destination is re-ranked against the tables as they are now.
  - The snapshot checks only the upload id and `choices_hash(choices)`, which is the same
    `{}`. The previewed destination is never compared.
  - `gone()` then compares the previewed column ids with the newly chosen table, which is
    what produces the wrong sentence.
- **Expected:** the import goes where the preview said. A table that appeared since is the V13
  case for a new table ("Interrupted" with "Import into …"), or a refusal.
- **Not caught by tests:** every test passes explicit `destination`/`table_id` choices or
  clicks the radio.

### D25 (Medium): losing Edit while queued silently turns a kept "Update matching rows" into "Add every row"

- **Steps:** Asha (Editor on Big) previews `asha-small.xlsx`. "Update matching rows" on Code
  is chosen for her, and she doesn't touch it. She starts it while Vera's 50,000-row update
  into Big runs. While hers shows "Queued", her Edit right is removed.
- **Expected:** "Pressing Import is refused only for … a right I no longer have". The job's
  re-check (`_target.rights_problem`) should end it with "You can't edit records of Big.",
  and it does when the mode was chosen explicitly. I checked this: Interrupted, "You can't
  edit records of Big.".
- **Actual:**
  - The import ended **Done**, "1 sent to Rows to fix", with "1 more row went to Rows to fix
    because the table changed after the preview".
  - The row waits as an *add* with "Code: “K-000001” already exists".
- **Why:** `_target.target_for` uses `mode = choices.mode or default`, and the default is
  worked out from the rights at run time. This is Adonis H1, and the same root as D24.
- **Not caught by tests:** `test_the_job_rechecks_rights` covers only a new table. Sabotage
  X2, which removes the existing-table re-check altogether, survives the whole suite.

### D26 (Medium): V15 is broken: a repeated key in an update can apply a hidden second update

- **Steps:** `prices.xlsx` in "Update matching rows" has P105 on sheet rows 7 and 8.
- **Preview:** "Code: “P105” is also in row 7; Barcode: “BC105” is also in row 7". This is
  right.
- **After the import:**
  - Row 8 waits with `problems: []`, an empty reason, "Fits now" and Save.
  - Pressing Save answered "updated". P105 went from Item 5 / 205 to **Item 5b / 305**, the
    second update of one record that V15 exists to stop.
- **Why:** `service._still_repeated` keeps "is also in row <n>" only while row <n> is still
  *open*. In update mode the first row was applied by the import, so it isn't open.
  design.md §9.3 itself says the reason is kept "until its key is changed (V15)".
- **Not caught by tests:** "The same key twice in the file" is asserted on the preview only,
  and the technical test covers add mode.

### D27 (Medium, regression): the losing fix of a V11 race shows "Fits now" with no reason

- **Steps:** a keyed table "V11" with 80 waiting rows (blank keys).
  - 20 rounds of two edits at the same moment: Siraj types "Z-i", Vera types "z-i ".
  - 20 rounds of two Saves at the same moment, on rows an edit-only fixer had made fit as
    "S-i" and "s-i".
- **Expected (V11):** the second "stays waiting with “Ref: “Z-0” already exists”, and the
  typed value is kept". VERIFY-2 saw this 20 times in 20.
- **Actual:**
  - In all 40 rounds the winner was added, and the loser answered 200 `open` with
    `fits_now: true` and `reason: ""`. 40 such rows stay listed that way.
  - Pressing Save on one then answers "Ref: “Z-0” already exists". Nothing is lost, but the
    screen tells the fixer the row is ready to save.
- **Why:** since D16's set-based rework, `service._save` falls back row by row on
  `IntegrityError`. A losing row just `continue`s. `_apply` then stores no problems, and with
  no `Problem` entries the after-commit recheck never visits it.

### D28 (Medium): the export of one large import's rows takes over seven minutes

- `GET /api/tables/4/rows-to-fix/export` for 50,000 waiting rows answered 200 after
  **433.8 s**, a 1.37 MB file, in one request. Behind any usual 30–60 s proxy timeout, a
  person couldn't get these rows out at all.
- **Why:** `export._append` calls `sheet[sheet.max_row]` after every row. In openpyxl's
  normal mode `max_row` scans the sheet, so the export is quadratic. Writing with
  `write_only=True` and `WriteOnlyCell(data_type="s")`, or tracking the row number, would fix
  it.
- `test_scale` (20,000 rows) times the list and Fill all, not the export.

### D29 (Medium): Rows to fix never shows Updated, or what a row will do

- **Spec:** "showing every waiting row … what it will do when fixed, and its status: open,
  added, updated or discarded".
- **Actual:**
  - The status filter offers Open, Added and Discarded only. Rows fixed as updates (2 in
    Catalog, 53 in RaceU) can't be found on the screen; `?status=updated` works over the API.
  - `WaitingRowView` shows "Added" for any row that isn't open or discarded.
  - `action_label` ("to be added" / "to update its record") is never rendered.
- **Not caught by tests:** "A row waits with its problems" checks `action_label` over the API.

### D30 (Low): while the job reads the file, the table can be changed and undone

- `_claim` sets the line to "Importing" (shown as "0 of 50,000 imported") before `_work`
  parses the file, about 8 s for 50,000 rows. The table's import lock comes only after that.
- In that window, Sam's Add column (200) and an undo of an earlier import into Big (200,
  which discarded its 50 waiting rows) both went through.
- The plan is made after the lock against the table as it then is, so the data stayed
  consistent; but "while an import runs, changing that table's columns or undoing an import
  into it is refused" isn't kept for those seconds.

### D31 (Low): record updates carry no version check

- Two update rows (from two imports) for the same record D-5, fixed at the same moment, ten
  times. Both answered "updated" each time, and the last writer's value stays.
- The record's history records the same "before" twice (`["5","100"]` and `["5","101"]`, then
  `["101","103"]` and `["101","102"]`, …), with 10 repeated history version numbers.
- **Why:** `_runtime_sql` updates `WHERE id = %s` and `records._save_updates` reads the stored
  row without `FOR UPDATE`, while Rows to fix holds the table lock only shared. Design §8.3
  says `WHERE id = %s AND version = %s`.

### D32 (Low): rough edges

- **After a V10 refusal** the row shows the kept "5" beside the old "Qty: “x” isn't a whole
  number", with no "Fits now", until it is sent again.
- **Undo of an update-only import** reads "This removes the 0 rows this import added.".
- **Undo while an import into a linking table runs** says "Someone is saving rows of LinkP; try
  again in a moment.". V16 allows "An import linking to LinkP is running; try again in a
  moment." here, and nobody was saving LinkP rows.
- **A new comment's time** is UTC ("13:40") until the list refetches (IST "19:10"). The row's
  own requests (`post()` in `RowsToFix.tsx`) use a plain `fetch` without `X-Time-Zone`. Code
  read: the same requests read typed text in columns the import didn't fill with the profile
  settings, not the browser's.
- **A group fix on update rows** reports `{"saved": 0}`: Round all 3 updated 3 rows (code read
  by the agent: `saved` counts `ADDED` only).
- **After `kill -9`**, Run again waits about a minute in Queued (Elysia F32).
- **History lines of a table restored as "Sup40 (2)"** show the new name. That is reasonable.

### D33 (Low, tests): what the suite doesn't pin

- **Five sabotages survive** (below):
  - X2: the job's run-time rights re-check, for existing tables;
  - X3: V7, an update rewriting the key's stored spelling;
  - X10: V13's view right on "Import into";
  - X15: V16's exclusion of added records, a narrow case;
  - X17: D18's client fix.

  I confirmed X3 and X17 as real defects by hand. With X3 the stored Code became "p 107".
  With X17 Siraj's Enter silently replaced Vera's "vera B" with "mine B".
- **The item 23 browser test** (`slice-4 … a save made while I edit refuses mine`) passes with
  the old bug back. It never makes a refetch happen under the open editor.
- **Partial scenarios** (agent map, spot-checked):
  - seven update-mode reasons are asserted on the preview only, never after an import;
  - "with Save" (`can_save`) isn't asserted in "A row that starts to fit";
  - "Waiting for another import" never asserts "<n> of <total> imported". Its in-process
    worker runs one job at a time, so "Queued" can't fail;
  - "Closing the browser" logs out before the job starts;
  - "Someone took the name first" asserts the import's own page, not a history line;
  - "Letter case and spaces in a key" never really updates the record (the row is
    unchanged).
- **Faked running imports.** "An import is running" is faked by holding the advisory lock in
  three tests. No test has a real import hold it.

## Sabotage (one at a time, full `pytest` (487 tests) in four worktrees, restored with `git checkout`, tree clean after each)

| # | Change | Caught by |
|---|---|---|
| X1 | Attempt guard: the final `Import` write ignores `attempt` and `status` | `test_the_final_write_checks_the_attempt` |
| X2 | The job's run-time rights re-check skipped (existing table) | **not caught** (D25, D33) |
| X3 | V7: an update writes the match column, so the stored spelling changes | **not caught**. By hand: "p 107 " stored as "p 107" |
| X4 | V14: links from trashed tables ignored by undo | `test_links_from_a_trashed_table_refuse_the_undo` |
| X5 | D16/D17: Rows to fix not paged on the server | `test_twenty_thousand_waiting_rows` |
| X6 | D16: each listed row loads its import again (`select_related("source")`) | `test_twenty_thousand_waiting_rows` |
| X7 | Typed confirmation not checked on the server | `test_a_large_update_needs_typing` |
| X8 | V17: restore onto a taken name doesn't become "<name> (2)" | `test_restoring_onto_a_taken_name` |
| X9 | Item 27: Run again into an existing table doesn't re-check rights | `test_run_again_rechecks_rights_into_an_existing_table` |
| X10 | V13: "Import into" offered to someone who can't view the table | **not caught** |
| X11 | Undo leaves the import's waiting rows open | `test_rows_from_rows_to_fix` |
| X12 | Assign: rows assignable without the rows' action right | `test_assignees_hold_every_right_the_rows_need` |
| X13 | D20: export text starting with "=" written as a formula | `test_the_export_writes_values_safely` |
| X14 | D14: link rows in other tables not rechecked | `test_link_rows_are_rechecked` |
| X15 | V16: undo's updated count includes the import's added records | **not caught** (it changes behaviour only when the same import's Rows to fix updates a record that import added) |
| X16 | A blank cell in an update overwrites the stored value | `test_a_blank_cell_keeps_the_value` |
| X17 | D18: the open editor sends the refetched version (`newest.version`), through `e2e/slice-4.spec.ts` | **not caught** (4 passed). By hand, with the reconnect probe: Vera's save silently overwritten |

**12 of 17 caught**, each by a test named for the rule I broke. The holes are:
- two rights rules (X2, X10);
- V7's spelling (X3);
- a narrow V16 case (X15);
- D18's client fix (X17), which is the High of VERIFY-2.

The pytest runs took 247–277 s each with four at once. X17's browser run took 31 s.

## Scenario coverage

`python3 scripts/trace.py` reports 195 scenarios, **191 with a test**, 1 n/a, 174 technical
tests, and tasks 1.1–7.2 done. The four without a test are the three Automations scenarios
(7.3 waits for automations, Q23/V21) and ".xls, where .xls is read" (refused under V17,
marked n/a).

The helper agent graded every slice 5–7 scenario (82) against its mapped tests: **67 FULL,
15 PARTIAL, 0 NONE**. I read these myself, and the THEN wording matches the spec exactly:

| Scenario | Test asserts |
|---|---|
| Others have edited added rows | "Sam changed 1 of the 2 added rows since." (but not "I can still confirm") |
| Three or more people edited the rows | "Sam, Asha and 1 other changed 7 rows since." |
| The table changed after the preview | "10 will be added", "8 added · 2 sent to Rows to fix", "2 more rows went to Rows to fix because the table changed after the preview" |
| Someone took the name first | ("Interrupted", "Purchasing already has a table called Suppliers.") and `import_into` (on the import's own page) |
| Waiting for another import | `seen[0] == "Queued"`, "Importing" in seen, claimed in order (no "<n> of <total>") |
| Rows left from one import | "4 of 18 left to fix" |
| Editing isn't enough to add | ("open", False, "3"), and discard works |
| A row that starts to fit | ("open", True, "") and not saved until Save (no `can_save`) |
| Unchanged rows | "7 will be updated · 3 unchanged" |
| A large update needs typing | the refusal sentence and the typed start |
| A line from an earlier year | "Undone by Siraj, 1 Oct 2025 10:42" |
| Undo added rows | "8 rows were updated; undo can't restore their old values" |
| Other rows link to a table the import created | "3 rows of Orders link to rows this import added." and the table not trashed |
| A large file | "10,000 of 50,000 imported", 50,000 added |
| Someone else changed the row | "Asha changed this row while you were editing it. Your change wasn't saved." with the row as it is now |

The PARTIALs are listed in D33. **No test covers D24, D26's update case, D27's race, D28's
export time or D29's screen.**

## Commands and timings (fresh clone)

| Step | Command | Result | Time |
|---|---|---|---|
| clone | `git clone … && git checkout b48fb73` | clean; spec = 2c1d679 | <1 s |
| env | `cp …/secrets/fb2-django.env server/.env`; sed `DB_DATABASE` and the `DATABASE_URL` database to `fb2_django_t_v3chk` (checked by key match, never printed) | ok | — |
| dev database | `CREATE DATABASE fb2_django_t_v3chk` via the `postgres` maintenance database | ok | <1 s |
| server | `uv sync && manage.py migrate && manage.py seed` | 4 users, 2 modules | 8 s |
| web | `pnpm install --frozen-lockfile && pnpm exec playwright install chromium` | ok (caches warm) | 3 s |
| spec CLI | `npm ci` | ok | 2 s |
| all checks | `./scripts/check.sh` | openspec 1 passed; trace OK (195, 191 with a test, 1 n/a); no missing migration; **487 passed** (233 s); API client up to date; tsc clean; **27 passed** Playwright (1.7 min); "all checks passed" | **357 s** (README: about six minutes) |
| run | `runserver 127.0.0.1:5491 --noreload`; `procrastinate worker --concurrency 4 --queues imports`; `procrastinate worker --queues maintenance`; `vite --port 5492` | up in about 5 s | — |
| 50,000 waiting rows | upload + review / import | "50,000 sent to Rows to fix" | 5.7 s / 12.3 s |
| Rows to fix list, 50,000 | page 1 ×3, page 500 | 277 → 277 MB | 0.10–0.13 s |
| fix + recheck, 50,000 | one edit | row 50,001 "already exists" | 27 ms |
| Fill all, 50,000 | one request | 49,998 saved | 13.6 s |
| export, 50,000 | one request | 200, 1.37 MB | **433.8 s** |
| 50,000-row new table | upload + review / import | "50,000 added" | 10.1 s / 13.6 s |
| 50,000-row updates | five in a row into Big | in start order | 44 s total |
| `kill -9` recovery | worker restarted, Run again | Queued 46.5 s, Done | 59.8 s |
| frozen worker | SIGSTOP → Interrupted | stall rule | 332 s |
| K19 | 300 races | see Hard parts | about 2 min |
| sabotage | 16 × full pytest, 4 at once; X17 through slice 4 e2e | see Sabotage | 247–277 s each; 31 s |
| git | `git status --porcelain` after every sabotage | clean | — |

## Code quality (codebase-design vocabulary)

**Score: 7.5 / 10.** The deepening VERIFY-2 asked for happened. What holds the score down is a
seam between the review and Start (D24 and D25) and the mixing inside the Rows to fix service.

- **One row-save path: yes, now with updates and removes.**
  - `records.save_rows` handles inserts and updates, and `remove_rows` deletes, all through
    `_runtime_sql`.
  - The callers are the job's batches, Rows to fix and undo. Nothing else writes `t_<id>`;
    `links.py` reads with its own id-only SQL.
  - The gap is the update itself: no version predicate and no row lock (D31), against design
    §8.3.
- **One rule checker, mostly.**
  - `records.TableRules.check` is action-aware and shared by the preview, the job (through
    one `_plan.plan`) and Rows to fix.
  - `keys.normalise_key` is the single key rule, stored in `k_<id>` behind unique indexes.
  - Update matching and "matches no row in" are written twice (`_check.py`, `service._match`).
  - V15's wait rule lives only in Rows to fix, and it is wrong for updates (D26).
- **The job is the strongest module.**
  - Claim, progress and final write are all conditioned on `attempt` and `status`, the final
    write inside the data transaction.
  - There is a run lock, a minute sweep and a stall rule.
  - Procrastinate's per-table `lock` gives start order and no head-of-line blocking within a
    table.
  - It survived `kill -9`, SIGSTOP with a thaw mid-retry, and five queued imports, better than
    Loco (K22) and Adonis (H8) did at this point.
  - Its weak spot is the reading phase before the lock (D30).
- **The review/Start seam is shallow in the wrong place.**
  - The review resolves the defaults (destination, table, mode, match column) and shows
    them, but they aren't part of what Start receives or what the snapshot signs.
  - `prepare()` resolves them again from the live tables and rights, so the preview and the
    import can disagree (D24, D25).
  - The fix belongs in this one seam: the snapshot should carry the resolved choices.
- **The Rows to fix service is deep but wide.**
  - `service.py` grew from 503 to 745 lines. It mixes rights, the per-import reading context,
    checking, hand-written `UPDATE … FROM unnest` persistence, the IntegrityError fallback
    (where D27 lives), locking, group fixes (still editing `Column.options`/`type` directly),
    rechecks, presentation, assign and comments.
  - The cost model is now right: paged, index-driven counts, 500-row set-based batches.
  - Reason text still drives behaviour in places: `code_of` prefix matching, and
    `int(p["reason"].rsplit(" ", 1)[1])` to recover the row number in V15.
  - The export is the one part left quadratic (D28).
- **The client** keeps the editor's base version (D18 fixed) and clears the draft before
  posting (D19 fixed). But:
  - the row's own requests bypass the typed API client, and with it the time-zone header
    (D32);
  - the screen drops the action and the Updated status (D29);
  - the one browser test for item 23 can't fail (X17).
- **Duplicated rules and sentences:**
  - "An import into <table> is running; try again in a moment." is written three times;
  - "…no longer exists in …; start a new import." three times;
  - "You can't fix rows of this table." three times;
  - the mode → right mapping four times (`_target`, `can_save`, the verb sentence, `_needs`);
  - "ran it / owner / admin" three times.

  `start.py` picks the HTTP status by `reason.startswith("You can't")`.
- **SQL only from ids: yes.** It uses `int()` plus `sql.Identifier` for `t_`, `c_` and `k_`,
  and binds every value.
- **Compared with the others:**
  - **Elysia (8).** It ended with one `prepare()` shared by plan and job and one
    `inTableTransaction`. Django has the same shape and a stronger job (the attempt guard and
    liveness are the best of the four). It falls short on the review/Start seam and on the
    tests that let five sabotages through.
  - **AdonisJS (8).** It fixed its H1 (rights silently changing the plan) by VERIFY-4.
    Django has the same defect, worse in the destination form (D24).
  - **Loco (7.5).** Django is cleaner on the job and on transaction discipline in Rows to fix
    (K19-type races are fine here: 300 of 300). It is comparable in Rows to fix size and
    mixing. 7.5 puts it level with Loco: stronger engine, weaker seam at Start.
- **V18, the Codex rounds on slice 1.**
  - progress.md records 22 committed rounds plus a 23rd, about 2 h 20 min (12:58–15:21 on 13
    Oct), and about 2,070 added lines across 46 files, mostly tests.
  - **What they contributed** was hardening of slice 1 that the other builds didn't get
    (V19 Q12–Q16):
    - General's scientific-notation thresholds;
    - daylight-saving gaps;
    - limits on cells, columns, uncompressed size and text;
    - damaged workbooks, header rows beyond the kept rows, and 29 Feb 1900;
    - an exponent-width and an OverflowError fix.

    No slice 1 behaviour failed in any of my three checkpoints.
  - **What they cost:** that time, and a slice-1 test suite larger than the behaviour needed.
    They didn't touch the classes of defect that decided this checkpoint: concurrency
    (D27, D31), defaults resolved at Start (D24, D25), and client state (D18, D29).
  - Turning them off after slice 1 was the right call. The verifiers found what mattered.

## The verifier's own notes

- **Connections.** I connected only to `fb2_django_t_v3chk`, the test databases my runs made,
  and the `postgres` maintenance database. I never connected to `fb2_django`.
- **Sabotage on the live app.** To confirm X3 and X17 were real, I applied each to my own
  clone, restarted my own worker (or let Vite hot-reload), ran one probe and restored it with
  `git checkout`. The tree was clean after each. X3 left Catalog's P107 stored as "p 107" in my
  database, which is evidence, and that database has since been dropped.
- **One script of mine hung** on an interactive `manage.py shell -c ''`. I stopped it and its
  child by PID (6821, 6848) and reran the steps.
- **Not installed:** nothing from PyPI or npm. openpyxl came from the clone's venv, and
  Playwright from its `web/node_modules`. The worktrees' `uv sync` and `pnpm install` used the
  local caches.
- **Time zones.** My API client sends no `X-Time-Zone` header, so its history times are UTC.
  In the browser they are IST, which is correct.

## Cleanup

- Stopped my Django (1388), imports workers (1392 killed by the test, 11563, 33849, 33886,
  33981; W2 12266), maintenance worker (1395) and Vite (1398) by PID. Ports 5491 and 5492 are
  free.
- Dropped `fb2_django_t_v3chk` and the test databases of my clone and four worktrees. Only
  `fb2_django` remains.
- Removed the four sabotage worktrees, then the whole scratch folder: the clone (with its
  `.env` copy), the password file, the generated files, scripts, logs and screenshots.
- The builder's checkout (clean, at b48fb73) and `fb2_django` were not touched.
