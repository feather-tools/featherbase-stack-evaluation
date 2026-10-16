# Verification 2: v2-django, checkpoint 2 (slices 2–4 and the D1–D12 fixes)

Checked: `featherbase-stack-implementations/v2-django`, commit **8821b10**, cloned
fresh into a scratch folder. I never wrote to the builder's checkout and never
connected to `fb2_django`.
- **Database:** my own `fb2_django_t_v2chk`, made with the fb2_django login.
  The env file was copied with `cp` and only `DB_DATABASE` and the database in
  `DATABASE_URL` were changed by sed, checked by key match, never printed.
  Every psql call went through a wrapper that refuses any database outside
  `fb2_django_t_*` and masks the password.
- **Spec:** the clone's `openspec/` (tasks.md sections 2–4).
- **Context:** VERIFY-1 (D1–D12), the Django design review (items 1–29 and its
  prior-failure table), decisions V1–V20, the Loco, Elysia and AdonisJS
  checkpoint-2 reports, design.md, FRAMEWORK-USAGE.md, README, docs/progress.md
  and docs/spec-questions.md.
- **Stack:** Django 6.1.2, Django Ninja 1.7.1, Procrastinate 3.10.0, Python
  3.14.8 with uv 0.11.2, Postgres 17.9, Node 24.12.
- **Date:** 2026-10-14, 11:20–12:50 IST.

**Method.**
- **Setup.** I followed the README from scratch. I gave every seeded user a
  generated password and made four users of my own the same way: Vera (admin),
  Ed (can create tables in Purchasing; on chosen tables view + edit only), Fay
  (view + add + edit, no column changes) and Vic (view only).
- **Processes.** Django (`runserver`, port 5391), the imports worker
  (concurrency 4), the maintenance worker and Vite (port 5392), each started
  directly from the venv so I could kill or freeze the worker by its own PID.
- **Browser.** My own Playwright script in Chromium: real `click()`, `fill()`,
  `press()`, uploads through the file input, downloads, two contexts for two
  people. Screenshots stayed in the scratch folder.
- **Files.** Every workbook came from openpyxl, not the builder's
  `tests/make_file.py`. Formula cells with a saved value were patched into the
  sheet XML. A real BIFF `.xls` came from xlwt and an encrypted `.xlsx` from
  msoffcrypto-tool (both already dev dependencies of the clone). CSVs were
  written byte by byte in six encodings and separators.
- **Stored values** read with psql against my own database.
- **Sabotage:** 31 one-at-a-time changes in four git worktrees of my clone
  (each its own test database, because the name hashes the checkout path),
  each through the full `uv run pytest`, restored with `git checkout`.
- **Hard parts:** `kill -9` and SIGSTOP of a real worker partway through a
  50,000-row import; 600 edit-against-Save races; V10 with the table's import
  lock held from psql; V11 races; 50,000 waiting rows.

## Verdict: NOT YET

The parts the other builds failed are right here, and I checked them hard:
- **K12, held values.** A 3.5 formatted `0` (shown 4), ₹12.345, a `#N/A` error
  cell and a formula with no saved value all wait with their real reasons
  straight after the import. Fill all on another column, an edit of another
  cell and Save (API and browser) leave them waiting. The database still holds
  `["number", 3.5, "0"]`, `12.345`, `["error", "#N/A"]` and
  `["formula_without_value", "=B5*2"]`. Only Round all changes them, by
  choice, with "rounded 3.5 to 4" and "rounded 12.345 to 12.35" in history.
- **K15, links.** A new table's Link column stores `link_to`, is created as
  `REFERENCES t_8(id) ON DELETE RESTRICT`, and stores the matched ids (key
  first, then display ignoring case and spaces, never the record id). A
  delete of a linked record is refused by Postgres. Typing "P-002" or "spring"
  into a waiting link cell stores ids 2 and 6.
- **K19, edit against Save.** 600 races (keyless and keyed tables, half the
  rows already "Fits now") gave exactly one record per added row (221 and 228
  records for 221 and 228 added rows), no duplicates and no 500s.
- **K14/K26.** On a table with 50,000 waiting rows, fixing a row with a
  repeated key took 73 ms, including the after-commit recheck that turned row
  50,001 into "Code: “B-000001” already exists".
- **V10, V11, D1–D12.** V10 answered after 3.3 s with the sentence and kept the
  edit; V11 gave 20 of 20 correct outcomes. Every D finding is fixed, including
  a real `kill -9` and SIGSTOP of the worker followed by a queued import that
  runs and a working Run again.
- **Slices 2–4 in the browser.** Every value type, every override, the messy
  file, the refusals, and every group fix, discard, filter and export behave as
  the scenarios say, with exact stored values.
- **Tests.** `./scripts/check.sh` is green as claimed (383 pytest, 15
  Playwright, trace 111 of 195). Every slice 2–4 scenario has a test asserting
  its THEN with exact wording. The sabotage results are below.

Two High findings keep it from ACCEPT:
- **D16 (High): Rows to fix doesn't scale with one large import.** The list
  loads every open row with its import joined, so the import's 50,000-entry
  `preview_fix_rows` is decoded once per waiting row. 4,000 waiting rows list
  in 1.7 s, 8,000 in 6.2 s with +1 GB of server memory that is never given
  back, and 50,000 never answered (killed after 10 minutes at 4.4 GB). The app
  itself offers "Create the table and send 50,000 rows to Rows to fix".
  Fill all is one request at about 12.6 ms a row (8,000 rows: 100.6 s).
- **D18 (High): an open editor silently overwrites someone else's change.**
  When the list refetches while I have a cell open, my editor adopts the new
  version under my draft. My Enter then saves over Vera's edit of the same
  cell with no message (her "vera B" became my "mine B"). Without a refetch
  the same edit is correctly refused. This is design review item 23 (K29,
  Elysia F36).

Medium findings, to fix with them:
- **D14:** waiting link rows aren't rechecked when the linked table gains the
  record they name.
- **D17:** the Rows to fix tab shows only the first 100 rows, with no paging.
- **D19:** Enter followed by Tab shows a false conflict naming yourself.
- **D20:** the export answers 500 for any waiting row holding a NUL, and writes
  text starting with "=" as a live formula.

The rest are Low.

## Status of D1–D12

| # | Checkpoint 1 | Now | Evidence |
|---|---|---|---|
| D1 | rows that don't fit reported as sent to Rows to fix, but lost | **fixed** (interim block f2ddc5b, then Rows to fix 3d0538d) | "8 added · 4 sent to Rows to fix"; the 4 rows are in `rows_to_fix_rowtofix` with every file cell held; the import line links to them |
| D2 | a dead job's lock kept later imports Queued for good | **fixed** | `kill -9` of the worker at 11,500 of 50,000. Straight after: no `Crash` table, no `t_*`, 0 waiting rows, 0 added records. The line read "The server stopped during the import. Nothing was saved." with Run again. A second "Crash" import, queued with no worker, read Queued. I restarted the worker: the sweep finished job 4 as `failed` (log "its worker stopped; job 4 finished as failed") and the queued import was done ("10 added") 67 s later. Run again on the crashed line queued once (a second press: 403 "You can't run this import again.") and ended "Purchasing already has a table called Crash.", correct now that the name is taken |
| D3 | .xls got the wrong refusal | **fixed** | xlwt `.xls`: "suppliers.xls is in the old Excel format. Open it in Excel, save it as .xlsx, and upload that." (API and browser); msoffcrypto `.xlsx`: "This workbook is password-protected. Remove the password in Excel and upload it again." |
| D4 | leading-zero codes suggested as Whole number | **fixed** | 41 formatted `00000` and the text "00001" are both suggested Text, samples `00041`, `00001`; stored `00041` |
| D5 | CSV promised, not read | **fixed** | UTF-8, UTF-8 BOM, UTF-16, Windows-1252 (with an undefined 0x81 byte), semicolon and tab files all give the same columns, "Café 1", `00041`, quoted commas, doubled quotes and a line break in a quoted cell |
| D6 | a frozen worker showed Importing for good | **fixed** | SIGSTOP at 11,000 of 50,000 (11:30:53). The line stayed "Importing — 11,000 of 50,000" until +300 s and was Interrupted at +330 s (stall rule 300 s, sweep each minute). After SIGCONT: no "Freeze" table, no waiting rows; the worker logged `AdminShutdown` and went on serving. Run again: "49,500 added · 500 sent to Rows to fix" in 13.8 s, attempt 2 |
| D7 | docs described absent code | **fixed** for the listed items | `records.on_saved`, the maintenance queue, the hourly upload cleanup, the DDL retry and `lock_import_exclusive` (link targets) are all in the code. New omissions: D23 |
| D8 | tests that couldn't fail | **fixed** | VERIFY-1's uncaught S4, S7, S12, S25, S28 and E2, re-run as X24–X29: see Sabotage |
| D9 | wizard led people without the right to a refusal at the end | **fixed** | Sam's Home has no Import links; `/api/modules` gives Asha `can_create_tables` only for Purchasing; Asha starting from Sales gets Purchasing, `new_table_modules: [Purchasing]`, no block |
| D10 | taken name found only by the job; the typed spelling | **fixed**, one rough edge (D22) | the destination step shows "Purchasing already has a table called Crash." for "crash " (the existing spelling) with "Import into Crash"; Import is disabled. Next stays enabled |
| D11 | catch-alls hid bugs | **fixed** | `read_xlsx` catches only file-format errors; `ExcelFormat.of` logs `log.exception(...)` before falling back to General |
| D12 | percent, currency, line breaks, `[h]:mm` | **fixed** | `0.0%` cells → Percent "Percent cells", "1 decimal place, as most cells show", stored 12.5; ₹ cells → Currency "₹, as most cells show"; a line break → Long text "Long or multi-line values" |

## Findings

Severity: High = wrong or lost data, or a flow a person cannot complete.
Medium = a documented promise not kept, a rights leak, or a flow that leads to
a failure. Low = cosmetic, advisory or test-quality.

### D16 (High): Rows to fix can't be opened for a large import, and group fixes take minutes

- **Steps:**
  - Import `wait50k.xlsx` (49,999 rows with a blank required Name, then one row
    repeating row 2's key) into a new table. The preview offers it: "No rows
    would be added" isn't shown because one row fits, and the import itself
    takes 8 s.
  - Open its Rows to fix (`GET /api/tables/<id>/rows-to-fix`), as the tab does.
- **Actual:**
  - No answer after 600 s; Django had grown to 4.4 GB, and I stopped it.
  - The same request on tables made by one import each:

    | Waiting rows | List, page 1 | Django memory |
    |---|---|---|
    | 500 (of a 50,000-row import) | 0.23 s | — |
    | 1,000 | 0.21 s | 119 → 147 MB |
    | 2,000 | 0.52 s | 147 → 242 MB |
    | 4,000 | 1.69 s | 243 → 583 MB |
    | 8,000 | 6.18 s | 595 → 1,634 MB |

    The memory stays taken after each request.
  - The export of 8,000 rows took 6.3 s. Fill all over 8,000 rows took
    **100.6 s in one request** (12.6 ms a row); Fill selected for 100 rows of
    the 50,000-row table took 1.6 s. Fill all over 50,000 would run for over
    10 minutes.
- **Why:**
  - `service.filtered()` uses `select_related("source", "updated_by")`, and
    `listing()` calls it twice, the second time for every open row (for the
    filters, the counts and the offers). Each `RowToFix` then carries its own
    decoded `Import`, including `preview_fix_rows`, the list of every previewed
    row number (50,000 integers here). That is 50,000 × 50,000 integers.
    `export.export` and `_locked_open_row` (per row of a group fix) do the same.
  - `group_fix` runs one transaction, one recheck and one save per row, inside
    the request.
- **Expected:** design review item 22, "Page the list on the server", and a
  list whose cost doesn't grow with the square of one import's size. 50,000
  rows is the spec's import limit, and a wrong column type sends all of them
  here.
- **Not caught by tests:** no test lists more than a few dozen waiting rows.

### D18 (High): A refetch under an open editor defeats the version check

- **Steps:** two browsers, Siraj and Vera, on the same Rows to fix.
  1. Siraj types "mine B" into Notes of row 26 and doesn't press Enter yet.
  2. Vera types "vera B" into the same cell and presses Enter (saved).
  3. Siraj fixes another row (any action that refetches the list; so does
     focusing the window, TanStack Query's default).
  4. Siraj presses Enter on his open Notes cell.
- **Expected:** design review item 23 ("A refetch never replaces an open
  editor's row") and the spec's "When someone else saved the row while I was
  editing it, my save is refused and the row is shown as it is now."
- **Actual:**
  - After step 3, Siraj's cell still shows his draft "mine B", but the row
    under it now carries Vera's version.
  - Step 4 saves with no message. The database holds `{"typed": "mine B"}`,
    version 5, `updated_by` siraj. Vera's change is gone, and nobody was told.
  - Without step 3, the same sequence is refused correctly: "Vera changed
    this row while you were editing it. Your change wasn't saved."
- **Why:** `WaitingRowView` keeps drafts per cell but sends
  `version: current.version`, where `current` is whichever of its own row and
  the refetched row has the higher version. A refetch therefore hands the open
  editor the newer version. The editor should keep the version it started
  editing from.
- **Not caught by tests:** item 23's browser test (editor open, another
  session saves, refetch, then Enter) doesn't exist. The slice 4 e2e test is a
  single-user Try it.

### D14 (Medium): Waiting link rows aren't rechecked when the linked record appears

- **Steps:**
  - Import `parts.xlsx` (key Code) as Parts: Q-3 waits with Price "n/a".
  - Import `uses.xlsx` as Uses, with Part → Link to Parts: "Q-3" and "Thing"
    wait with "matches no row in Parts".
  - Fix Parts' row (Price 3): Q-3 "Thing" is added to Parts.
- **Expected:** "Waiting rows are also checked again after any save into the
  table that involves the same key, unique or linked value"; this is the rule
  behind slice 5's "A row that starts to fit".
- **Actual:** both Uses rows still say "Part: “Q-3” matches no row in Parts",
  with no "Fits now", though Q-3 exists. Editing any cell of the row would
  re-check it; nothing tells the person to.
- **Why:**
  - `records.save_rows` reports only key and unique values as touched, for the
    table it saved into.
  - `recheck_touched` looks only for "is also in row" and "already exists".
  - `KEY_REASONS`, which includes "matches no row in", is defined in
    `service.py` and never used; `recheck_touched`'s docstring claims link
    problems are covered.
- The spec scenario is task 5.5, but the save hook and the problem index are
  slice 4 code, and the list misleads today.

### D17 (Medium): The Rows to fix tab shows only its first 100 rows

- **Steps:** open "Freeze" (500 waiting rows) in the browser.
- **Actual:** the tab reads "Rows to fix (500)" and the table has 100 rows.
  There is no paging control, and the problem and import filters are paged the
  same way. Rows 101–500 can't be fixed by hand or discarded in the UI; only
  group fixes and the export reach them.
- **Why:** `listing()` pages by 100 (`page` is in the API), but
  `RowsToFix.tsx` never sends `page` and ignores `total`.

### D19 (Medium): Enter then Tab shows a false conflict naming yourself

- **Steps:** in a waiting row, type 99 into Quantity, press Enter and then Tab
  straight away (or click elsewhere before the reply comes).
- **Actual:** "Siraj changed this row while you were editing it. Your change
  wasn't saved." The change *was* saved, by the Enter. The blur sent the same
  draft again with the old version.
- **Why:** `commit` runs on both Enter and blur, and the draft is cleared only
  when the reply arrives.
- Two successive own saves (Enter, then another cell, then Enter) are fine;
  this is item 23's other half (K29).

### D20 (Medium): The export fails on a NUL and turns "=" text into formulas

- **A NUL makes the whole export answer 500.** Import `nul.csv`: the row with
  "x\0y" waits, rightly, with "has a character that can't be stored". The
  table's export then answers 500 (`openpyxl IllegalCharacterError` in
  `export.py`). The value's own Rows to fix is the only place it can be fixed,
  and its export is the one way out of the app. Design review item 18 asked
  for NUL to be reversed "on export and display".
- **Text starting with "=" becomes a live formula.**
  - A waiting row from a CSV with the text "=1+2" exports as `<f>1+2</f>`, so
    Excel shows 3.
  - The K12 row's no-value formula exports as `<f>B5*2</f>` in cell G3, where
    it now points at the export's own cells.
  - A cell from an uploaded file can become an active `HYPERLINK` (formula
    injection).
  - openpyxl treats any string starting with "=" as a formula. Write such
    values as text (`cell.data_type = "s"`).
- **Also (Low):** every value is exported as a text cell ("1", "25"), so Excel
  marks the numbers as stored as text (Loco K18).

### D13 (Low): Preview groups follow first appearance, not the spec's order

- **Spec:** "A row's value problems come before its table-rule problems …
  each in column order, and the preview's groups follow the same order" (V5).
- **Actual:**
  - `to-fix.xlsx`: "Supplier name: is blank (3)" is listed first, before
    "Rating: isn't a whole number (3)" and "Quantity: has decimals (3)".
  - `every-type.xlsx`: "NoVal… (24), Err… (2), Amount… (1)", which is column
    11, 12, then 4.
- **Why:** `_preview.preview` orders groups by the first row in which each
  appears. Per row, the order is right.

### D15 (Low): Under a race the conflict message says "Someone"

- In the K19 race, the losing edit of a plain row read "Someone changed this
  row while you were editing it." Siraj had just saved it. Sequentially the
  same case reads "Siraj changed this row…".
- **Why:** `_locked_open_row` uses `select_for_update(of=("self",))` with
  `select_related("updated_by")`. When the lock wait ends, Postgres re-checks
  the locked row but keeps the user row it joined before the wait, which was
  none. Read `updated_by` after the lock.

### D21 (Low): An edit-only fixer is offered a Save that does nothing

- Ed (view + edit) fixes a row to be added: it becomes "Fits now" with
  **Save**. Pressing it changes nothing and shows nothing.
- The spec says Save "isn't offered to her" ("Editing isn't enough to add").
  The scenario is task 7.1, but the UI shows Save on `fits_now` without
  `can_save`.

### D22 (Low): Rough edges

- **Plural:** a choice column with one value reads "1 different values".
- **The held value is never visible.** A 3.5 formatted `0` waits as "Qty: “4”
  has decimals", and hovering shows "In the file: 4". Nothing on the screen
  shows 3.5, until history says "rounded 3.5 to 4". Show the held value in the
  reason or the hover.
- **Duplicate link targets:** with "Products" in Purchasing and in Sales, the
  link menu lists "Link to Products" twice, with no module.
- **A taken name:** Next stays enabled on the destination step. The block
  shows on every later step and Import is disabled, so nothing goes wrong, but
  the spec says "I can't continue with that name".
- **Upload and first review of 50,000 × 6** now takes 9.2 s (5.0 s at
  checkpoint 1); later changes take 0.6–1.0 s (claimed 1.1 s).
- **A text file renamed `.xlsx`** is read as a CSV. Real PNG and PDF files are
  refused correctly.

### D23 (Low): Docs and duplicated rules

- **FRAMEWORK-USAGE's hand-rolled table omits** the text-date parser
  (`_text_dates.py`, 110 lines), link matching (`tables/links.py`) and the CSV
  reader's binary-file heuristic (the control-character share).
- **Still duplicated:**
  - the unstorable-character regex (`_frame`, `_readers`, twice in
    `choices`);
  - `NAME_LIMIT = 100` (`destination`, `_plan`);
  - 50 MB (`settings`, `api`, the front end);
  - `_written` (`_check`, `service`).
- **Dead code:** `KEY_REASONS` (D14).

## Sabotage

31 changes, one at a time, each through the full `uv run pytest` (383 tests) in its own worktree, restored with `git checkout`; `git status` clean after every one. X1–X23 are behaviours of slices 2–4 the builder didn't list; X9, X21 and X22 are design review item 29's tests that VERIFY-1 left unexercised; X24–X29 re-run VERIFY-1's uncaught sabotages (D8); X30–X31 are K15 regressions.

| # | Change | Caught by |
|---|---|---|
| X1 | K12: a waiting row re-reads held cells from their shown text | `test_held_cells_keep_the_value` |
| X2 | Percent: plain numbers read as fractions by default | `test_i_see_how_plain_numbers_were_read` |
| X3 | Text dates: the minority order wins | `test_each_text_date_case` |
| X4 | Choices: merged as the alphabetically last spelling | `test_im_told_about_merged_spellings`, `test_every_value_type_is_stored` |
| X5 | URL: `http://` added instead of `https://` | `test_each_email_url_and_phone_case`, `test_every_value_type_is_stored` |
| X6 | Phone: the chosen country ignored | `test_phone_countries`, `test_i_change_the_country` |
| X7 | A formula without a saved value no longer refused | `test_each_reason[Formula]`, `test_each_formula_case` |
| X8 | Links: digits match the record id | `test_each_link_case` |
| X9 | Rows to fix: version check removed | `test_an_edit_against_an_old_version` |
| X10 | Discard without a reason | `test_discard_a_row` |
| X11 | Column-changing fixes offered without the right | `test_a_fixer_who_cant_change_the_table` |
| X12 | K14: `on_saved` not registered (no recheck after a save) | `test_a_repeated_key_is_checked_against_the_table`, `test_a_repeated_key_while_its_first_row_waits` |
| X13 | Export: skipped columns left empty | `test_skipped_columns_in_the_export` |
| X14 | Fill selected applies to every row | `test_fill_only_the_selected_rows` |
| X15 | V10: a fix waits 30 s, not 3 s | `test_fixing_while_an_import_runs`, plus 7 liveness tests and 42 errors (the 30 s lock wait breaks unrelated tests too) |
| X16 | Round all rounds half to even (2.5 → 2) | `test_round_all` |
| X17 | NUL no longer escaped in waiting rows | `test_nul_in_a_waiting_row` |
| X18 | Destination: same-module tie-break removed | `test_the_same_module_ranks_first` |
| X19 | Destination search lists tables I can only view | `test_i_search_for_a_table` |
| X20 | V13: Import into offered without the right to view | `test_the_name_is_taken` |
| X21 | K31: `FOR UPDATE` removed on the waiting row | `test_two_saves_of_one_row_add_it_once` |
| X22 | H15: a Queued line with no worker turned into Interrupted by the liveness rule | **not caught** |
| X23 | Links: the display column beats the key | `test_each_link_case`, `test_the_lookup_loads_only_named_keys` |
| X24 | (S4) NBSP no longer key whitespace | `test_normalise_key_ignores_each_space[U+00A0]`, `test_the_unique_index_agrees_with_the_key_rule` |
| X25 | (S7) milliseconds dropped from Excel serials | `test_milliseconds_from_serials` |
| X26 | (S12) the final done write ignores attempt and status | `test_the_final_write_checks_the_attempt` |
| X27 | (S25) 255 characters no longer fits Text | `test_the_text_limit_boundary` |
| X28 | (S28) no progress write per batch | `test_progress_is_written_every_batch` and 3 liveness tests |
| X29 | (E2) General's scientific threshold 1E15 → 1E16 | `test_general_thresholds` |
| X30 | K15: the job creates the Link column without its target | `test_links_are_stored_and_shown` |
| X31 | Links: ON DELETE CASCADE instead of RESTRICT | `test_links_are_stored_and_shown` |

**Caught: 30 of 31**, each by the test named for the rule I broke. Every one of VERIFY-1's previously uncaught sabotages is now caught, so D8 is fixed. Each run took 134–160 s with three or four suites at once.

**The one gap, X22.** Item 29 asked for a test of "Queued with the worker stopped" (Adonis H15). With `history.state` treating a queued line with no run lock as dead, every waiting import would show "The server stopped during the import" the moment anyone read it, and the suite stays green. The behaviour is right today: I saw a queued import read Queued with no worker running, in D2. Add the test with slice 7's "Waiting for another import".

**What the suite can't catch,** from my runs:
- D16: no list or group fix over a few dozen rows;
- D18 and D19: no browser test of item 23;
- D14: no link recheck;
- D20: no export with a NUL or "=" text;
- D13: no group-order test across columns.

## Scenario coverage (slices 2–4)

`scripts/trace.py --list` maps every scenario of tasks 2.1–4.6 to a test marked
`@pytest.mark.scenario("<name>")`. The untested ones are slices 5–7 (existing
tables, "A row that starts to fit", "Someone else changed the row", assign,
"Who can fix", "Each import's share"). The one n/a is ".xls, where .xls is
read" (V17).

I read in full `tests/rows_to_fix/*`, `reading_cell_values/test_links.py` and
the slice 3 tests for the file, sheet, limits, destination and preview, and
spot-checked the value-type tables. Each asserts its THEN, with the spec's
quoted wording compared exactly.

| Task | Scenarios | Test asserts | Gap |
|---|---|---|---|
| 2.1 | Percent (3), text dates (3), choices (3), email/URL/phone (6), formulas | stored and shown per row; "Plain numbers read as percentages (12.5 = 12.5%)", "Text dates read as day/month", "chennai and Chennai merged as Chennai", "https:// added to 14 links", "Phones without a code read as India (+91)", +94 | — |
| 2.2 | Each reason | every value-type reason through the plan, the row's "<column>: “<value>” <reason>" and the group | — |
| 2.3 | Each suggested type and 8 more | type and exact reason for all 13; "Mostly whole numbers"; "No saved values"; "6 different values"; "Chosen by you" | — |
| 3.1 | 11 | the V9 sentence; CSV text and `00042`; sheets list with "hidden"; one-column sheet; the limit sentence; 60 MB | "Empty rows don't count" checks `data_rows`, not that the 200 aren't imported |
| 3.2 | 5 | row 3; row 4; "Column 1"…; "Name", "Column 2", "Name (2)" | — |
| 3.3 | 8 | "Suppliers"; rename; module; existing chosen; new instead; same module first; search; the taken-name sentence plus the V13 offer | — |
| 3.4 | 12 | each THEN incl. "Saved as …", the 100-character sentence, "1 repeated key", the display column | "I make a column a link" stops at the review |
| 3.5 | Each link case | `LinkLookup` cases incl. "the key wins" and "never the internal number"; the technical `test_links_are_stored_and_shown` imports through a link and checks `link_to`, the stored ids, ON DELETE RESTRICT and the shown labels (caught X30, X31) | no test of a link waiting row being rechecked (D14) |
| 4.1 | 5 | "37 will be added · 3 will go to Rows to fix" and its two groups; the left-out wordings; "No rows would be added…" + button; I cancel (no sequence moves) | the group order (D13) is only pinned where first appearance matches the spec |
| 4.2 | Rows that don't fit wait | "38 added · 2 sent to Rows to fix" with the link | — |
| 4.3 | 4 + 6 + 1 + 3 | open/"to be added"/the reason; "Rows to fix (23)"; three/n/a; both filters; Round all 4/3/4 and notes; Fill all and selected; Long text; "Add Pune as an option" (API, V5); 403 and no offers for Asha; discard with reason (blank refused); both export layouts and a skipped column | no list over 100 rows (D16, D17) |
| 4.4 | 5 | added + `AddedRecord` + history import; "already exists" after the import; "three" stays; V10 (lock held ≥ 2.5 s, sentence, typed edit kept) and its "as soon as the import lets it" half; day/month typed text | — |
| 4.5 | A row with two bad cells | "Rating: “n/a” isn't a whole number; Supplier name: is blank" | — |
| 4.6 | A value is never blanked | row 17 holds "twelve", 39 records | K12's held cells: one test (12.345 in Number); errors, no-value formulas and a formatted 3.5 are covered only by my runs |

Beyond the scenarios, technical tests pin the version check's sentence, K31
(two Saves of one fitting row), the NUL round trip and held cells. **No browser
test covers item 23** (D18, D19).

## Real use (browser, real clicks, my own files)

- **Slice 2, every value type** (`every-type.xlsx`, 24 rows × 22 columns,
  openpyxl).
  - **Columns step:**
    - Discount: "Percent cells", "1 decimal place, as most cells show".
    - Amount: "₹, as most cells show", "1 of 24 don't fit" (the $ cell: "is
      in $, not ₹").
    - Since: "Text dates read as day/month" ("12/25/2020" doesn't fit).
    - City: "chennai and Chennai merged as Chennai".
    - Web: "https:// added to 24 links".
    - Phone: "24 phone numbers tidied" and "Phones without a code read as
      India (+91)".
    - Email: "kovai@" "isn't an email address".
    - Total (formulas with saved values): Whole number.
    - NoVal: "No saved values"; Err: "is an Excel error".
    - Notes: "Long or multi-line values".
    - When: "Shown to the millisecond…" and "Times read as India Standard
      Time".
    - Digits (98000400xx): Phone. Code: `00041`.
  - **Overrides, clicked:**
    - PlainPct → Percent: "Plain numbers read as percentages (12.5 = 12.5%)"
      and "Chosen by you"; Read as fractions gives 1,250%; Read as
      percentages brings back 12.5%.
    - Keep them apart, then Merge them.
    - Date order month/day: "14 of 24 don't fit".
    - Keep as written for links.
    - Sri Lanka for phones: +94 44 2345 6701.
  - **Preview and import:** "20 will be added · 4 will go to Rows to fix",
    then Import 20 rows and Open table. Row 1 reads 12.5% | ₹1,235.50 |
    02/02/2021 | +94 44 2345 6701 | 14/06/2024 09:45:07.250 | 06/14/2024 |
    14/06/2024 | 00041.
  - **V8:** MonthFirst (`mm/dd/yyyy`) is shown 06/14/2024 and DayFirst
    14/06/2024, by the cell's format.
  - **Stored (psql):**
    - 12.5 and 12.5; 1235.50;
    - `2021-02-02`, and `2020-12-25` for "25/12/2020";
    - `{Red}` / `{Red,Blue}`;
    - `2024-06-14 09:45:07.25+05:30`; `00041`; `f`;
    - a 300-character Long text with its line break;
    - with overrides: `2020-12-25` for "12/25/2020" read month/day, "chennai"
      kept, `supplier1.in`, `+94 44 2345 6701`.
- **Slice 3** (`messy-vendors.xlsx`: hidden "Archive" first, a two-line
  "Read me", then "Vendors 2026" with a title, an empty row, the header
  `Name, (blank), Name, Code, City`, two empty rows among the data and V-003
  twice).
  - "Vendors 2026" is chosen and Archive is "hidden"; choosing Archive reads
    "Old vendor".
  - "Row 3 is the header; the 8 rows below it are the data." Clicking row 4
    gives "Row 4 is the header; the 7 rows below…", and row 3 brings it back.
  - The name "Messy vendors" is suggested.
  - "Products" in Sales gives "Sales already has a table called Products."
    with "Import into Products" (D22 for Next).
  - Renamed to Vendors. The columns are Name, Column 2, Name (2), Code, City.
  - Key on Code gives "1 repeated key".
  - The preview reads "7 will be added · 1 will go to Rows to fix", "Rows 1–2
    above the header and 2 empty rows are not imported" and "Code: is also in
    row 7 (1)". Then "7 added · 1 sent to Rows to fix".
- **Slice 3 refusals in the browser:**
  - `.xls`: the V9 sentence. Encrypted: the password sentence.
  - PNG: "This file isn't a spreadsheet. Upload an .xlsx or .csv file."
  - 60 MB CSV: "This file is larger than 50 MB." (413 by API in 0.1 s).
  - Empty CSV: "empty.csv is empty. Upload an .xlsx or .csv file with rows in
    it."
  - The cp1252 CSV goes to the header step.
  - By API: 50,001 rows gives "This sheet has 50,001 rows; the limit is 50,000
    per import." 50,000 rows plus 200 styled empty rows can continue.
- **Slice 3 destination (API):**
  - The same Products file started from Purchasing chooses Purchasing's
    Products, with Sales' next; started from Sales, the reverse.
  - Search lists only tables I can add to or edit: Ed "race" gives RaceFree
    and RaceKey; Vic "fix" gives nothing.
  - `%` and `_` match nothing.
  - Existing tables give Q18's interim sentence.
- **Slice 4** (`to-fix.xlsx`: blank required names ×3, "n/a" ×2 and "twelve",
  3.5/2.5/4.25, a 300-character note in a Text column, a repeated key).
  - **Preview:** "19 will be added · 11 will go to Rows to fix" (order: D13).
  - **Done:** "19 added · 11 sent to Rows to fix". The link opens "Rows to fix
    (11)", where row 26 already reads "Code: “SUP-010” already exists".
  - **Fixes, in order:**
    1. "three" stays with "Rating: “three” isn't a whole number"; the hover
       reads "In the file: n/a".
    2. 3 then Enter gives (10).
    3. Round all 3 gives (7).
    4. Fill for the 2 selected rows, with "Only the 2 selected", gives (5);
       row 19 is untouched.
    5. Fill all gives (4).
    6. Make Notes Long text gives (3).
    7. Discard asks for a reason, with its button disabled while empty;
       pressing Discard again closes it and discards nothing; with "Supplier
       left" it gives (2).
  - **Status and filters:** Discarded shows "Discarded: Supplier left". The
    problem filter offers "already exists" and "isn't a whole number" and
    filters to row 26.
  - **Export,** downloaded, as filtered and in full: Row, Reason, the file's
    six columns, current values.
  - **Records:** 27.
  - **K12 in the browser:** on the two remaining ShownB rows, typing into City
    keeps "Note: “#N/A” is an Excel error" and "Total: “=B5*2” has no saved
    value". No Save is offered, and psql shows the error and the no-value
    formula still held.
  - **Links in the browser:**
    - Type Link gives "Choose the table Product links to."; then "Link to
      Products".
    - "3 of 8 don't fit", and clicking it lists Gear/nothing/3 with their
      reasons.
    - The preview reads "5 will be added · 3 will go to Rows to fix".
    - Typing "Spring" into row 7 adds it.
    - The table view shows labels (Widget, Bolt, Spring), not ids.
- **Rights:**
  - Fay (add + edit): Fill all and Round all, no Make Notes Long text; the API
    answers 403.
  - Vic (view only): no inputs, no Discard; edit, discard and long_text give
    403; export gives 200.
  - Ed (edit only): D21.
- **V10:** I held `pg_advisory_lock(1, <table>)` from psql for 20 s. In the
  browser, Enter on Rating "2" answered after **3.30 s** with "An import into
  Fix rights is running; try again in a moment.", and the editor kept "2".
  After release, Enter saved it (`{"typed": "2"}`, added).
- **V11:** 20 parallel pairs giving "Z-<i>" and "z-<i> ". Each time one row was
  added and the other answered 200, open, with "Code: “Z-<i>” already exists"
  and the typed key kept. 20 records with 20 distinct keys; no 409, no 500.
- **K29:** two successive own saves on one row are fine; D19 and D18 are not.

## Hard parts

- **`kill -9` and SIGSTOP:** D2 and D6 in the status table.
- **K19 (600 races, `k19.py`).** Two 300-row tables, every row waiting
  ("n/a"), keyless (RaceFree) and keyed (RaceKey). For 150 rows per table, Ed
  (edit only) first made the row fit, so it waits as "Fits now". Each pair
  then started on a thread barrier: Siraj's Save against Vera's fixing edit,
  same version.

  | Table | Rows | Outcomes |
  |---|---|---|
  | RaceFree | Fits now (150) | 71 × edit added + Save 409 "already fixed"; 79 × Save added + edit 409 |
  | RaceFree | plain (150) | 71 × edit added + Save 409; 79 × Save (still open) + edit 409 "changed this row" |
  | RaceKey | Fits now (150) | 73 / 77, the same shapes |
  | RaceKey | plain (150) | 78 / 72, the same shapes |

  Records 221 and 228 equal the added rows (221 and 228) and their
  `AddedRecord`s (221 and 228 distinct). Server log: no 500, no traceback.
- **During imports:** a 50,000-row import with 500 misfits took 13.8 s. The
  50,000 waiting-row import took 8 s.

## Code quality (codebase-design vocabulary)

- **One reader and one rule-checker, shared: yes.**
  - `values.read(cell, ColumnSpec, Reading)` is the only cell reader. The
    plan (`_columns`) and Rows to fix (`service.check`) both call it, with the
    import's stored `Reading` per column.
  - `records.TableRules` is the only rule-checker: `for_new` in the plan,
    `for_table` (also against the live table) in Rows to fix.
  - The seam that broke Loco (K12) is right here. `current` is
    `{held: <cell>} | {typed: <text>}`, so a cell is re-read from text only
    once someone types.
  - The one rule outside `TableRules` is `_still_repeated` (V15), a small
    adapter.
- **One row-save path: yes.** `records.save_rows` is called only by the job
  and `service._save_record`.
  - It writes history and the `k_<id>` keys, and registers the after-commit
    hook, so nothing about waiting rows runs inside a saving transaction
    (item 22).
  - The unique index is the last word; an `IntegrityError` falls back to a
    recheck (V11).
  - Edit, check and save are one transaction holding the table's import lock
    shared and the row `FOR UPDATE`, with the version checked (item 20). K19
    holds because of it.
- **The Rows to fix service: deep interface, but too much behind it, and the
  wrong cost model.**
  - The interface is small: `listing`, `edit`, `save`, `discard`,
    `group_fix`, `recheck_touched`.
  - Behind it, `service.py` (503 lines) holds rights, checking, persistence of
    problems, group fixes, column changes (`_change_column` edits `Column`
    metadata directly, where design §2.5 names a table-design module), and
    presentation (`row_out`, `reason_of`).
  - The depth is fine; the cost isn't. `listing` loads every open row on
    every call (with the import joined: D16), and group fixes are N
    transactions in the request.
  - The Problem index `(table, column, value_key)` is the right shape for
    targeted rechecks (73 ms at 50,000 rows). It just isn't fed link values
    (D14).
- **The client is the weak seam.** `WaitingRowView` mixes the server's row and
  the editor's state by "whichever version is higher" (D18). It commits on
  both Enter and blur (D19), and ignores `total` and `page` (D17).
- **Hand-rolled parts:**
  - **Text dates** (`_text_dates.py`, 110 lines): one order per column by
    votes, else mine, as 1g says, with a test per case. Sabotage X3 was
    caught.
  - **Phones:** libphonenumber, plus a hand-rolled fallback grouping when a
    number isn't valid for the country (the Sri Lanka case). Small, X6 caught.
  - **CSV:** stdlib `csv` and `Sniffer`, plus a hand-rolled decode (BOMs,
    UTF-8, cp1252 with Latin-1 for the five undefined bytes, design review
    optional 3) and a control-character heuristic for binaries. Correct on
    every file I gave it.
  - **Links** (`links.py`, 113 lines): `k_<id> = ANY(%s)` for the keys the
    file names, but the display index loads every id and label of the linked
    table per lookup. Fine at this size; it grows with the target table.
  - **Sweep:** `get_stalled_jobs()` plus a hand-rolled stall rule that
    terminates both sessions. Proven by D2 and D6.
  - FRAMEWORK-USAGE omits three of these (D23).
- **SQL only from ids: yes.** New SQL in `links.py` uses `sql.Identifier` for
  `t_`, `c_` and `k_`, and binds every value. Search text is a bound
  `icontains`.
- **Duplicated rules:** VERIFY-1's list is mostly unchanged (D23). The new
  ones are `_written` twice and the reason strings: `FIXES_ON` and
  `recheck_touched` match reasons by string prefix, so a reworded reason would
  silently turn a fix off.

**Score: 7/10.**
- **Up from checkpoint 1:**
  - the hard correctness seams (held cells, links with a real FK, one
    transaction per fix, the attempt guard, the sweep) are right and survived
    my hardest probes;
  - every D finding is fixed;
  - sabotage resistance is high.
- **Held back by:**
  - a Rows to fix list whose cost grows with the square of one import (D16);
  - group fixes as N request-time transactions;
  - a client editor that defeats the version check (D18) and pages nothing
    (D17);
  - an export that can 500 or change values (D20);
  - prefix-matched reason strings driving behaviour.

## Commands and timings (fresh clone)

| Step | Command | Result | Time |
|---|---|---|---|
| clone | `git clone … && git checkout 8821b10` | ok | 0.1 s |
| env | `cp …/secrets/fb2-django.env server/.env`; sed `DB_DATABASE` and the `DATABASE_URL` database to `fb2_django_t_v2chk` (checked by key match, never printed) | ok | — |
| dev database | `createdb` via the `postgres` maintenance database | ok | <1 s |
| server | `cd server && uv sync && uv run python manage.py migrate && uv run python manage.py seed` | 4 users, 2 modules | 9.7 s |
| web | `pnpm install --frozen-lockfile && pnpm exec playwright install chromium` | ok (caches warm) | 3.1 s |
| spec CLI | `npm ci` | ok | 3.1 s |
| all checks | `./scripts/check.sh` | openspec 1 passed; trace OK (195 scenarios, 111 with a test, 1 n/a, 152 technical); no missing migration; **383 passed** (138.7 s); API client up to date; tsc clean; **15 passed** Playwright (30.0 s); "all checks passed" | **190 s** (README: "about a minute") |
| git | `git status --porcelain` | clean | — |
| users | `manage.py shell`: a generated password for every seeded user, plus vera, ed, fx, vi | ok | — |
| run | `runserver 127.0.0.1:5391 --noreload`, `procrastinate worker --concurrency 4 --queues imports`, `procrastinate worker --queues maintenance`, `vite --port 5392` | up in ~3 s | — |
| upload + review, 50,000 × 6 | API | 9.0–9.2 s; later changes 0.62–0.98 s | — |
| import, 50,000 with 500 misfits | API, Run again after D6 | "49,500 added · 500 sent to Rows to fix" | 13.8 s |
| D2 recovery | worker restarted after `kill -9` | queued import done | 67 s |
| D6 stall | SIGSTOP | Interrupted | 330 s |
| K19 | `k19.py`, 600 races | see Hard parts | 31 s |
| Rows to fix list | 500 / 1,000 / 2,000 / 4,000 / 8,000 / 50,000 waiting | 0.23 / 0.21 / 0.52 / 1.69 / 6.18 s / no answer in 600 s | — |
| targeted recheck | edit on 50,000 waiting rows | 73 ms | — |
| Fill all, 8,000 rows | API | 100.6 s | — |
| sabotage | 31 × `uv run pytest -q`, 4 worktrees, 3–4 at once | see Sabotage | 134–160 s each |

## The verifier's own notes

- **Connections.** I connected only to `fb2_django_t_v2chk`, the test
  databases my runs made, and the `postgres` maintenance database. I never
  connected to `fb2_django`.
- **I stopped my own Django once** (PID 98466) during D16, after its list
  request had run for over 10 minutes at 4.4 GB, and started it again.
- **Not installed:** nothing from PyPI or npm. openpyxl, xlwt and
  msoffcrypto-tool came from the clone's own venv, and Playwright from its
  `web/node_modules`.
- **A fake JPEG** (mostly ASCII "JFIF") named `photo.xlsx` was read as a CSV.
  That was my test file's fault (D22); real binaries are refused.
- **The stall time** is fixed at 300 s in settings, so D6 took 5½ minutes of
  real waiting.

## Cleanup

- Stopped my Django, workers and Vite by PID (23249, 99944, 98468, 98469; the first worker, 98467, was the one I killed). Ports 5391 and 5392 are free.
- Dropped `fb2_django_t_v2chk`. Each sabotage and check run dropped its own `fb2_django_t_<hash>` database. Only `fb2_django` remains.
- Removed the four sabotage worktrees, the clone (with its `.env` copy and generated passwords), my files, scripts, logs and screenshots from the scratch folder.
- The builder's checkout (clean, at 8821b10) and `fb2_django` were not touched.
