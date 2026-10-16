# Verification 3: v2-adonis, final checkpoint (slices 5–7, and G1–G6)

Checked: `featherbase-stack-implementations/v2-adonis`, commit **1608773**, cloned fresh
into a scratch folder of my own. The builder's checkout and `fb2_adonis` were never touched.
`.env` was made by `cp` of the secrets file plus the non-database keys of `.env.example`.
Only `DB_DATABASE` and the database name in `DATABASE_URL` were changed with sed (to
`fb2_adonis_t_v3chk`), and nothing in it was printed.

My people were inserted with scrypt hashes of passwords I generated; the seeded ones were
never used:
- Vera, an admin;
- Ed, who may create tables in Purchasing (editor on some tables, owner of his own);
- Vi, a viewer;
- Mo, with month/day dates, New York time and the US;
- Ada, who may add records but not edit them.

Rights were granted with SQL, since there is no access screen.

My workbooks were written with openpyxl and xlwt, not the builder's helpers. They include an
`.xlsx` hand-patched to carry what Excel writes and openpyxl can't: cached formula values, a
`#DIV/0!` error cell and formulas with no saved value. I drove the app through my own
Playwright Chromium and over HTTP with the session and CSRF cookie. The spec is the clone's
`openspec/` (tasks.md slices 5–7), compared read-only with `featherbase` commit 80c8cec.

Context: VERIFY-1, VERIFY-2 (G1–G6), DESIGN-REVIEW, the brief, and the decisions (V1–V11
binding). Date: 2026-10-03, 09:20–10:35 IST.

## Verdict: NOT YET

The hard parts hold, and hold well:
- **Crash recovery.** A `kill -9` of the worker at 5,000 of 50,000 rows showed Interrupted on
  the open page 31 s later, with nothing left behind. Run again from the page then finished
  "50,000 added" in 4.1 s.
- **The attempt guard.** A worker frozen mid-import (SIGSTOP), marked Interrupted, then
  thawed after Run again had a second worker waiting, committed nothing: one table and
  50,000 rows, not 100,000.
- **Two imports at once** into one table ran one after the other, both Done.
- **A table changed after the preview** gave "2 more rows went to Rows to fix because the
  table changed after the preview".
- **V10:** a fix during an import waited 5.2 s, then gave the exact sentence, and the
  browser kept the typed "8".
- **V11:** in three rounds of simultaneous same-key fixes, one was added and the other
  answered 200, waiting with "already exists".
- **V8:** a month/day viewer sees dd/mm cells as dd/mm.
- **Files:** `.xlsx` and `.xls` cells are stored exactly (percent 12.6, ₹1235.50, `00044`,
  `09:45:07.25`).
- **Update mode:**
  - a blank cell keeps the stored value;
  - keys match ignoring case and spaces;
  - the stored key's spelling stays (V7);
  - the typed confirmation is enforced over 1,000 rows.
- **Undo:**
  - a new table goes to the trash and comes back;
  - rows later added from Rows to fix are removed too;
  - "changed since" names the people;
  - undo is refused while links exist, including from a trashed table (Elysia's F24
    doesn't occur);
  - importing into a table with a Link column works (Elysia's F22 doesn't occur);
  - non-numeric ids are 404 (Elysia's F23 doesn't occur).
- **G1–G6:** all fixed.
- **The suite:** two full runs green (310/310, 177 s and 170 s). The hang fix works: a test
  that dies holding a lock fails the run in 33 s with exit 1, and its database is dropped.

What keeps it from ACCEPT is three Medium findings. None loses stored data, but each breaks a
binding decision or shows a person something untrue:

- **H1:** pressing Import after losing a right doesn't refuse (V6). The start silently
  changes the plan: "Update matching rows" runs as "Add every row", and "Add as a new column"
  becomes Skip, so that column's values are not imported and nobody is told.
- **H2:** the page of an **undone** import says "Interrupted <file>" and nothing else. Every
  history line links its file name there.
- **H3:** there is no "Queued" (V3, and V6 for Run again). A waiting import reads "Importing
  · Waiting for another import into Bulk V3 to finish", and a Run again "Importing · 0 of
  50,000 imported".

Each is a few lines. H4–H11 are Low.

There is also a process point the coordinator should know (H12): the clone's spec is the
pre-fold version (e6c0fd4), and 80c8cec has 40 more scenarios. Several of the Lows, and H1
and H3, are behaviours those scenarios state. The trace's "151 of 154" is measured against
the older set.

## Findings

Severity: High = wrong or lost data, or a flow a person cannot complete; Medium = a binding
decision or documented promise not kept, or a page that tells a person something untrue;
Low = cosmetic, advisory, or a test gap.

### H1 (Medium) Import after losing a right silently changes the plan instead of refusing

- **Steps (lost edit right):**
  1. Ed (editor on Products V3) uploads `v3-price.xlsx` and previews "Update matching rows
     on Code": "1 will be updated · 5 unchanged · 2 will go to Rows to fix".
  2. His edit right is removed (`can_edit=false`).
  3. He presses Import, i.e. `POST /imports` with `mode: 'update'`.
- **Expected:** V6, and the folded spec at 80c8cec line 387: "Pressing Import is refused only
  for what can no longer be done: a mapped column that is gone, a removed table, or **a right
  I no longer have**." So: 422, "You can't edit records in Products V3", nothing queued.
- **Actual:** 200. The import is stored with `mode = add` and runs: "0 added", all 8 rows
  sent to Rows to fix as "Code: “P-101” already exists" and so on. The person sees "Done · 8
  sent to Rows to fix" for a file that updated nothing.
- **Steps (lost column right):** Ed (with the column-change right on Bulk V3) maps City to
  "Add as a new column", previews, loses `can_change_columns`, and presses Import.
- **Actual:** 200. `import_columns` stores `City: skipped`, Bulk V3 gets no City column, and
  nothing tells Ed. For rows that were added, City's values would be silently left out,
  which the spec's "Never lose or silently change a value" forbids.
- **Also over the API:** Ada (add only) sends `mode: 'update'` → 200, run as add (1 added,
  7 waiting).
- **Cause:** `start` re-runs the review, and `chooseMode` (`app/imports/modes.ts:44`) falls
  back to an offered mode when the draft's mode isn't allowed. `planMapping`
  (`column_planner.ts:98`) does the same for `mapTo: 'add'` without the right. That fallback
  suits the review, which shows its choice; at start it should refuse.
- **Run time is fine.** Losing the right after start (my worker paused) gave Interrupted
  with "Stopped: you can no longer edit records in Products V3." But no test pins that check
  (sabotage S6).

### H2 (Medium) An undone import's page says "Interrupted"

- **Steps:** undo any import (I undid #3, Ed's update-and-add into Products V3). Click its
  file name on the table's Imports tab or the admin Imports page; both link to
  `/imports/3`.
- **Expected:** Undone, by whom and when, as the history line says ("Undone by Ed, 3 Oct
  09:41").
- **Actual:** a card titled "**Interrupted** v3-mixed.xlsx" with an empty body (screenshot
  taken). `inertia/pages/imports/show.tsx:47` reads `running ? 'Importing' : status === 'done'
  ? 'Imported' : 'Interrupted'`, so `undone` falls into Interrupted. And the interrupted block
  renders only for `interrupted`, so nothing else shows. No test opens an undone import's
  page.

### H3 (Medium) No "Queued" state (V3; V6 for Run again)

- **Steps:** Vera and Ed start a 4,000-row import into Bulk V3 within 27 ms of each other.
  Separately, press Run again on an interrupted import.
- **Expected:** V3, "An import waiting behind another on the same table shows 'Queued'"; V6,
  "Run again also shows 'Queued' until its job starts". The folded spec (80c8cec lines 411,
  439) says the same, and its data model has a `queued` status.
- **Actual (two imports at once):** the second line went:
  - "importing · 0" at 46 ms;
  - "importing · Waiting for another import into Bulk V3 to finish" at 796 ms;
  - importing 0 → 3,000 → done at 1,147 ms.
- **Actual (Run again):** "Importing · 0 of 50,000 imported". With no worker running, it
  stays like that, with no note at all.
- `imports.status` has no queued value. The serialisation is correct (an advisory lock per
  table, [O1]'s note); only the state and the word are missing.

### H4 (Low) The link-block wording isn't V3's

- **Steps:** undo Ed's `v3-suppliers-more.xlsx` import (5 rows added) while 2 rows of Orders
  V3 link to them.
- **Expected (V3, and 80c8cec "Other rows link to added rows"):** "2 rows of Orders V3 link
  to rows this import added."
- **Actual:** 409 `E_UNDO_REFUSED` "2 rows in Orders V3 link to these rows. Remove or change
  those links first." The dialog shows the same, and the confirm button is blocked. The
  behaviour is right, including when Orders V3 is in the trash: still refused, no 500. Only
  the sentence differs (the builder's Q23).

### H5 (Low, test gaps) Three rules survive sabotage of the full suite

All three behave correctly by hand; nothing guards them.

- **S3, V7:** the update writes the match column again (`values.delete(matchColumn.ref)`
  removed) → 310/310 pass. By hand, `p-101` updating P-101 kept "P-101", and `P-102 ` with
  equal values counted as unchanged. No test uses a key in another case for an update, and
  the clone's spec has no V7 scenario (H12).
- **S5, the attempt guard:** the final `UPDATE imports … WHERE attempt = ?` loses its attempt
  condition → 310/310 pass. The "woke up late" test sets the status, so only the status half
  is pinned (the same gap Elysia had). My SIGSTOP run shows the guard is what saves the data.
- **S6, run-time rights:** the runner's add/edit check replaced by `if (false)` → 310/310
  pass.

### H6 (Low) A waiting row that starts to fit shows no problem and no Save

- **Steps:** import `v3-dup.xlsx` (P-111 twice) into Products V3 as an update. Row 3 waits
  with "Code: is also in row 2". Once row 2 is saved, the [R4] recheck clears row 3's
  problems.
- **Actual:**
  - Rows to fix shows row 3 as "open · to update its record" with an empty Problem cell, no
    hint that it now fits, and no Save.
  - It is saved only by opening any cell's editor and pressing Enter with nothing changed
    (that worked: status `updated`).
  - The Problem filter still lists "is also in row 2", and choosing it shows "No rows here."
    The reasons list is read before the recheck persists.
  - The Import filter lists `v3-price.xlsx` three times, with nothing to tell the imports
    apart.
- 80c8cec's "A row that starts to fit" wants "Fits now" with "Save", never saved by itself.

### H7 (Low) A Link column's samples are record ids

- **Steps:** `v3-orders.xlsx`, with Supplier set to "Link to Suppliers V3".
- **Actual:** the Columns card shows samples "1 · 2 · 3", the matched records' ids. The table
  afterwards correctly shows "Supplier 1", "Supplier 2", "Supplier 3". The spec says links
  are "never matched by record id", and a person can't tell from "1 · 2 · 3" what matched.
  80c8cec has "Samples as they will be stored".

### H8 (Low) A frozen worker blocks Run again with no word

- **Steps:** SIGSTOP the worker at 4,000 of 50,000 into a new table. After 30.0 s it is
  correctly "Interrupted: … its worker stopped responding at 3 Oct 09:39". Start a second
  worker and press Run again.
- **Actual:**
  - Attempt 2 shows "Importing · 0 of 50,000" for as long as the frozen process lives (60 s
    here; unbounded in general). `pg_stat_activity` shows the frozen attempt
    `idle in transaction` holding the new-table advisory lock, and attempt 2 waiting on
    `pg_advisory_xact_lock`.
  - After SIGCONT, attempt 1 commits nothing and attempt 2 finishes. Correct, but only
    because the frozen process came back.
  - `idle_in_transaction_session_timeout` is set on test databases only
    (`tests/support/test_database.ts:47`), not for the app's connections.
- Setting it for the app's role or database (above the longest batch gap), or terminating
  the stale attempt's backend when the sweep marks it, would bound this.
- Related: an import started while no worker runs shows "0 of N imported" with no note
  (`stalledLine` needs `started_at`).

### H9 (Low) Assignable is not the same as able to fix

- **Steps:** on Bulk V3, whose waiting rows are update rows, Ada (add only) is in the
  assignee list. `POST …/assign` to Ada → 200 `{assigned: 1}`, then her fix → 403 "Access
  denied".
- **Assessment:**
  - V11 (Q27) accepted "add or edit" for assignment, so this is within the decision.
  - 80c8cec, though, says rows can be assigned only to people holding every right those rows
    need, with "Editing isn't enough to add".
  - The bare "Access denied" is a poor answer for someone a row was assigned to.
  - `fixersOf` re-spells the policy's rule in SQL, a second copy of "who can fix".

### H10 (Low) Times are shown to the minute, whatever the cells show

- **Steps:** `When`, with cells formatted `dd/mm/yyyy hh:mm:ss.000`.
- **Actual:** stored `2024-06-15 09:45:07.25+05:30` (`.xlsx` and `.xls`, correct), shown
  "15/06/2024 09:45". `dateFormat` keeps only the date part (`dd/MM/yyyy`).
- Decision 1f says the format sets "the display (order, and whether minutes or ms are
  shown)". V8 enforced the order part, which holds (see V8 below); the precision part does
  not. 80c8cec has "How precisely times are shown" and "I show seconds".

### H11 (Low) Cosmetics

- "1 row was updated; undo can't restore **their** old values."
- A blank comment answers "The body field must be defined" (VineJS default); 2,001
  characters → "The body field must not be greater than 2000 characters".
- Right after Run again, the page shows "Interrupted v3-50k.xlsx" with "0 of 50,000
  imported" for one poll.
- In development, an unknown module, import or assignee answers 404 "Row not found" with
  stack frames (dev-only, as at checkpoint 2).
- `npm ci` now reports 28 high advisories, all `braces`/`micromatch` reached through the
  `@adonisjs/*` packages: an advisory published after checkpoint 2, not a change in the
  build.

### H12 (Info, spec drift) The clone's spec is the pre-fold version

- The clone's `openspec/changes/import-excel-or-csv` matches `featherbase` e6c0fd4 plus the
  hand-added V10 scenario. 80c8cec also has:
  - 1e3e66e, the fold of V1–V7 and the builders' decided answers;
  - ecb0728, the .xls rewording;
  - 80c8cec, V10.
- Every file differs: spreadsheet-import by 189 lines, reading-cell-values by 37,
  rows-to-fix by 34, tasks.md by 19.
- The hand-added "Fixing while an import runs" matches in substance; only the punctuation
  differs ("; if that takes" against ", or, if that takes"). Its behaviour holds (V10 below).
- 80c8cec has 40 scenarios the clone lacks, and splits "An .xls file" into "where .xls is
  read / isn't read". I checked the ones with behaviour.
- **Built anyway:**
  - "A table changed after the preview" counting;
  - "Letter case and spaces in a key", "The stored spelling of the key stays" (V7);
  - "Waiting for another import" (as a note);
  - "A blank key when adding", "A file over 50 MB", "Only formulas without values",
    "Mostly numbers", "Other rows link to added rows" (wording aside, H4);
  - "A restored table's imports", "Changing the table during an import" (5.2 s, then the V10
    sentence, checked).
- **Not built:**
  - Queued (H3);
  - refusing lost rights at start (H1);
  - Fits now (H6), samples as stored (H7), time precision (H10);
  - editing isn't enough to add (H9);
  - "undoing an import into it is refused while an import runs": while my 50,000-row import
    into Bulk V3 ran, undoing the earlier update import #6 into Bulk V3 answered 200 and
    marked it undone. Undoing the running import itself is refused, "Only an import that has
    finished can be undone."
- The builder couldn't have built what its spec didn't say, except where a binding decision
  said it (V3 for H3, V6 for H1, V3 for H4). Bringing the clone's spec up to 80c8cec would
  make the trace measure the right set.

## Status of G1–G6 and the RecordStore fallback

| # | Was | Now | Evidence (my own files, as a user) |
|---|---|---|---|
| G1 | a choice suggestion its own values didn't fit | **Fixed** | 17 × `4`, `n/a` ×2, `twelve` → "Whole number · Mostly whole numbers · 3 of 20 don't fit", misfits "Row 19: n/a, Row 20: n/a, Row 21: twelve" |
| G2 | NUL in a CSV failed the whole import | **Fixed** | `nul.csv` → "1 will be added · 1 will go to Rows to fix", "Code: “x␀y” has a character that can't be stored"; a `PATCH` typing `a\u0000b` → 200, row still open with the same reason, no 500 |
| G3 | two 500s with frames | **Fixed** | Make Long text on a Whole number column → 422 "Only a Text column can become Long text."; a second start of one upload → 404 "This upload has expired. Upload the file again." |
| G4 | [R5] and [R6] unpinned | **Fixed** | Re-ran checkpoint 2's sabotages: the editor sending the latest prop's version fails "another person saves the row while my editor is open…" (browser); `isLatest` always true fails "R6: a reply to an older request is dropped…" (unit). The browser late-reply test stays green under that sabotage because the abort covers it, so the helper is pinned and its use by abort |
| G5 | inputs accepted silently | **Fixed** | `fill` without value → 422 "Type the value to fill with."; a stray column id → 422 "That column is not in this table."; currency `XXX`, phone `ZZ` → 422; module 999 → 404; header row 99999 → "The sheet has no row 99999; its last row is 25." |
| G6 | cosmetics | **Fixed** | formulas with no saved value → Text "No saved values"; preview groups "Quantity: has decimals · Rating: isn't a whole number · Supplier name: is blank" (value problems first); "Read me: no header row"; a column change during an import → 409 after 5.2 s with "An import into Bulk V3 is running; try again in a moment." |
| fallback | design §2.4 promised, not built | **Built and pinned** | `writeWithFallback` retries row by row in savepoints. Removing it fails both "Saved at the same moment" tests, which save outside the table lock as a future grid would. In today's app every writer takes the table's advisory lock, so two fixes run one after the other and the second sees the first through the normal check (V11 below) |

## New work, slices 5–7, against the scenarios

**Into an existing table (5.1–5.6).**
- **Products V3** (24 rows, Code the key):
  - City was suggested Single choice (3 values / 24 rows).
  - Price was suggested Currency "₹, as most cells show".
  - Discount was suggested Percent "0 decimal places".
- **`v3-price.xlsx`:**
  - The destination was suggested as "Products V3 (3 of 3 columns match)", with
    `Code→Code, Price→Price, Discount→Discount`.
  - Mode: "update" chosen ("Chosen because…" in the browser), Match rows on Code.
  - "Not in the file: Name, City".
  - Preview: "3 will be updated · 2 unchanged · 3 will go to Rows to fix", with groups
    "Code: matches no row in Products V3 (1)", "Code: is blank (1)", "Code: is also in row 4
    (1)", and "3 rows will be updated. Undo can't restore their old values." The button read
    "Import 5 rows".
- **Stored after the run:**
  - P-101 (file `p-101`): Price 201, **Code still `P-101`** (V7).
  - P-102 (file `P-102 `, equal values): version 1 (unchanged).
  - P-104 (Discount blank in the file): **kept 5**.
  - P-103: 303.
- **Fixes:**
  - The P-900 row with `p-106 ` typed → `updated` record 6, Code kept `P-106`.
  - The blank key with `P-107` → updated.
  - Corrected keys are matched again.
- **Update and add (Ed, `v3-mixed.xlsx`):**
  - "1 will be added · 1 will be updated · 1 will go to Rows to fix", "City: isn't one of
    the options (1)".
  - `chennai` stored as "Chennai".
  - Ed (no column right) is not offered "Add Kochi as an option"; Vera is ("Add Kochi as an
    option", 1 row). It added Kochi to the options and the row (`fixed 1`).
- **Typed confirmation (1,200 updates):**
  - Preview "1,200 will be updated", `confirmUpdates: 1200`.
  - Start without, or with "1000" → 422 "Type 1200 to update 1,200 rows."
  - "1,200" → done, 1,200 updated.
- **No row fits:** decimals into a Whole number Price → "No rows would be added or updated;
  all 1,200 would go to Rows to fix.", button "Send 1,200 rows to Rows to fix".
- **The browser walk** (`v3-mixed.xlsx`, update and add) read cleanly: the destination step
  lists "Products V3 (Purchasing, 4 of 4 columns match)" first; the Columns step has a
  "Goes into" select per column, the three modes and "Ignoring letter case and spaces. A
  blank cell keeps the stored value."; then "2 will be added · 1 unchanged", Import 3 rows,
  "2 added · 1 unchanged in “Products V3”".

**History and undo (6.1–6.3).**
- **The Imports tab:**
  - each line has file, who, when, counts, status and "3 of 3 left to fix";
  - the viewer (Vi) gets no Download, Undo or Remove table;
  - Ed's download is byte-identical to my upload (sha256);
  - Vi's download, undo warning and undo → 403;
  - Ed undoing Vera's import into a table he only edits → 403;
  - the admin Imports page → 403 for Ed, and lists everything for Vera.
- **Undo of an update-and-add import (#3):**
  - "This removes the 2 rows it added." / "1 row was updated; undo can't restore their old
    values." / "Vera changed 1 of the 2 added rows since.";
  - P-201 and P-202 (the latter added later from Rows to fix) are removed, and P-110 keeps
    its update (R2c).
- **Undo of a new table (#7, Ed's own):**
  - "This removes Suppliers V3 and its 18 rows." / "Vera changed 1 row since." / "2 rows
    waiting in Rows to fix are discarded.";
  - the table is in Ed's Trash, its page is 404 for Ed, and the admin page says "Suppliers
    V3 (table removed) · Undone {by Ed}";
  - a second undo → 409 "This import has already been undone.";
  - Restore → the Imports tab is back with both lines "Undone by Ed" (no Undo, no "table
    removed"), and the open rows are discarded with "import undone".
- **Run again on a Done import** → 409 "Only an interrupted import can be run again."

**People, rules and size (7.1–7.2).**
- **Rights at import time:**
  - Vi and Mo (no rights): the destination step is blocked with "You can’t create tables in
    Purchasing."; planning into Products V3 → "You can’t add or edit records in that table.";
    start → 422 with the same sentences; the table search gives none.
  - Ada (add only) is offered `["add"]` only.
  - Ed sees `canAddColumns false` on Bulk V3.
  - The over-the-API behaviour is H1.
- **Rights at run time:** H1's last bullet.
- **Assigning and comments:**
  - The assignee list on Bulk V3 is Ada, Ed, Siraj, Vera (no viewers).
  - Assigning to Vi → 422 "Vi can't fix rows in Bulk V3."
  - Vi can comment ("Vi was here", shown on Ed's row) but fixing, discarding and assigning
    are 403.
  - Ed's "Assigned to me" lists his 2 rows.
  - Ed's fix of an update row → `updated`.
- **Rows to fix as a person sees it:** the table changed after the preview and Fits now are
  above (H6).
- **Closing the browser mid-import:**
  - 50,000 rows started from the wizard; the header step answered in 843 ms;
  - the browser context was closed 87 ms after the click, on "0 of 50,000 imported";
  - Done, 50,000 rows, 3.3 s after the click, seen from a new session; the Imports tab line
    is "Vera, 3 Oct 09:45 · 50,000 added".

## The hard parts

| Probe | Result |
|---|---|
| Two imports at once (4,000 rows each, Vera and Ed into Bulk V3, 27 ms apart) | Serialised: A done at 910 ms; B "Waiting for another import into Bulk V3 to finish", then 0 → 3,000 → done at 1,147 ms; 8,000 rows. No "Queued" (H3) |
| Table changed after the preview (Ed adds `p-301`, `p-302` between Vera's preview of 5 new rows and her start) | "3 added in “Products V3”", "2 sent to Rows to fix", "2 more rows went to Rows to fix because the table changed after the preview"; both rows "Code: “P-30x” already exists" |
| A mapped column retyped between preview and start | Start re-plans against the current table and the run is consistent (V6: not refused); the runner's own retype check covers start→run |
| `kill -9` of the worker at 5,000 of 50,000 (new table, page open) | Interrupted on the page **31.1 s** after the kill: "The import stopped: its worker stopped responding at 3 Oct 09:38. Nothing was saved." with Run again. No table, no `data.t_*`, 0 waiting rows, 0 added-record rows. A new worker plus Run again on the page → "50,000 added" in **4.1 s**, attempt 2, 50,000 records and history rows; first row `K-1, Item 1, 1.5, 2020-01-02`, last `K-50000, 75000, 2025-06-23` as written; no Run again afterwards |
| Attempt guard (SIGSTOP at 4,000, Interrupted after 30.0 s, second worker, Run again, then SIGCONT the first) | The thawed attempt 1 committed nothing; one "Paused V3", 50,000 records, 50,000 history rows, attempt 2 done. Attempt 2 waited 60 s silently on the frozen attempt's lock (H8) |
| Real Excel cells, `.xlsx` (cached formula values, a `#DIV/0!` cell, formulas with no value) | `00000` → Text `00044`; `0.0%` → Percent 12.6 (1 dp); `"₹"#,##0.00` → Currency `1235.50`; `dd/mm/yyyy hh:mm:ss.000` → Date & time `09:45:07.25+05:30`; `=E2*2` → 20; the error cell → "Err: “#DIV/0!” is an Excel error"; no saved value → "NoValue: has no saved value" (12 rows wait; with both columns skipped, 12 added) |
| Real `.xls` (xlwt, BIFF8) | Same types and values: `00044`, 12.6, 1235.50, dates, Yes/No; a hand-written serial with .25 s stored `09:45:07.25` (xlwt itself truncates Python datetimes to the second, checked with xlrd); an `mm/dd/yyyy` column shown `02/12/2024` |
| V8 (Vera imports dd/mm cells; Mo, month/day, views) | Mo sees `11/02/2024`, `25/12/2024`, as the cells' format, not his order. Text dates: "Since" (has a 25) day/month for both; "Ambig" (all ambiguous) day/month when Vera imports (stored 2021-02-01) and month/day when Mo imports (2021-01-02) |
| V10 (fix while an import holds the table) | API: 409 after **5.2 s** "An import into Bulk V3 is running; try again in a moment.", row unchanged; group fix the same (5.1 s). Browser: the alert after 5.2 s, the editor still holding "8". After the import: the same fix → updated |
| V11 (two people fix two waiting rows to one key at once, 3 rounds) | Each round: one `added`; the other 200, open, "Code: “p-770” already exists", typed value kept |
| Closing the browser mid-import | Done, see above |
| Undo during an import | Undoing the running import → 409 at once; undoing an earlier import into the same table → 200 (H12) |

## Commands (fresh clone, Node 24.12, PostgreSQL 17)

| Step | Command | Result | Time |
|---|---|---|---|
| clone | `git clone … && git checkout 1608773` | clean | 0.4 s |
| install | `npm ci` | 855 packages; 28 high advisories (H11) | 7.2 s |
| env | `cp` secrets → `.env`, `.env.example`'s other keys appended, database name changed by sed; `node ace generate:key` | ok, nothing printed | 0.22 s |
| database | `createdb fb2_adonis_t_v3chk` | ok | — |
| migrate | `HOST=localhost node ace migration:run` | 10 migrations, schema classes regenerated, tree clean | 0.70 s |
| seed | `HOST=localhost node ace db:seed` | exit 0 | 0.64 s |
| typecheck | `npm run typecheck` | exit 0 | 4.5 s |
| lint | `npm run lint` | exit 0 | 5.0 s |
| tests ×2 | `HOST=localhost node ace test` | **310 passed**, exit 0, both runs; no database of mine left | 177 s, 170 s |
| trace | `npm run trace` | exit 0; 151 of 154 scenarios with a test, the 3 without are Automations (7.3); 62 tests name no scenario (regressions, [R5]/[R6], axe, Try-its, concurrency) | 0.16 s |
| try-it files | `HOST=localhost npm run try-it` | 8 files in `tmp/try-it/` | 0.63 s |
| Try-it 5 (browser, README text) | — | "Into Products (Purchasing)", "Not in the file: Name…", "7 will be updated · 3 unchanged", "7 rows will be updated. Undo can't restore their old values.", "7 updated · 3 unchanged in “Products”", P-104 Discount 5 | — |
| Try-it 6 | — | the undo warning "It added no rows, so nothing is removed." / "7 rows were updated; undo can't restore their old values." | — |
| Try-it 7.1 (viewer of Stock items) | — | Stock items not offered; "You can’t create tables in Purchasing." | — |
| git | `git status --porcelain` | empty after every step, the dev server and the try-it files | — |
| run | `HOST=localhost PORT=8193 npm run dev`, `HOST=localhost npm run worker` | login 200 within seconds | — |
| sabotage | 13 one-line breaks in a separate worktree | 10 caught, 3 not (table below) | 7–190 s each |
| hang fix | a throwaway test that dies holding `LOCK TABLE users` in an open transaction | "The app did not close in 10 s: a test left a database connection in use.", exit 1 in **33 s**, its database dropped | 33 s |

### Sabotage (worktree of my clone; each restored with git)

| # | One-line break | Caught? | By |
|---|---|---|---|
| S1 | update sets `col = v.col` (a blank overwrites) | yes | "A blank cell keeps the value" |
| S2 | `normalizeKey` keeps case and inner spaces | yes, 21 tests | "Each reason", "normalizeKey agrees…", "A repeated key is checked against the table", "A fixed row updates its record", … |
| S3 | the update writes the match column again (V7) | **no**, 310/310 | H5 |
| S4 | `remove` ignores linking rows | yes | "Q18: undo is refused while other rows link…" |
| S5 | the final Done update without `attempt` | **no**, 310/310 | H5 |
| S6 | no rights check at run time | **no**, 310/310 | H5 |
| S7 | a fix doesn't take the table's import lock (V10) | yes | "Fixing while an import runs" ×2 (functional, browser) |
| S8 | viewers assignable | yes | "Only people who can fix", "A viewer can't fix" |
| S9 | undo of a new table doesn't trash it | yes | "Undo a new table" |
| S10 | "more to fix" always 0 | yes | "The table changed after the preview" |
| S11 | no unique-index fallback | yes | both "Saved at the same moment" tests |
| G4-S8 | the editor sends the latest prop's version [R5] | yes | the browser editor-under-reload test |
| G4-S9 | `isLatest` always true [R6] | yes | "R6: a reply to an older request is dropped…" |

### The suite: is 3 minutes justified, is it flaky?

- **Flakiness.** I saw none:
  - 2 full green runs;
  - 5 full and 8 functional sabotage runs, in which every failure was the one the sabotage
    named;
  - other sessions' Adonis test databases were being created on the machine at the same
    time.
- **Where the time goes.** 15 tests take 113 of 173 s (65%):
  - the slice-7 Try-it, 21 s;
  - "a live worker keeps its heartbeat while a batch is slow", 18 s;
  - Run again, 11 s;
  - "A large file", 8 s;
  - six tests at 5–6 s, which are the deliberate 5 s lock timeouts and the kill and
    interrupted runs.
- **Is it justified?** Mostly; these are the tests that prove the hard parts. Two cheap
  savings:
  - make the heartbeat interval and the 5 s `lock_timeout` configurable for tests, saving
    about 30 s;
  - share one 50,000-row workbook build across the large-file tests.
- **The hang fix is sound:**
  - Postgres ends a dead test's idle transaction after 20 s;
  - the app gets 10 s to close;
  - the runner always exits, with the right code, and drops the database `WITH (FORCE)`.
  - Proven above: 33 s, exit 1, no database left.
  - One caveat, as Elysia's F30 found: `WITH (FORCE)` needs `pg_signal_backend` against
    another role's backend. The drop logs and carries on rather than failing the run, so a
    leftover database is possible but not a red run.
  - `fb2_adonis_t_1791e1f7`, with no connections, was on the server before and after my
    runs. It isn't mine and I left it.

## Code quality (`codebase-design` vocabulary)

**Score: 8 / 10.**

- **Deep modules, still deep after slices 5–7:**
  - `Importer` keeps its four entry points (`upload`, `review`, `findTables`, `start`) over a
    529-line module whose callers never see parse → plan → check;
  - `ImportRunner.run(importId, attempt)` is the whole run;
  - `RecordStore` (626 lines) hides insert/update chunks, the `UPDATE … FROM (VALUES …)`,
    "unchanged" by `IS DISTINCT FROM`, history rows and the unique-index fallback behind
    `check`, `save`, `remove` and `linkedFrom`;
  - `ImportHistory` (289) holds lines, download, undo and run again;
  - `TableCatalog` holds DDL and the trash.
- **The one module to watch is `RowsToFix`** (831 lines, ten static entry points: `hold`,
  `list` with the recheck, `offers`, `edit`, `groupFix`, `discard`, `assign`, `comment`,
  `export`, `retry`). It is cohesive by data but not by job. It would split cleanly into the
  write path (`hold`, `retry`, `edit`, `groupFix`) and the views (`list`, `offers`,
  `export`), which is also where H6's stale filter list comes from (`reasonsOf` runs before
  the recheck persists).
- **One row-save path.** `RecordStore.save` has exactly two callers, `runner.ts:172` (the
  import) and `rows_to_fix.ts:718` (a fix, through `retry`), and no other code writes a
  runtime table. Undo deletes through `RecordStore.remove`, so history is written there too.
  [R9] holds.
- **Rights live in Bouncer policies**, with per-row-action `RowToFixPolicy.fix` [R12],
  `ImportPolicy` for download, undo and run again, and history lines asking the policy, so
  nothing is spelled twice there (unlike Elysia's F31). Two leaks:
  - `fixersOf` re-spells "who can fix" in SQL (H9);
  - `chooseMode` and `planMapping` turn a disallowed choice into an allowed one. That is
    right for the review's default but wrong for `start`. The seam is in the wrong place:
    `start` should validate the draft against rights, not re-normalise it (H1).
- **Concurrency is the build's strength:**
  - one lock order written once (advisory lock → metadata `FOR SHARE` → DDL last → rows);
  - fixes take the same lock with a 5 s `lock_timeout` (V10);
  - `FOR KEY SHARE` on the import row against undo's `FOR UPDATE` [R8];
  - attempt-guarded claim, heartbeat and final update;
  - a sweep on read and on a schedule;
  - versions on waiting rows [R5] and revisions on review replies [R6].
  - All of it survived my `kill -9`, SIGSTOP/SIGCONT and race probes.
  - The gap is H8: nothing bounds a frozen worker's open transaction outside tests.
- **Framework-native, and the hand-rolled list matches the code.** I found each item where
  FRAMEWORK-USAGE says it is:
  - the advisory lock in `tables/table_lock.ts`;
  - heartbeat, attempts and sweep in `imports/status.ts` and `sweep.ts`;
  - the fallback in `record_store.ts:500–537`;
  - the Excel→Luxon date format in `values/date_format.ts`;
  - the 1–9-digit route matcher;
  - the `FOR KEY SHARE` raw statement;
  - the throwaway database and free port in `bin/test.ts`.
  - The one thing missing from the list is the test databases'
    `idle_in_transaction_session_timeout`, which is part of the hang fix.
  - VineJS answers every malformed body with field messages; Bouncer, Drive,
    `@adonisjs/queue` with dedup per attempt, the scheduler and `usePoll` are used as
    documented.
- **Tests assert outcomes**, through HTTP and real workbooks: 10 of 13 sabotages were caught,
  each by the test for the broken rule. The three misses are H5.
- **Honesty.** progress.md's account of the hang, design.md §2.4's fallback, Q26–Q28 and the
  commit messages naming their sabotages match what I found. The one overstatement is
  README slice 7 step 3 ("Within about 30 s the import page says 'Interrupted'"). That is
  true, but only with a viewer open or after the minute's sweep, since the sweep runs when
  someone reads the import.

## What to fix before accepting

1. **H1:** at `start`, refuse with the rights sentence when the draft's mode or an
   `mapTo: 'add'` isn't allowed, instead of falling back. Add a test that loses each right
   between preview and start.
2. **H2:** label `undone` on the import page ("Undone by <name>, <when>"), and test it.
3. **H3:** a queued state (or at least the word "Queued") for an import waiting on another
   import's lock and for Run again before its job starts, as V3 and V6 say.
4. Also: H4's sentence (V3 wording); tests for H5's three rules; bring the clone's spec up to
   80c8cec (H12) so the trace counts the right scenarios.

## Cleanup

- I stopped my web server (npm 59004 → `node ace serve` 59084 → server 59214) and my worker
  (npm 71177 → 71215) by PID. Worker 59082 and its npm parent 59006 were killed in the
  `kill -9` test, and the extra worker 72325 was stopped earlier.
- I dropped `fb2_adonis_t_v3chk`. The test runs dropped their own databases.
- I removed the sabotage worktree, the clone (including its `.env`), my workbooks, the venv,
  logs, screenshots and the generated-passwords file, by explicit path, from my scratch
  folder.
- The builder's checkout, `fb2_adonis` and other sessions' `fb2_adonis_t_*` databases were
  not touched.
- This file is written, not committed.
