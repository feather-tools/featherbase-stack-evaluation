# Loco v2 design review, commit e32718d
Verdict: APPROVE WITH CHANGES.

Read: design.md, FRAMEWORK-USAGE.md, docs/spec-questions.md, docs/progress.md, the whole spec, decisions V1–V8, the Elysia and Adonis design reviews and VERIFY files. I checked the Loco claims against the released `loco-rs 1.2.0` and `loco 1.2.0` sources, and the library claims against `calamine 0.36.1`, `sea-query 1.0.2` and `ssfmt 0.1.2` in `~/.cargo/registry`. Confirmed: the Postgres queue dequeues with `FOR UPDATE SKIP LOCKED` and commits `processing` straight away. A failed or panicking job (`catch_unwind`) is marked `failed` and is never retried. The reaper is `Option`, off unless configured. `num_workers` defaults to 2. `IndexColumn::Expr` is supported for Postgres. calamine keeps only date/duration/other for a cell's format. ssfmt's AST is public (`Percent`, `ThousandsSeparator`, `LocaleCode` with its currency).

The module map is sound and covers every requirement of the three specs. One gap is V7, item 14. The other is that V9 (revised, spec ecb0728, later than this checkout) makes .xls optional, which this build should take up by refusing it (item 11). The plan is decided over the whole file before any batch is written, so a key repeated across batches is caught (Elysia R3). Identifiers come from ids. The worker re-checks rights. Progress is kept apart from the `imports` row. What's missing is in the places the earlier builds failed: Loco's template defaults, the liveness check, lock order, and stale data in the browser.

## Required before slice 1
1. **Raise `max_connections` above 1 in every environment, and size the pool deliberately.** The template sets `max_connections: 1` in development and test. The worker holds one connection in its transaction and then asks the same pool for a second, autocommit, connection to write progress. With a pool of 1 that wait never ends: the "hung test" failure. Use ≥ 2 × `num_workers` + request headroom, with a short acquire timeout so starvation fails rather than hangs.
2. **Commit the `imports` line before `perform_later`.** In tests `ForegroundBlocking` runs the whole job inside the `start` request. If the line's transaction is still open, the worker's connection can't see the line (FK error) or blocks on it. In production, enqueue after commit too. A line left Queued because enqueue failed after commit is then found by the liveness check (item 3).
3. **Rebuild crash detection without `pg_loco_queue` and without the dequeue race.** "Job `processing` and lock free" has three holes:
   - Between dequeue and the advisory lock, a live job looks dead.
   - A panic or `Err` marks the job `failed`, not `processing`, so the line stays Importing forever.
   - After Run again, the old stranded `processing` row condemns the new run.

   Use this instead. The worker takes a **session** advisory lock on the import, on a dedicated connection, and holds it until after its final status write. It sets `claimed_at` autocommit once it holds that lock. The checker marks the line Interrupted only when status ∈ {queued, importing}, `claimed_at` is set, and `pg_try_advisory_lock` on the import succeeds (release it at once). Every status write is a conditional `UPDATE … WHERE status IN (…)`, so the worker's real reason is never overwritten by "The server stopped…". This also works in tests, where `pg_loco_queue` doesn't exist (ServerOnly plus ForegroundBlocking never creates it).
4. **One liveness function used by every reader of a line.** The status endpoint, the Imports tab and the app's Imports page all call it. Otherwise the tab shows "Importing" after a crash while the line page shows Interrupted (Elysia F8/F26).
5. **Order the run so the table is locked exclusively only while rows are written.** Parse the file before `begin`. Then: locks → re-check rights and columns → plan (reads only) → DDL → batches → final `imports` update → commit. As written (§5.3 step 3), `ALTER TABLE` comes first, which holds ACCESS EXCLUSIVE on an existing table for the whole import: reads, Rows to fix and the table view all block (Adonis R2). Give the DDL a `lock_timeout` of about 30 s with one retry, so it can't sit in the lock queue blocking every reader behind it.
6. **Write down one lock order and use it everywhere: advisory locks in ascending (namespace, id), then the `tables` metadata row, then the `imports` row, then the row to fix, then the record.**
   - An import takes its destination exclusively and every link-target table shared. Otherwise an undo or column change on Products can interfere with an Orders import that links to it, and two imports whose tables link to each other deadlock.
   - Use two-key advisory locks (`namespace, id`) so import, table and new-name locks can't collide.
7. **Design changes and undo take the table lock *shared* (try), not exclusive.** With the exclusive try-lock in §2.5, two people changing columns at once get "An import into <table> is running", which is false. Shared conflicts only with the import's exclusive lock; the `tables` row `FOR UPDATE` serialises design changes among themselves.
8. **No request may wait on a running import's locks.** Rows-to-fix saves run `records::save`, which can block on the import's uncommitted key insert, and `rows_to_fix::recheck` inside the import updates rows a fixer holds. That is a cycle Postgres breaks by killing one side, possibly the 50,000-row import.
   - Run the import's recheck after commit, in its own transaction, with `SKIP LOCKED` (skipped rows are rechecked when next listed).
   - Set `lock_timeout` (about 3 s) and `idle_in_transaction_session_timeout` on request transactions, mapping a timeout to "An import into <table> is running; try again in a moment."
   - Raise "fixes during an import" as a spec question (below).
9. **Keep the parsed sheet in a `shared_store` LRU of `Arc<Sheet>` from day one, not `ctx.cache`.** Loco's in-memory cache stores `String`s, so every review call would serialise and deserialise a 50,000-row sheet (tens of MB). Its `max_capacity: 100` counts entries, not bytes. Cap the LRU by entries and bytes, with a TTL. The worker always re-reads the stored file, because the cache is per process. Run parse and plan in `spawn_blocking` so a 2 s parse doesn't stall a Tokio worker.
10. **Read xlsx cells as a stream into sparse rows, not through `worksheet_range`.** `Range` is dense (rows × columns). A sheet with formatting down to row 1,048,576, which is common, allocates hundreds of MB before the empty-row rule runs. Use calamine's cell reader, drop `Empty`, and stop at the 50,001st filled row. The xlsx format sidecar already streams the same XML, so keep them aligned (item 16).
11. **Refuse .xls (V9, revised, spec ecb0728) and remove the BIFF8 work from the design.** V9 lets a build accept .xls only when its library reads it as reliably as .xlsx, number formats included. calamine exposes no formats, and a hand-written BIFF8 reader checked only by a hand-written BIFF8 writer is not that. So:
    - Sniff a CFB file that is not an encrypted OOXML (no `EncryptedPackage`) as old Excel, and refuse it with "suppliers.xls is in the old Excel format. Open it in Excel, save it as .xlsx, and upload that."
    - Remove from design.md §4/§12, FRAMEWORK-USAGE.md and L5: the BIFF8 `FORMAT`/`XF` sidecar, the test-only .xls writer, and `cfb` as a parsing dependency (keep it, or a magic-number check, only for detecting password-protected and .xls files).
    - Re-sync the checkout's spec to ecb0728 before slice 1.

## Required with the slices that need them
12. **Slice 1: one `normalise_key` with an agreement test against the index expression.** Postgres `\s` and `lower()` (collation-dependent) differ from Rust `char::is_whitespace` and `to_lowercase` on NBSP, U+2000–U+200B and Turkish İ. Spell out the character class explicitly in both and test each character (Elysia R12, Adonis R11). Links ignore letter case only.
13. **Slices 1–2: each type file in `cell_values` exposes `read` and, where they differ, `looks_like`, and `type_suggestion` only orders them.** For Percent and Currency, suggestion means "a percent/currency cell", but reading accepts plain numbers. A shared fit predicate suggests Percent for every number column (Adonis R7). It also keeps the rules in one place (Elysia F31).
14. **Slice 5 (V7): the planner never writes the match column.** It compares on normalised values. A row differing only in the key's case or spaces counts as unchanged. A no-match in update mode says "matches no row in <table>" and stays `update` (Elysia F25). Test it with "p-104 ".
15. **Slice 3: build `LinkIndex` from the resolved destination column, not from the file column's choice.** Load only the values the file names (`WHERE norm(key) = ANY($1)`). Elysia F22 was a 500 on every import into a table with an existing link column. Test that case, not only "Link to…" on a new table.
16. **Slices 1–2: make the xlsx format sidecar safe.** It must handle `<c>` without `r` and a missing `s` (xf 0). Assert that its cell positions match calamine's, and fall back to General (values still right) with a log rather than misattribute a format. Test it with a workbook whose cells have no `r`, built by editing the zip the way the formula-without-value test does.
17. **Slices 2 and 4: NUL characters.** Postgres `text` and `jsonb` can't hold `\0`, so a row "holding that value" fails to store (Adonis G2 interrupted the whole import). Escape `\0` in stored original/current cells and history jsonb, reverse it on export and display, and test a CSV with a NUL.
18. **Slice 6: undo goes through `records` and counts links from every table, trashed ones included.**
    - Add `RowWrite::Remove` (or `records::remove`) so deletions write history and use the one path.
    - Count linking rows across every table including the trash (Elysia F24: a trashed linking table slipped past the app check and hit the FK with a 500).
    - Map FK `23503` to the same "<n> rows of <table> link…" refusal, recounted.
    - Undo locks the `imports` row `FOR UPDATE`, then its open rows to fix, and only then reads `added_records`. A fix locks the `imports` row `FOR SHARE` first, refusing when the import is undone, then its row. That is the item-6 order: no deadlock, and no fixed record survives an undo (Adonis R8).
19. **Slice 4: per-row rights in Rows to fix.** Saving needs `Add` for an `add` row and `Edit` for an `update` row. The DTO's `can_save`/`can_fix`/`can_undo`/`can_download` come from the same `access` functions the handlers enforce, never re-derived (Elysia F31). Review and start check `uploads.who = me` and answer 404 otherwise (Elysia F1).
20. **Slice 4: guard the editor against a refresh under it.**
    - The cell editor keeps the row `version` it opened with, and polling or refetching never replaces an open row or that version.
    - A stale save shows "Asha changed this row…" with the row as it is now, and keeps the typed text.
    - Add a browser test: editor open, another session saves, refetch, then Enter (Adonis R5/G4).
21. **Slice 1: review requests can't render late or feed a stale count to Import.**
    - Use `useQuery` keyed on the full choices, with `placeholderData: keepPreviousData`.
    - Disable Import while `isPlaceholderData` or fetching, so the counts sent at start (L1) are those on screen (Adonis R6).
    - Keep polling a line until its status is terminal and `can_run_again` agrees (Elysia F26).
22. **Slice 7: Run again is a conditional transition.**
    - `UPDATE … SET status='queued', claimed_at=NULL WHERE id=? AND status='interrupted' RETURNING`, enqueueing only if a row returns, so a double click makes one job.
    - Check mapped columns synchronously, so "Notes no longer exists…" is shown at once.
    - The typed confirmation is checked on the server against the previewed update count.
23. **Slice 7: head-of-line blocking.** With 2 workers, a second import into Products holds a worker while it waits, so a third import into another table waits too. Either try-lock the destination and re-enqueue the job, or run ≥ 4 workers and record the trade-off. README: `cargo loco start --all`, because the worker and the scheduler (`prune_uploads`) don't run under plain `start`.
24. **Every slice: test speed and the database.**
    - Keep the single `fb2_loco_t_<run>` database. Don't use `request_with_create_db`: it names databases `_loco_test_*`, against the brief's prefix rule.
    - `dangerously_recreate` re-runs `fresh` and every migration on every boot, which will be minutes for ~200 serial request tests. Put value-table and planner scenarios in module tests that share one migrated database and clean up through `Hooks::truncate` (which must also drop `t_*`). Keep HTTP tests for HTTP-shaped scenarios. Keep one integration-test binary.
    - Drop the database at the end with a retry, not a lone `WITH (FORCE)` (Elysia F30).

## Optional
1. Keep `workbook` and `cell_values` (pure, no database) outside `src/models/`, for example in `src/spreadsheet/`. The other domain modules under `models/` follow Loco's Rails doctrine; putting parsers there is a stretch of it, not a violation.
2. ts-rs maps `i64` to `bigint` while serde sends a number. Set `TS_RS_LARGE_INT=number` (or `#[ts(type = "number")]`) and send `BigDecimal` as a string.
3. The JWT lives in `localStorage` (template), so "Download file" and the export must use fetch → blob with the header, never a token in the query string. Map the `limit` middleware's 413 to "This file is larger than 50 MB." and check the size in the browser first.
4. Parse CSV and text numbers straight from the text to `BigDecimal`, not through f64. Normalise the scale after the `{:.14e}` round-trip so "has decimals" and currency decimals count correctly.
5. Pass the workbook's 1904 date flag to ssfmt. Decide what a local time inside a DST gap reads as (not an issue for IST; it is for a viewer in UTC−5).
6. Rows to fix and the table view need server-side pagination (shadcn's data-table recipe with `@tanstack/react-table`). The screen list in §10 lacks "Assigned to me".
7. Store `previewed_to_fix_rows` (row numbers, at most 50,000 ints) rather than a count; see L1.

## Spec questions
- **L1 (preview count): coordinator call.** The builder's count difference fits the spec's literal wording ("how many more … than the preview showed"). But it is wrong when a change both fixes and breaks rows, and Adonis was told to use the set of previewed failing row numbers. Recommend the set, sent by the client and counted as "now to fix and not in the set", for one rule across the stacks.
- **L2 (crash reason): builder right; wording is the coordinator's.** Recommend Elysia's sentence for every build: "The server stopped during the import. Nothing was saved."
- **L3 (time zone shown): builder right.** The viewer's time zone, as the history lines use. Date order and precision still come from the format (V8). Accept.
- **L4 (accounts): builder right, minus "an admin can add users".** That is a UI outside the brief's thin foundation. Seeds plus a `cargo loco task` are enough. Removing public registration is correct.
- **L5 (.xls test files): superseded by V9 (revised).** Refuse .xls and drop the test-only BIFF8 writer (required item 11). The only .xls test left is the refusal, which needs only a CFB file with no `EncryptedPackage` stream.
- **New, coordinator call: fixing rows during an import into the same table.** The spec refuses only column changes and undo. Recommend allowing fixes, but with a short lock wait that answers "An import into <table> is running; try again in a moment." when the import holds the key or row (required item 8), and adding that scenario to the spec.
