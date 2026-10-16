# Verification 4: v2-loco, the VERIFY-3 fix round (K19–K25, V15)

Checked: `featherbase-stack-implementations/v2-loco`, commit **5d38383** (the
round 83e7336..5d38383, seven commits), cloned fresh into my scratch folder.
- I never wrote to the builder's checkout and never connected to `fb2_loco`.
- My database was `fb2_loco_t_v4chk`. In the env copy only the database name
  was changed (in the URL and in `DB_DATABASE`), checked by grep without
  printing the line. Every command ran through a wrapper that reads the URL
  from the file (never sourced) and masks the URL and password in all output.
- Spec: the clone's `openspec/changes/import-excel-or-csv/specs/`, byte-identical
  to 2c1d679 of the main repo (all three files compared with `cmp`) and
  unchanged in this round: 195 scenarios (128 + 36 + 31).

Stack: Loco 1.2.0, rustc via rustup, Postgres 17, Playwright (the clone's own
install), OpenSpec CLI 1.13.0. Date: 2026-10-03, 16:40–18:35 IST.

Method:
- **Build.** `CARGO_INCREMENTAL=0`, debug info off, one target dir (2.5 GB at
  most). Free disk stayed between 23 and 27 GB throughout.
- **Users.** Five of my own, through `task user:create`, with one generated
  password in a 0600 file: Vera (admin), Asha V (creates tables in both
  modules), Sam V, Ed V and Ad V (rights per table granted with SQL, as each
  check needed).
- **Server.** A copy of the built binary run from the clone, on a free port.
  `start --all` for most checks. For the frozen-worker checks, an HTTP-only
  `start` with separate `start --worker` processes and
  `IMPORT_STALL_SECONDS=20`. For one sabotage check, a second, sabotaged
  binary on another port.
- **HTTP.** Python (requests, openpyxl) scripts of my own. Races use two
  threads behind a barrier, each with its own session and its own person.
- **Browser.** Headless Chromium through my own Playwright specs, kept in
  scratch outside any git worktree: real `click()`, `fill()`, `press("Enter")`,
  `dblclick()`, `selectOption()` and `setInputFiles()`, time zone Asia/Kolkata.
- **Stored values.** Read with psql against my own database.

## Verdict: ACCEPT

The High finding is fixed, and the fix holds against VERIFY-3's own race and
two harder variants:
- **K19.** 600 races, all with one record per row and no 500s:
  - 200 edit-versus-Save races on a table with no key;
  - 200 on a keyed table;
  - 200 where the row already showed "Fits now".

  Edit, re-check and save now run in one transaction that locks the waiting
  row with its version and status checked. The lock order matches design §6.1.
  The linked-table deadlock probe found no deadlock.
- **K20–K23, K25 and V15** are fixed, each as a person would see it:
  - in the browser: K20, K21, V15, the K25 labels and comments;
  - with a frozen worker (SIGSTOP), both halves of K22;
  - for K23, with four workers: a one-row import finished in 0.3–1.9 s behind
    five 50,000-row imports into another table (24.8 s before).
- **K24 is fixed.** X2 and X4 are now caught by named tests, and the two
  reason sentences are asserted.
- **Two fixes of one record never lose an update.** In 30 races, all 30
  records ended with both changes. Each second fix was refused with
  "<column>: was changed by someone else meanwhile; check the row again".

No High finding remains. VERIFY-3 held Mediums and Lows to be non-blocking,
and I apply the same bar here. Three new Medium findings should be fixed next,
in this order:
- **K27:** queued imports into one table no longer run in the order they were
  started. This came with the K23 change. For update imports of the same
  records, the final values follow whichever import retried first. The
  coordinator may weigh this higher than I do, since no scenario promises an
  order.
- **K29:** a waiting row fixed one cell at a time in one editor is refused at
  the second Enter: "Vera changed this row while you were editing it.", where
  Vera is the person editing.
- **K26:** every fix that adds a row re-checks every open row of the table
  inside the request. With 48,116 waiting rows a fix takes about 10 s.

The tests do not pin two of the guards this round added (K31): the K19 row
lock and the K22 status-write guard. Both work in my hand checks. Removing
either one still passes all 234 tests.

## Commands

| Step | Command | Result | Time |
|---|---|---|---|
| clone | `git clone … && git checkout 5d38383` | clean; spec = 2c1d679 | <1 s |
| frontend | `pnpm install --frozen-lockfile && pnpm build` | ok | 7.4 s |
| tests | `./scripts/test.sh` (cold build) | **49 unit + 234 integration passed** (as claimed); database dropped | 190 s (108 s running) |
| lint | `cargo clippy --all-targets -- -D warnings` | no warnings | 26 s |
| browser | `./scripts/e2e.sh` | **10 passed** (as claimed); database dropped | 82 s (40 s running) |
| spec | `openspec validate --all --strict` | 1 passed, 0 failed | <2 s |
| migrate / seed | `featherbase-cli db migrate`, `db seed` | ok | — |
| run | `PORT=<free> featherbase-cli start --all` | `/_ping` ok, UI 200, `/api/me` 401; restart after `kill -9` in 0.17 s | — |
| my browser specs | 9 Playwright tests (K20, K21, V15 ×2, K25, K29, two regressions, kill -9) | all pass once corrected for my own selector mistakes; K29 reproduces | — |
| sabotage | 10 × `scripts/test.sh`, plus one job-tests-only rerun | see below | 125–130 s each |
| git | `git status --porcelain` after each sabotage | clean | — |

## Status of K19–K25 and V15

| # | VERIFY-3 | Now | Evidence |
|---|---|---|---|
| K19 | a fix and a Save add a row twice; 500 on deadlock | **fixed** | 600 races, 0 doubles, 0 500s, 0 deadlocks (below). 409 wording: "This row is no longer waiting." (Save after the edit added it) and "Vera changed this row while you were editing it. Your change wasn't saved." (edit after the Save added it). The deadlock mapping "Someone else saved this row at the same moment…" never fired, because no deadlock happened. |
| K20 | a trashed table's rows accept fixes | **fixed** | After `DELETE /api/tables/5`: the list gives `can_fix: false`, no fixes offered, every row `can_fix/can_save: false`; PATCH, Save, Discard, group Fill, group Round and Assign all give 409 "Shown C is in the trash; restore it to fix its rows."; 6 records before and after. Browser: a page opened before the trash, Fix → Qty 3 → Enter shows that sentence; after reload, no Fix or Discard; after restore, the same fix adds the row, "Rows (7)". Comment and export are still allowed on a trashed table (neither changes data). |
| K21 | Link column shows ids | **fixed** | Browser, Orders → Rows: Product reads "Prod 1", "Prod 2" … for every row shown (131,891 records). Sabotage caught. |
| K22 | frozen worker "Importing" forever; stale worker knocks over the retry | **fixed** | `IMPORT_STALL_SECONDS=20`: SIGSTOP at "10,000 of 50,000"; the line read "Interrupted · The server stopped during the import. Nothing was saved." with Run again **17.6 s** later (twice). Run again on a second worker: "50,000 added". The thawed worker wrote nothing, both when thawed after the retry finished and when thawed **while the retry was importing** (its "interrupted" write matched no row; the retry went 0 → 47,000 → "50,000 added"). One table, exactly 50,000 rows, each time. |
| K23 | head-of-line blocking with 4 workers | **fixed** (but see K27) | `start --all` (4 workers): five 50,000-row updates queued into BigK2; a one-row import into a new table finished in **0.3 s** (and 1.9 s in an earlier round), against 24.8 s before. Requests stayed fast (≤ 0.01 s for `/api/tables`). |
| K24 | X2, X4 survived; two sentences unasserted | **fixed** | X2 caught by `the_job_rechecks_my_right_to_edit`, X4 by `a_superseded_attempt_gives_up_quietly`; "matches more than one row in" asserted in `links_through_import.rs`, "is also in row 4" in `add_or_update_rows.rs`. New test gaps: K31. |
| K25 | rough edges | **fixed** (one new nit, K28) | Browser: "Round all 1 in Qty" and "Round all 1 in Rating"; Enter adds a comment, shown at the IST time of the click. `#N/A` is no longer a choice option (options `["fine"]`). Sam V reviewing into Sales: "You can't create tables in Sales.". Ad V after losing Add, Add mode: "You can no longer add records to Catalog."; Ed V after losing Edit, Update mode: "You can no longer edit records in Catalog.". Undo now counts updates made from Rows to fix (but see K28). |
| V15 | repeated key in an update file shows "Fits now" | **fixed** | HTTP: after the import the second row reads 'Code: “p101” is also in row 2', `fits_now: false`. It keeps that reason after a Save, after an edit of Price, and after a re-check triggered by another fix. Changing its key to P104 updates P104 (Price 999). Browser (a second file): preview "2 will be updated · 1 will go to Rows to fix" with "Code: is also in an earlier row (1)"; the row reads 'Code: “P102” is also in row 2' with no "Fits now" and no Save; changing Code to P101 in a fresh editor updated P101 to the typed 503 and left Rows to fix at 0. Sabotage caught. |
| item 8 | updates without a version check | **fixed** | 30 races of two fixes (Vera, Asha V) updating one record, one changing Price, the other Name: 34 updated at once; 26 refused with "Price: …" (14) or "Name: was changed by someone else meanwhile; check the row again" (12); a second Save applied each. **30 of 30 records hold both changes.** Sabotage caught. |

## Races and the deadlock probe

| Race (200 each, VERIFY-3's method) | Answers | Stored |
|---|---|---|
| Race2, no key: PATCH "fine" (Vera) vs Save repeated while "open" (Asha V) | edit 200 `added` ×200; Save 200 `open` ×95 (Save locked first and saw the row still not fitting), then 409 ×200 | **205 records, 205 distinct Refs**, 205 `added_records`; rows 200 `added` |
| Race3, Ref as key | edit `added` ×200; Save `open` ×92, 409 ×200 | **205 / 205**; no 500, no `deadlock detected` in the server log |
| "Fits now" (no key): Ed V (edit only) keeps "fine" on 200 add rows; then Save (Vera) vs an edit of Ref (Asha V) | Save won 110 (edit 409 "Vera changed this row…"), edit won 90 (Save 409 "This row is no longer waiting.") | **200 records for 200 rows**; ×2 more on fresh tables, 205 / 205 |
| The same "Fits now" race on a **sabotaged** binary (no `FOR UPDATE` on the waiting row) | 199 Saves and 198 edits `added` | **402 records for 205 rows**: the lock is what stops doubles here, and no test catches its removal (K31) |

**Lock order (code read).** `edit` and `save` run:
1. `begin_fix`: `lock_timeout 3s`, `idle_in_transaction_session_timeout 30s`,
   then the table's advisory lock, shared;
2. `refuse_if_undone`: the `imports` row, `FOR SHARE`;
3. `lock_open_row`: the waiting row `FOR UPDATE`, with its version and
   `status = 'open'` checked;
4. `records::save`: the record.

That is design §6.1's order. The `tables` row is never locked by fixes, which
is consistent. Two more paths:
- Group fix takes the table, then the `imports` rows (ordered), then all open
  rows `FOR UPDATE`.
- `recheck_import` uses `SKIP LOCKED`, so it never waits on a fix.

Deadlocks and serialisation failures map to 409, matched on error text.

**Deadlock probe** (Products, Orders linking to it, a 30,000-row Orders
import), two rounds:
- **Undo and fix sent at "1,000 of 30,000".**
  - The undo of the P-6/P-7 Products import was refused after 2.23 s: "12,095
    rows of Orders link to rows this import added.".
  - The fix of an Orders waiting row to "P-6" waited for the import and was
    added.
  - The import ended "23,996 added · 6,004 sent to Rows to fix".
  - No deadlock, no 500, no ungranted lock left.
- **Undo sent the moment the import showed "importing"**, before it had
  written any P-6 row:
  - The undo succeeded (0.02 s).
  - The import then hit the foreign key and ended "Interrupted · The import
    stopped because of a database error. Nothing was saved." (K30).
  - Run again re-planned against the current Products and finished "11,901
    added · 18,099 sent to Rows to fix".
  - Nothing half-written.

**V10 timing.** Three more rounds of a fix sent during an Orders import: the
fix got the table lock within the 3 s timeout, but its answer took 6.4–13.9 s.
`pg_stat_activity` showed the time going to the request's own `recheck_table`
over 40,000+ open rows after it committed, not to a lock (K26).

## Sabotage (one at a time, full `scripts/test.sh`, restored with `git checkout`, tree clean after each)

| # | Change | Caught by |
|---|---|---|
| X2 | S18: run-time Edit-right re-check skipped | `spreadsheet_import::import_the_rows_as_things_change::the_job_rechecks_my_right_to_edit` |
| X4 | final `done` write without `status = 'importing' AND claimed_at = $8` | `spreadsheet_import::import_jobs::a_superseded_attempt_gives_up_quietly` |
| K19a | the waiting row read without `FOR UPDATE` in `lock_open_row` | **not caught** (234 pass). My "Fits now" race on that binary doubled 197 of 200 rows (K31) |
| K19b | the edit no longer checks the version it was opened with | `rows_to_fix::fix_a_row::someone_else_changed_the_row` |
| K20 | `refuse_if_trashed` skipped | `rows_to_fix::discard_a_row::a_trashed_tables_rows_refuse_fixes` |
| K23 | try-lock reverted to a blocking wait in the worker | `spreadsheet_import::import_jobs::an_import_waiting_for_its_table_gives_its_worker_back`, which **hangs** instead of failing; I stopped it at 200 s (K31) |
| K22 | status writes no longer compare `claimed_at` | **not caught** (234 pass). The behaviour holds by hand (frozen worker thawed during the retry, above) (K31) |
| VER | `records::update_row` version check removed | `rows_to_fix::rough_edges::two_fixes_of_one_record_never_lose_an_update` |
| V15 | a repeated key's reason not kept on re-check | `spreadsheet_import::add_or_update_rows::keys_that_cant_update` |
| K21 | a link read back as a whole number | `reading_cell_values::links_through_import::a_link_shows_as_the_linked_record` |

8 of 10 were caught by a test named after what it broke. One of the 8 (K23) is
caught only as a hang. The two holes are the K19 row lock and the K22
status-write guard. Both need concurrency the suite doesn't stage: a row that
already fits when the race starts, and a stale attempt writing during a live
retry.

## Regression sweep

- **A clean import end to end** (browser):
  - suppliers.xlsx (40 rows) → a new table "Suppliers V4";
  - "all 40 fit", "40 will be added", "Import 40 rows", "40 added";
  - Open table: "Rows (40)", with SUP-017 as "Supplier 17".
- **A messy file into Rows to fix, then fixes** (browser):
  - messy.xlsx with Name required and Rating as Whole number: "27 will be
    added · 3 will go to Rows to fix", then "27 added · 3 sent to Rows to fix";
  - the VEN-010 row reads "Rating: “n/a” isn't a whole number". Fix → 4 → Enter
    adds it;
  - "Fill all with…" "Filled V4" adds the blank-name row, giving "Rows (29)";
  - Discard with a reason leaves "Rows to fix (0)".
- **Update mode:**
  - V15 and the 30 lost-update races above;
  - five 50,000-row updates into BigK2, each "50,000 updated", with the final
    Note values from upd5;
  - the typed confirmation was sent each time.
- **Undo** (HTTP):
  - the Catalog add import: "This removes the 2 rows it added.", including the
    row added later from its Rows to fix. After the undo, P120 and P121 are
    gone;
  - the update import's warning: "4 rows were updated; undo can't restore
    their old values" (K28).
- **`kill -9` mid-import:**
  - Killed at "20,000 of 50,000" on a 50,000-row new-table import.
    tables/columns/rows_to_fix/added_records/data tables were unchanged
    (20/55/298,859/582,674/20).
  - Restart took 0.17 s. The first read gave "interrupted · The server stopped
    during the import. Nothing was saved.", `can_run_again: true`.
  - Browser, Imports page: the line shows Interrupted with that sentence and
    Run again.
  - A **double click** on Run again made one job; the other queue row is the
    killed one, left `processing`, which the attempt guard makes harmless.
  - The import finished "50,000 added", with one "Killed" table of exactly
    50,000 rows.
  - But the Imports page itself stayed on "Queued" until reload (K30).

## Scenario coverage

**191 of 195 scenarios have a test** (by `/// Scenario:` doc comments,
function names, and table-driven tests), the same as VERIFY-3. The four
without one are unchanged:
- the three excused Automations scenarios;
- "An .xls file, where .xls is read" (the branch this build doesn't take).

**Partial scenarios: 11 → 8.** Now asserted in full:
- "Each reason" ("matches more than one row in", "is also in row");
- "The same key twice in the file" (V15's sentence);
- "The display column is chosen" (K21's `a_link_shows_as_the_linked_record`).

Still partial:
- Run again's Queued → Importing sequence;
- Waiting for another import's progress;
- A large file;
- Closing the browser;
- Fixing while an import runs (saved after the lock);
- A fixer who can't change the table;
- I change the order;
- I rename a column.

## Findings

Severity as before: High = wrong or lost data, or a flow a person cannot
complete. Medium = a documented promise not kept, a rights leak, or a flow
that leads to a failure. Low = cosmetic, advisory or test-quality.

### K26 (Medium): every fix that adds a row re-checks the whole table inside the request

- **Steps:** Orders with 48,116 open waiting rows. Fix three rows to a
  fitting Product.
- **Actual:**
  - each fix answers `added` after 10.14, 10.20 and 10.29 s;
  - a fix that still doesn't fit answers in 0.01 s;
  - during an import the same fix took 6.4–13.9 s.
- **Why:** `edit`, `save` and `group_fix` call `recheck_table(db, table)`
  after committing. It re-evaluates every open row of every import of the
  table, in the request. `pg_stat_activity` shows the request busy in
  `UPDATE rows_to_fix SET problems …` long after its own commit.
- **Also:** the Rows to fix list returns every row unpaged (48,116 rows in
  5.6 s).
- **Note:** this predates the round. It came with K14's re-check and was never
  measured on a large Rows to fix.
- **Fix:** re-check only rows whose problems could change: same key, unique or
  link value. Or run the re-check after the response, as the job does.

### K27 (Medium): queued imports into one table no longer run in the order they were started

- **Steps:** with `start --all` (4 workers), start five 50,000-row update
  imports into one table, upd1 … upd5 in that order.
- **Actual:** they finished upd1, upd4, upd2, upd3, upd5. An earlier run
  (adds into Big) gave upd1, upd3, upd4, upd2, upd5.
- **Why:** K23's change makes a waiting job try the table lock, give its
  worker back and be queued again 2 s later (`requeue_later`). Whichever job
  retries first after the running one commits wins. The old blocking
  `pg_advisory_xact_lock` waited in Postgres's lock queue, which is
  first-come, first-served. VERIFY-3 saw two imports run one after the other.
- **Effect:** for update imports touching the same records, the stored values
  can come from an earlier file than the last one started. Each line still
  reads truthfully ("50,000 updated").
- **Fix:** only take the lock for the oldest queued line of that table (skip
  and requeue when an earlier one is still queued), or keep FIFO order some
  other way.

### K28 (Low): a fix that changes nothing is marked "updated" and counted by undo

- An update import left "P-103" waiting. Fixing it to P103, whose stored
  values were equal, marks the row `updated`. The record is unchanged, and V7
  would call it "unchanged".
- Undo's warning then reads "4 rows were updated" where 3 records changed.
  `undo::warning` counts `rows_to_fix.status = 'updated'`, and
  `save_if_fits` sets that status for `Outcome::Unchanged` too.

### K29 (Medium): fixing a row's cells one at a time in one editor is refused as someone else's change

- **Steps** (browser): a row with a blank required Name and "n/a" in a Whole
  number Rating ("A row with two bad cells"). Fix → Rating 3 → Enter: the
  editor stays open with "Name: is blank". Then Name "Vendor 9" → Enter.
- **Actual:** "Vera changed this row while you were editing it. Your change
  wasn't saved.", where Vera is the person editing. The row stays open.
- **Why:** `RowEditor` keeps the version it opened with (review item 20) and
  never takes the new version from its own successful save that leaves the
  row open. The first Enter moved the version.
- **Workaround:** Cancel, then Fix again, works (checked).
- **Note:** this predates the round. The e2e stale-save test presses Enter
  only once.
- **Fix:** after an `open` answer, adopt the returned row's version (and its
  cells as the new base).

### K30 (Low): rough edges

- **Run again from the Imports page.** The line shows "Queued" and doesn't
  move: the page has no polling, and only the wizard's Done step refetches.
  The API went Queued → Importing → "50,000 added". The spec's Run again
  scenario describes the history line moving through Queued, Importing and
  Done.
- **An undo that lands just before a linking import writes its rows** makes
  that import end "The import stopped because of a database error. Nothing was
  saved.". Run again recovers it. Nothing is lost, but the sentence doesn't
  say why.
- **A stale config comment.** `config/development.yaml` still says "An import
  waiting for another into the same table holds a worker", which K23 changed.

### K31 (Low, tests): two of this round's guards are not pinned

- **Removing the K19 row lock** (`FOR UPDATE` in `lock_open_row`) passes all
  234 tests. `races.rs` races rows that don't fit yet, where the single
  transaction alone prevents doubles. Racing a Save against an edit on a row
  that already shows "Fits now" (an edit-only fixer, or after a re-check)
  doubled 197 of 200 rows on that binary.
- **Removing `claimed_at` from `set_attempt_status`** passes all 234 tests.
  `a_superseded_attempt_gives_up_quietly` covers only the final `done` write.
- **The K23 test hangs** instead of failing when the try-lock is reverted. A
  timeout around `run_with` would make it fail red.

## Code quality (codebase-design vocabulary)

**Score: 7.5 / 10** (VERIFY-3: 7). The transaction seams VERIFY-3 marked down
improved.

- **Rows to fix writes are one transaction each, in one lock order.**
  - `edit`, `save` and `group_fix` all start with `begin_fix`.
  - `edit` and `save` share `lock_open_row`, which bundles the lock, the
    version check and the open check behind one small interface.
  - `keep_edit_only` is the one deliberate exception (V10), and it is named
    for it.
  - A check that changes nothing no longer moves the version.

  This is the deepening VERIFY-3 asked for, and it now matches Elysia's
  `inTableTransaction` in shape.
- **The job's liveness is now an explicit concept:**
  - `Attempt` (the `claimed_at` token) guards every status write;
  - `SessionLock` owns the heartbeat and the connection;
  - `Waiting::{Block, GiveWorkerBack}` makes the test-versus-background
    difference a named seam instead of a hidden mode;
  - `Ran::{Done, WaitsForTable, Superseded}` replaces the error-string ending.

  K22's "dead" and "frozen" cases now share one mechanism (Postgres timeouts).
- **Records carry their version through `RowWrite::Update`.** The check is in
  the one row-save path, so both the job and fixes get it.
- **Where the point and a half go:**
  - The re-check after a fix (K26) is still a whole-table pass in the request.
    That is a shallow module doing the most expensive work at the worst
    moment.
  - The requeue loop (K27) traded Postgres's fair queue for a hand-rolled one
    without keeping its order.
  - Error classification still matches on text in three places
    (`is_lock_timeout` twice, `map_lock_error`).
  - `rows_to_fix/mod.rs` grew to 1,622 lines (1,519 before) and still mixes
    workflow with views and export.
  - The frontend editor's version handling (K29) was not part of the seam.
  - Two of the new guards are untested (K31).
- **Compared with the others:** Loco now matches Elysia (8) on transaction
  discipline in Rows to fix, and is ahead of both on the frozen-worker path. It
  stays half a point behind for K26/K27 and the unpinned guards.

## The verifier's own notes

- **Two of my early failures were my own mistakes, not the build's:**
  - a review that auto-chose an existing table with matching columns, so I now
    pass `destination: new`;
  - a header match that missed the type tag on "Product Link".

  A V15 browser "pass" on an earlier draft ended before its PATCH completed. I
  re-ran it in a fresh editor and checked the stored values with psql.
- **The sabotaged binary for K19a** ran HTTP-only on its own port against my
  database. Its race went into a fresh table, RaceSab. I stopped it and
  deleted the binary right after.
- **A buffered masking pipe** cut the log of the first K23 sabotage run. I
  re-ran that sabotage on the job tests alone with line-buffered masking, and
  the hanging test was named.

## Cleanup

- Stopped every process I started, by PID: servers 27050, 35598, 41293, 33771,
  71543, sabotaged server 70103, workers 33780, 34198, 71552 and 71826. Port
  free.
- Dropped `fb2_loco_t_v4chk`. Each `scripts/test.sh` and `e2e.sh` run dropped
  its own database. I checked after the killed K23 runs that no
  `fb2_loco_t_*` database of mine remained.
- Ran `cargo clean` in the clone, then deleted the whole scratch folder: the
  clone, the copied binary, the env copy, the password file, the venv, the
  generated files, logs and screenshots. No screenshot was saved in any git
  worktree.
- The builder's checkout and `fb2_loco` were not touched.
