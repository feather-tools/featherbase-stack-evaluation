# Verification 4: v2-django, the VERIFY-3 fix round (D24–D33, the five sabotage holes, F32)

Checked: `featherbase-stack-implementations/v2-django`, commit **460b4d1**. That is the round
b48fb73..460b4d1, 14 commits: e75a332 (D24/D25) to f01398f… 382f361 (D26–D33, X3/X10/X15/X17),
addf7b8 (docs) and 460b4d1 (F32). I cloned it fresh into `/private/tmp/claude-501/v4b-django`.
- I never wrote to the builder's checkout and never connected to `fb2_django`.
- **Database:** my own `fb2_django_t_v4bchk`.
  - The env file was copied with `cp`. sed changed only `DB_DATABASE` and the database in
    `DATABASE_URL`. I checked this by key with the password masked, and no credential was printed.
  - Every psql call went through a wrapper that refuses any database outside `fb2_django_t_*`
    (and `postgres`) and masks the password.
- **Users.** The seeded users' passwords were reset to one generated password, kept in a 0600 file.
  I added Vera (admin), Ed, Ad and Vic with `manage.py add_user`. Rights were set with
  `manage.py grant` and with SQL on `tables_tableright`.
- **Processes**, each started from the venv by PID:
  - Django `runserver` on :5591;
  - the imports worker (concurrency 4);
  - the maintenance worker;
  - Vite on :5592.
- **HTTP:** my own urllib client (cookie jar + CSRF, `X-Time-Zone: Asia/Kolkata`). Races use two
  threads behind a barrier, each its own person and session.
- **Browser:** my own Playwright scripts (the clone's install), headless Chromium, Asia/Kolkata.
  They use real `click()`, `fill()`, `press()` and `setInputFiles()`, two people in separate contexts.
- **Files:** all mine, made with openpyxl (write-only mode for the 30,000–50,000-row files).
- **Sabotage:**
  - 14 server sabotages, one at a time, in four git worktrees of my clone, each with its own
    test database. Each went through the full pytest and was restored with `git checkout`, and the
    tree was clean after each.
  - 2 client sabotages, through `pnpm e2e` (verify-3 and slice-4 specs) in the clone.
- Date: 2026-10-16, about 10:20–11:30 IST.

## Verdict: ACCEPT

D24, the one High, is fixed, and every reproduction VERIFY-3 described now behaves as the preview
said:
- **In the browser:**
  - The request still sends `{"choices":{}}`, but the snapshot now signs the destination, mode,
    match column and mappings the review resolved. Start imports from those.
  - Siraj's "Omegab" was created with its 3 rows. The look-alike table Vera made in between kept
    its own single row.
- **Over HTTP:**
  - A better match made after the preview is ignored: Stock was updated, and the newer table was
    not touched.
  - A previewed table removed before Import is refused with "Pricesh has been removed; start a new
    import.".
  - A removed mapped column gives "Notes no longer exists in Stock; start a new import.".

D25 is fixed:
- with the mode left at its default, losing Edit before Import gives 403 "You can't edit records
  of Big." (in the browser too);
- losing it while queued gives Interrupted with that sentence, and nothing is added.

D26–D31 are fixed, each checked as a person would see it. F32 is fixed: after `kill -9`, Run again
left Queued in **0.3 s** (VERIFY-3: 46.5 s). The attempt guard still holds when a frozen worker
thaws mid-retry. All five VERIFY-3 sabotage holes (X2, X3, X10, X15, X17) are now caught by named
tests. So are 9 of my 10 own sabotages on the new code. The sweep found no regression.

No High remains. Four new Lows (D34–D37), none blocking:
- **D34:** a few milliseconds of "Importing" before the table is held;
- **D35:** a wrong sentence for an undo during a new-table import that links to the table;
- **D36:** the D31 version predicate is unpinned;
- **D37:** sentence duplication grew slightly.

## Commands

| Step | Command | Result | Time |
|---|---|---|---|
| clone | `git clone … && git checkout 460b4d1` | clean | <1 s |
| env | `cp …/secrets/fb2-django.env server/.env`; sed the database name only (checked by key, masked) | ok | — |
| dev db | `CREATE DATABASE fb2_django_t_v4bchk` via `postgres` | ok | <1 s |
| setup | `uv sync && manage.py migrate && manage.py seed`; `pnpm install --frozen-lockfile`; `npm ci` | ok | ~20 s |
| all checks | `./scripts/check.sh` | openspec 1 passed; trace OK (195 scenarios, 191 with a test, 1 n/a, 192 technical); no missing migration; **510 passed** (303 s); API client up to date; tsc clean; **30 passed** Playwright (2.0 min); "all checks passed", exit 0 | **7:20** (claimed ~7 min) |
| run | `runserver 127.0.0.1:5591 --noreload`; `procrastinate worker --concurrency 4 --queues imports`; `procrastinate worker --queues maintenance`; `vite --port 5592` | up in ~5 s | — |
| server sabotage | 14 × full `uv run pytest -q`, 4 worktrees at once | see Sabotage | 295–334 s each |
| client sabotage | 2 × `pnpm e2e e2e/verify-3.spec.ts e2e/slice-4.spec.ts` | see Sabotage | 55–69 s |
| clean rerun | `pnpm e2e e2e/verify-3.spec.ts` | 3 passed | 20 s |
| git | `git status --porcelain` after every sabotage | clean | — |

## D24–D33 and F32

| # | VERIFY-3 | Now | Evidence |
|---|---|---|---|
| D24 | Start re-chose the destination | **fixed** | **Browser:** Siraj uploads `omegab.xlsx` (Sigma/Tau/Upsilon) and sees "The new table “Omegab” will be in Purchasing." and "Import 3 rows". Vera then creates Greekb with the same columns. Siraj clicks Import: body `{"choices":{},"snapshot":…}`, Done "3 added", Omegab (id 9) has 3 rows, Greekb keeps 1. **HTTP:** the same with Omegah/Greekh. **Better match after the preview:** previewed into Stock ("1 will be updated"); Vera then made Pricesh, which a fresh review now suggests; Start gives "Stock · 1 updated" (S1 → 100), Pricesh still 1 row. **Removed:** previewed into Pricesh, Vera trashed it, Start gives 409 "Pricesh has been removed; start a new import.". **Mapped column gone:** Notes added to Stock, previewed (mapped to it), then removed with `schema.remove_column` (no screen, V21 Q22), Start gives 409 "Notes no longer exists in Stock; start a new import.", and no import line is made. |
| D25 | lost Edit while queued turned "Update" into "Add" | **fixed** | Big (50,000 rows, key Code); Asha holds view+add+edit and picks Big, mode left at the default "update". **Lost before Import:** 403 "You can't edit records of Big." (browser: "Update matching rows" checked by default, preview "2 will be updated", Edit revoked, Import 2 rows shows "You can't edit records of Big.", no "added", K-000010 unchanged). **Lost while queued** behind Vera's 50,000-row update ("0 of 50,000 imported"): Asha's line is Interrupted "You can't edit records of Big.", 0 rows to fix. |
| D26 | V15: hidden second update | **fixed** | Cat (P101–P110), update file with P105 twice. Preview "Code: is also in row 3 (1)"; import "3 updated · 1 sent to Rows to fix". The row keeps 'Code: “P105” is also in row 3', `fits_now: false`. Save answers 200 with the row still open and the same reason. An edit of Price keeps it too. P105 stays "Item 5a / 305", version 2. Changing the key to P107 updates P107 ("Item 5b / 406"). **Browser** (`p108 ` repeated): the row shows the reason with no Save and no "Fits now". |
| D27 | V11 loser "Fits now", no reason | **fixed** | 30 edit-vs-edit rounds ("Z-i" vs "z-i ") and 30 Save-vs-Save rounds (rows Ed made fit as "S-i"/"s-i"), at a barrier: in 60 of 60 the winner was added and the loser answered 200 `open`, `fits_now: false`, 'Ref: “…” already exists'. 61 records, 61 distinct keys, no 500. |
| D28 | export of 50,000 took 434 s | **fixed** | One import's 50,000 waiting rows: 200, 1.45 MB, **3.57 s**, 50,001 sheet rows (header Row, Reason, Code, Name, Price). All 100,000 open rows: 7.48 s. |
| D29 | no Updated, no action | **fixed** | **Browser,** an update-mode waiting row in Cat shows "to update its record". Fixing Price with Enter makes the row show "Updated", with no "Added" anywhere. The Status options are Open/Added/Updated/Discarded, and the Updated filter lists the row. P102 is stored as 202. |
| D30 | table changeable while the file is read | **fixed** (but D34) | A 50,000-row update into Big, with the worker SIGSTOPped 1.54 s after "Importing 0 of 50,000". pg_locks shows the table's import lock held. Add column gives 409 "An import into Big is running; try again in a moment." in 0.01 s, and undo gives the same 409 in 3.14 s. After SIGCONT, Done. |
| D31 | updates without a version check | **fixed** | 20 rounds of two update rows (from two imports) for the same Cat record, fixed at once by Siraj and Vera. All 40 answered "updated", one after the other. History: 40 entries, 0 repeated versions, and every "before" equals the previous "after" (P101: 301→2000, 2000→1000, 1000→1010, 1010→2010). The stored values equal the last "after". The later writer wins with a correct history; no change is lost silently. |
| D32 | rough edges | **fixed, one item partly** (D35) | (1) A fix sent while a 50,000-row import holds Stock gives 409 after 3.13 s, "An import into Stock is running…". The returned row is checked as it now is (`fits_now: true`, "S3" kept), and the list shows the same. (2) The update-only undo reads "This import added no rows, so undo removes nothing." plus "4 rows were updated…". (3) An undo while an import into the existing OrdersQ (linking to LinkQ) runs gives "An import linking to LinkQ is running; try again in a moment." (3.10 s). A *new-table* import linking to LinkP still gives the wrong sentence (D35). (4) In the browser, a new comment shows "Siraj 16 Oct 10:40" at 10:40 IST. (5) Round all 3 on update rows gives `{"saved": 3}`. |
| D33 | sabotage holes, partial tests | **fixed** | X2, X3, X10, X15 and X17 are all caught (below). New tests pin the partial scenarios (28d56c0, 382f361). |
| F32 | Run again waited ~1 min after kill -9 | **fixed** | New table Kill50k: `kill -9` of the imports worker at "15,000 of 50,000". 0.5 s later the line reads Interrupted "The server stopped during the import. Nothing was saved.", with `can_run_again`. The table, column and rows-to-fix counts are unchanged, and there is no Kill50k. The Procrastinate job is already `failed`. With a new worker, Run again **left Queued after 0.3 s**: 0 → 500 → … → 50,000 → Done in 9.6 s, "50,000 added", 50,000 distinct keys, attempt 2. |
| guard | a frozen worker that thaws writes nothing | **holds** | W1 SIGSTOPped at "11,000 of 50,000" (Frozen50k), then W2 started. At +302 s the stall rule gives Interrupted, and the maintenance log reads "job 60 finished as failed" (`finish_job`). Run again went to W2 and was at 5,000 rows after 5 s. W1 was then SIGCONTed: it ended with "the connection is closed" and Procrastinate's "Job was not found or not in "doing"", and wrote nothing. The retry gave "50,000 added": one Frozen50k, exactly 50,000 rows, attempt 2, job 68 `succeeded`. |

## Sabotage

| # | Change | Caught by |
|---|---|---|
| X2 | the job's run-time rights re-check skipped (existing table) | `test_start_keeps_the_preview::test_edit_lost_while_queued_interrupts` |
| X3a | V7: the job's update writes the match column | `test_existing_tables::test_letter_case_and_spaces_in_a_key`, `test_an_update_keeps_the_keys_spelling` |
| X3b | V7: a Rows to fix update writes the match column | `test_update_rows::test_a_corrected_key_is_matched_again`, `test_a_fixed_update_row_keeps_the_keys_spelling` |
| X10 | V13: "Import into" offered without the view right | `test_import_into_needs_the_view_right` |
| X15 | V16: undo's updated count includes added records | `test_history::test_updated_count_leaves_out_added_records` |
| X17 | the client's editor sends the refetched version (`newest.version`) | e2e `verify-3 › a refetch under my open editor never lets my save overwrite another's (item 23, X17)` (also failed: the D29 browser test; the clean rerun passes, 3/3) |
| S1 | **snapshot contents:** Start ignores the signed resolved choices | 4 tests, including `test_a_table_made_after_the_preview_doesnt_take_the_rows` and `test_a_better_match_made_after_the_preview_is_ignored` |
| S2 | **snapshot signature:** the choices-hash check dropped | `test_import_the_rows::test_start_checks_the_snapshot`, `test_metadata_that_must_fit_its_fields` |
| S3 | **D31 lock:** `select_values(..., for_update=False)` | `test_update_rows::test_an_update_reads_its_record_locked` |
| S3b | **D31 version predicate:** `AND version = %s` replaced by an always-true clause | **not caught** (D36) |
| S4 | **D30 hold:** the file parsed before the table lock | `test_the_table_is_held_while_the_file_is_read`, `test_history::test_undo_while_a_linking_import_runs` |
| S5 | **finish_job** returns at once | `test_liveness::test_run_again_after_a_kill_starts_at_once` |
| S6 | D26: `_still_repeated` without the update case | `test_update_rows::test_a_repeated_key_in_an_update_waits_until_changed` |
| S7 | D27: the lost-race re-check skipped | `test_update_rows::test_the_losing_fix_keeps_a_reason[edit]` and `[save]` |
| S8 | D32: an undo during a linking import says "An import into …" | `test_history::test_undo_while_a_linking_import_runs` |
| S9 | **D29 labels:** an updated row rendered "Added" (client) | e2e `verify-3 › … once fixed shows Updated (D29)` |

- **VERIFY-3's five holes: 5 of 5 caught.**
- **My own on the new paths: 9 of 10 caught.** The survivor, S3b, is redundant while the row lock
  stands (S3 is caught), so it is a test gap, not a defect.

Each pytest run took 295–334 s with four at once, and each worktree was clean afterwards.

## Regression sweep

| Check | Result |
|---|---|
| Clean import | 40 rows into the new table Clean40: preview "40 will be added", then "40 added". Types Name text, Code text, Rating whole_number, Active yes_no. |
| Messy file, then fixes and Fill all | 30 rows into Messy (Name required, Qty whole number). Preview "17 will be added · 13 will go to Rows to fix" with groups "Qty: isn't a whole number (4)", "Qty: has decimals (3)", "Name: is blank (6)". Import: 17 added, 13 sent. A hand fix x → 7 was added. "Round all 3" gave `saved 3`. "Fill all with…" "Unknown" gave `saved 6`. 3 rows are left with 'Qty: “x” isn't a whole number'. 27 records. |
| Update mode, then undo | Update and add into Clean40 ("1 will be added · 2 will be updated", then "1 added · 2 updated"). The undo warning reads "This removes the 1 row this import added." and "2 rows were updated; undo can't restore their old values". After the undo: "Undone by Siraj, 16 Oct 10:47", 40 rows, and C-001 keeps its updated name. |
| 100 edit-vs-Save races (RaceK100, keyed) | On 50 rows Ed (edit only) made the row fit; then Siraj's Save raced Vera's edit at one version. Fits rows: Save won 32 (edit 409 "This row has already been fixed…") and the edit won 18 (Save 409). Plain rows: Save 200 `open` with edit 409 "Siraj changed this row…" 33 times, and the edit won 17 (Save 409). **67 records for 67 added rows**, 0 deadlocks, 0 500s. |
| Two imports into one table | Siraj then Vera (0.3 s apart), each 40 updates into Clean40: claimed in start order (49 at 10:47:43.85 < 50 at 10:47:44.20). The final values are B's, as the start order requires. |
| Also seen along the way | 50,000-row new table "50,000 added" in 13–17 s. The D29 preview recomputes correctly after a mode change. The `check.sh` suite stays green. |

## New findings

Severity as in VERIFY-3: High = wrong or lost data, or a flow a person cannot complete.

### D34 (Low): a few milliseconds of "Importing" before the table is held

- **Steps:** SIGSTOP the worker 0.02 s after its line first reads "Importing 0 of 50,000".
- **What happened:** only the run lock was held. Add column (200) and the undo of an earlier
  3-row import into Big (200) both went through. The job then planned against the table as it was
  and finished consistently.
- **Why:**
  - `_claim` writes "Importing" before `_work` opens its transaction, reads the import, builds the
    link lookups and calls `lock_import_exclusive`.
  - The gap is milliseconds, against about 8 s before the fix. A lock wait behind a fix's shared
    lock would also show "Importing" while waiting.
- **Suggestion:** claim inside the data transaction after the lock, or accept it as is.

### D35 (Low): undo during a *new-table* import that links to the table names the wrong import

- **Steps:** LinkP has an add import (L-6, L-7). Vera imports a 30,000-row new table OrdersL whose
  Part column is Link → LinkP. Undo LinkP's import while it runs.
- **What happened:** 409 after 3.09 s, "An import into LinkP is running; try again in a moment.".
  Nobody is importing into LinkP.
- **Why:** `undo._running_message` looks for running imports into tables whose columns link to
  LinkP. A new table's columns don't exist outside the job's transaction yet, so it falls back to
  `RUNNING`.
- The existing-table case is right ("An import linking to LinkQ…").
- V16 only *allows* the linking sentence, so this is wording only.

### D36 (Low, tests): the D31 version predicate is unpinned

- Replacing `WHERE id = %s AND version = %s` with an always-true clause passes all 510 tests.
- The row lock (`FOR UPDATE`, which is pinned) makes it redundant today. Nothing checks the
  update's row count, either: an update matching 0 rows would silently write nothing while history
  records a change.
- **Suggestion:** assert the row count in `update_rows`, or drop the predicate.

### D37 (Low, code): the refusal sentences are now written in more places

- "An import into <table> is running; try again in a moment." is 4 literals (was 3).
- "…no longer exists in …; start a new import." is 4 (was 3).
- "<table> has been removed; start a new import." is 3.
- `start.py` still picks 403/409 by `reason.startswith("You can't")`.

### Observations, not findings

- **The D25-style seam in reverse is closed.** `prepare(..., previewed=True)` takes the signed
  table even if the person can no longer see it. The rights sentences then decide, so nothing
  more is revealed.
- **D31's behaviour is "the later writer wins, history correct".** That is what VERIFY-3 asked.
  Loco refuses the second fix instead. Both meet the spec.
- **A plain (non-fitting) Save bumps the row's version.** So a racing edit is refused as "Siraj
  changed this row…". This is unchanged since VERIFY-3, which accepted it.

## Scenario coverage

`python3 scripts/trace.py` reports 195 scenarios, **191 with a test**, 1 n/a and 192 technical
tests. The four without a test are the same as before: the three Automations scenarios (7.3 waits,
V21 Q23) and the `.xls` one, which is n/a under V17. **191/195 is confirmed.** The new tests name
the VERIFY-3 findings, and 15 of 16 sabotages fail a named test.

## Code quality: **8 / 10** (up from 7.5)

- **The review/Start seam, VERIFY-3's main criticism, is now deep in the right place.**
  - `resolved_choices()` takes every default the review resolved and signs it into the snapshot.
  - `with_resolved()` folds it back into the choices at Start. The stored `Import.choices`, the
    job and Run again then all see one explicit mode, destination and mapping.
  - The fix is about 50 lines in one module, rather than defaults spread across callers.
  - The `previewed` flag on `prepare()` is a small wart: two meanings for one function.
- **The job is still the strongest of the four builds.**
  - The attempt guard, run lock and stall rule all hold.
  - `finish_job` closes F32 at both places a line becomes interrupted (the read-side `state()` and
    the stall rule), and only once nothing runs the line.
  - The file is read under the table hold.
- **One row-save path, now with a locked read.** The version predicate is ornamental (D36).
- **Rows to fix:**
  - The D26 and D27 fixes are small and local, and they are tested in both the edit and Save paths.
  - `service.py` is at 756 lines and still mixes rights, checking, persistence, the race
    re-check, group fixes and presentation.
  - Reason text still drives behaviour: `code_of` and `rsplit(" ", 1)` recover the row number for
    V15. The new `LOST_RACE` problem adds one more synthetic reason.
- **The client** renders action and status from the server's fields. The row requests now carry
  the browser's headers. X17 and D29 are both pinned by browser tests that fail when sabotaged.
- **Duplicated sentences:** slightly worse (D37).
- **Compared with the others:**
  - It is level with **Elysia (8)** and **AdonisJS (8)**. It has the best job and liveness of the
    four, and its seam is now as sound as theirs.
  - It is above **Loco (7.5)**, with stronger concurrency discipline (D27 and D31 hold, and the
    races are clean).
  - What keeps it from 8.5 is the width of the Rows to fix service and the sentence duplication.

## The verifier's own notes

- **My script mistakes, corrected:**
  - My first `big.xlsx` matched Stock (same headers), so the first D25 run went into Stock. I reran
    it with Big as a new table and chosen explicitly.
  - The first browser D24 file matched an earlier table of mine; I switched to fresh headers.
  - One D29 text read caught the preview before it re-rendered. A timed recheck showed it
    consistent.
- **Load.** The client sabotage e2e runs happened while four pytest runs were going.

## Cleanup

- I stopped my own processes by PID:
  - Django 34641;
  - maintenance worker 34643;
  - Vite 34644;
  - the imports workers 34642 (killed by the F32 test), 45762 (W1) and 46057 (W2).
- I dropped `fb2_django_t_v4bchk` and the test databases of my clone and four worktrees.
- I removed the four worktrees, then the clone (with its `.env` copy) and my aux folder (password
  file, generated files, scripts, logs, screenshots).
- The builder's checkout and `fb2_django` were not touched.
