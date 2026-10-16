# Design review: v2-adonis (commit 9dd81dc), Import from Excel or CSV

Reviewed: design.md, FRAMEWORK-USAGE.md, docs/spec-questions.md, docs/progress.md, the spec (config, CONVENTIONS, proposal, data-model, research, tasks, prototype, the three specs), the owner's decisions, and the earlier Adonis build's verification reports (runs/07/adonis/VERIFY-7, -8). I also unpacked `@adonisjs/queue` 0.6.2 and `@boringnode/queue` 0.6.0 to check the stall, heartbeat, dedup and `failed()` behaviour the design relies on.

## Verdict: APPROVE WITH CHANGES

The architecture is right and unusually well thought through: one transaction per import with DDL inside it, progress outside it, a pure review that is re-run and re-checked at start and at run, one RecordStore for import and fixes, Bouncer rebuilt in the worker, physical names from ids. The changes below are mostly about pinning down races and lock modes the prose waves at, and about the two things that sank the earlier builds (an editor under a reload, late replies).

## Required changes (ranked)

1. **Run markers must be autocommit, and Run again / second delivery must be race-free.** The design lists `started_at` under "outside the transaction" but §2.3 step 1 reads as if it is inside. If `started_at` is set inside the import transaction, a killed worker rolls it back, the stalled redelivery sees NULL and silently re-runs; and any write to the `imports` row inside the transaction holds a NO KEY UPDATE row lock that blocks the autocommit progress writer for the whole import. State it: the `started_at` claim, the Interrupted mark, and progress are three autocommit statements; the import transaction touches the `imports` row only in its final statement. Then: (a) `runAgain` must be `UPDATE imports SET status='importing', started_at=NULL WHERE id=? AND status='interrupted' RETURNING id`, dispatching only if a row came back. `.dedup()` only dedups while the earlier job is `pending`/`delayed` (verified in `knex_adapter.js` `#pushWithDedupTxn`), so a double "Run again" after the first job went active would push a second job, which then marks the running import Interrupted. (b) The second-delivery mark is `UPDATE imports SET status='interrupted' WHERE id=? AND status='importing'`. (c) Set `worker.stalledThreshold` explicitly (default 30 s, heartbeat at half of it; it is a `setInterval` in the worker, so every batch must await I/O or the loop starves it). (d) A job that stalls a second time is deleted with no `failed()` call (verified in `recoverStalledJobs`), and a worker that never restarts never recovers anything, so an import can sit at "Importing" forever: add a scheduled sweep that marks `importing` imports with no progress write for N minutes and no pending/active job as `interrupted`, or at least show "no progress since <time>" on the line.

2. **Move the DDL to the end of the run (Q15).** `ALTER TABLE … ADD COLUMN` takes ACCESS EXCLUSIVE until commit, so with DDL as step 3 the table (reads, Rows to fix rechecks, other people's saves) is blocked for the whole import. Reorder: take the advisory lock and the metadata `FOR SHARE`, load the file, read every cell, resolve links and run `check`; only then CREATE/ALTER, write the batches, write counts, commit. The exclusive window becomes the write phase (seconds for 50,000 rows). Write the lock order once and apply it everywhere: advisory lock → metadata row → DDL → rows; a column change takes the metadata row `FOR UPDATE` *before* its DDL. Drop or lengthen `lock_timeout = 5s` on import DDL: failing a 50,000-row import because a reader held ACCESS SHARE for five seconds is the wrong trade; readers' queries are short.

3. **"<n> more rows went to Rows to fix because the table changed after the preview": don't compute it as a difference of counts.** A change can fix some rows and break others (Email made optional, City made required) and the difference is then wrong in either direction; it is an exact `<n>` in a THEN. At `start`, store the preview's failing row numbers on the Import (jsonb array, at most 50,000 ints) and count rows that fail now and were not in that set. Add to Q12: a mapped column removed or retyped since the preview stops the import as Interrupted with a reason.

4. **Say where rechecked problems live.** `list` rechecks rows before showing them, but "Filter by problem", "Fix a group at once" (all rows with that problem), the group-fix selection and the export read the stored `problems`. Row 9 would show "already exists" while the filter still treats it as "is also in row 3". Decide: the recheck in `list` persists its result (an idempotent UPDATE of `problems` and `matched_record` per row shown; two people listing at once race benignly), and filters, group fixes and exports read the persisted value. Or recheck on write events. Either way, one rule, written down.

5. **Guard the cell editor against a reload under it (the exact FAIL O/P/Q/R of the earlier Adonis build).** The editor captures the row's `version` when editing starts and sends that version, never the latest prop; a list refresh (poll, after another person's fix, after a group fix) never replaces a row under an open editor nor the version it will send; on `StaleRowToFix` the editor closes, the row is shown as it is now with the Q14 notice, and the typed value is kept in the editor for retry. Add a browser test for it in slice 4 (edit open, another session saves the row, then Enter).

6. **Late review replies: cancellation alone is not enough.** Add a monotonic `draftRevision` to every review request, echo it in `Review`, and have the page discard any response whose revision is below the latest sent. Cancel races with a response already on the wire, and a stale response rendering for one frame is the "lost first click" again. Also confirm the request helper named (`useHttp().cancel()`) exists in the Inertia version the kit ships; if not, `router.visit` with `onCancelToken` plus the revision.

7. **Suggestion and reading disagree on "fits" for Percent, Currency and Phone, so one `fits` per reader can't serve both.** The suggestion table says Percent fits "an Excel percent cell" and Currency "an Excel currency cell", but reading says a plain number or a text number into Percent fits. With one shared `fits`, every numeric column is suggested as Percent (order 2 beats Whole number at 5). Give each reader `read` and, where it differs, `looksLike` for the suggestion; list the types where they differ. Define the Phone reading rule as the suggestion's regex ("12" doesn't fit, "044-2345 6789" fits), since the values spec gives only examples.

8. **Name the lock modes for undo, fix and run; refuse Undo while importing.** `SET status='undone'` takes NO KEY UPDATE, which does not conflict with the KEY SHARE the fix's FK insert takes on the same `imports` row, so a fix can add a record after undo has read the Added record list and that record survives the undo. Undo: `SELECT … FROM imports WHERE id=? FOR UPDATE` first, and refuse when status is `importing`. Fix: `SELECT … FOR KEY SHARE` on the import row at the start and check status, then the row to fix `FOR UPDATE`, then the record. Run: the advisory lock then the import row.

9. **Links versus undo's deletes, and RecordStore as the single write path.** Link columns are `bigint` with a foreign key; undo deletes the added records, so either the FK fails the undo or (`ON DELETE SET NULL`) links are blanked silently, which "Never lose or silently change a value" forbids. Decide `ON DELETE RESTRICT`, have the undo warning say "<n> rows in <table> link to these rows" and block, and raise it as a spec question. Route the delete through `RecordStore.remove(recordIds, by, note)` so history is written and undo isn't a second write path.

10. **Bound the web process.** `review` runs parse → suggest → `RecordStore.check` over 50,000 rows for every wizard interaction, in the Node web process, blocking the event loop for every user; and the parsed-workbook cache holds about 190 MB per upload with no bound stated. Make `Review` lazy per step (the preview's `check` only on the preview step), memoise the per-(upload, sheet, header) column analysis alongside the parsed workbook, cap the cache by items and TTL, debounce in the browser, and measure in slice 1 with a 50,000-row file.

11. **One `normalizeKey()`** used by RecordStore's in-batch and against-table comparisons and by the generator of the unique-index expression, so the three can't drift. Links match "ignoring letter case" only (the spec says nothing about spaces there); don't reuse the key rule for them. Q2 as proposed.

12. **Policies per row action in Rows to fix, and server-built upload keys.** Fixing an `add` row needs addRecords and an `update` row needs editRecords (18a: import never grants what the grid wouldn't); `RowToFixPolicy.fix(row)` takes the row. `review`/`start` build the pending key from `me` and the uuid; a client never supplies a Drive key.

## Optional improvements

1. Use the blocking `pg_advisory_xact_lock` after writing the "Waiting for another import into Products to finish" note, and drop the one-second retry loop.
2. Let `RecordStore.save` open its own transaction when none is passed (the one-row fix path stops managing `trx`), and split `importer.ts` internally into header finder, destination ranker and column mapper behind the same four-method interface, so it doesn't become the god file.
3. Phone tidying: try libphonenumber-js `parsePhoneNumber(text, country).formatInternational()` when the number is valid for the country, falling back to the simple rule; the spec's own example "+91 98000 40001" has libphonenumber's grouping, the design's rule would give "+91 9800040001".
4. Add the dedup columns migration (`QueueSchemaService.addDedupColumns()`, required before `.dedup()`; verified) to the plan, and pin `@boringnode/queue` too, since `@adonisjs/queue` depends on `^0.6.0`.
5. Vendor the SheetJS tarball under the repo (or record its integrity hash and say `npm ci` needs cdn.sheetjs.com) so a fresh clone is reproducible.
6. Typed confirmation: the server compares the typed number with the count it computes at `start`; when the recount differs, refuse with "The table changed; preview again" rather than starting with a different number than was typed.
7. Limit or paginate "See which values don't fit" in `Review`; a bad 50,000-row column lists thousands of rows.
8. Give Q13 a round-trip test (undo a new table, restore from trash, the import line loses "table removed", the rows to fix come back).

## The 17 spec questions

| Q | Status | Recommendation |
|---|---|---|
| Q1 rights set with role presets | Builder's proposal is right | Foundation choice; record it in design §8 as done and move on. |
| Q2 key/unique compare ignoring case and spaces | Spec answers matching ("Add or update rows"); extension to "is also in row n"/"already exists" is the builder's, and right | One `normalizeKey()`; links ignore case only. |
| Q3 NUL in a CSV cell | Builder's proposal is right; needs a spec addition | Owner adds "has a character that can't be stored" to the reasons table. |
| Q4 first sheet "with data under a header" | Builder's proposal is right (header with ≥2 filled cells and ≥1 row below) | Owner folds it into "Choose a file" so "Read me" stays excluded by rule, not by luck. |
| Q5 key column always required and unique | Owner decision needed | Say yes: a blank key fails in every mode with "Code: is blank". |
| Q6 reading text typed into a waiting row | Builder's proposal is right | Add the fallback: a column with no import column uses the fixer's profile settings. |
| Q7 date with a time into a Date column | Builder's proposal is right | Doesn't fit unless the time is 00:00. |
| Q8 how dates and times are shown | Owner decision needed | Builder's proposal (viewer's date order; minutes; seconds/ms kept, shown when editing) is sensible; accept. |
| Q9 "rows left out" wording variants | Builder's proposal is right | Accept as written. |
| Q10 phone tidying rule | Owner decision needed | Prefer libphonenumber's international format when valid, builder's rule as fallback (see optional 3). |
| Q11 recognised currencies | Builder's proposal is right | Accept; add others when a file needs them. |
| Q12 other changes between preview and run | Builder's proposal is right | Add: a mapped column removed or retyped → Interrupted with reason. |
| Q13 "removed" means in the trash | Builder's proposal is right | Accept; test the restore round trip. |
| Q14 wording the spec lacks | Owner decision needed (exact wording is the owner's) | The four proposals read well; accept them and put them in the spec. |
| Q15 table locked while an import adds a column | Owner decision needed | Accept the trade-off only with DDL moved to the end of the run (required 2), so the lock lasts seconds, not the import. |
| Q16 export of one import with skipped columns | Builder's proposal is right | Accept. |
| Q17 upload size limit | Builder's proposal is right | 50 MB, checked before parsing. |

## Overall

A strong, framework-native design whose hard parts (one transaction, pure preview re-checked at run, one save path, worker Bouncer) are the right calls; `@adonisjs/queue` on Postgres is acceptable pinned, with its stall semantics now known rather than assumed.
What's missing is precision where the earlier builds died: lock modes, the autocommit boundary around the run markers, an editor that survives a reload, and a revision on review replies.
Make the twelve changes in design.md before slice 1; none of them changes the module map, only what the prose promises about ordering and locks.
