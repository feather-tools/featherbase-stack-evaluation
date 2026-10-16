# Django v2 design review, commit 77d25cf
Verdict: APPROVE WITH CHANGES.

Read: design.md, FRAMEWORK-USAGE.md, docs/spec-questions.md (Q1–Q9), docs/progress.md, the whole spec under `openspec/`, decisions V1–V16, and the Loco, Elysia and AdonisJS design reviews and VERIFY files. The checkout has no `.venv`, so I checked Procrastinate against its source on GitHub (`procrastinate/sql/schema.sql` and `contrib/django/django_connector.py`) and its docs. Here is what I confirmed:
- `procrastinate_fetch_job_v2` skips a job whose lock is held by a `doing` job, or by an older `todo` job, ordered by `priority DESC, id ASC`, with `FOR UPDATE SKIP LOCKED`. So a waiting import stays queued in FIFO order and never holds a worker (no K23).
- There is a unique index on `lock WHERE status='doing'`, and one on `queueing_lock WHERE status='todo'`.
- A dead worker's `doing` job keeps its lock until application code retries or finishes it. Recovery is "not automatic".
- `DjangoConnector` defers on `connections[alias]`, inside the caller's transaction. The worker's own connector is built when the worker starts, from `connector_params(alias)`.
- Django task connections are closed with `close_old_connections()` before and after each task. `CONN_MAX_AGE` is respected.

The module map is good. There is one `values.read` for the import and Rows to fix, `TableRules` for both preview and run, one `save_rows`, identifiers built from ids, the job re-checking rights, progress kept off the import transaction, and Procrastinate's lock for Queued. The gaps are where the other three builds failed:
- liveness and the attempt guard;
- DDL order;
- the fix spread over two transactions (K19 again);
- rechecks run inside transactions (K26);
- held values in waiting rows (K12);
- link display;
- client staleness;
- test isolation.

## Required before slice 1
1. **Hold the run lock as a session lock on the `progress` connection, from claim until after the final status write.** The design's lock is transaction-level on the main connection. A rollback releases it before the job writes "interrupted" with its reason. In that window the checker sees `importing` with the lock free, and writes "The server stopped…" over "Purchasing already has a table called Suppliers." (Loco item 3).
   - Unlock in `finally`, and close the connection if the unlock fails.
   - Give `progress` `CONN_MAX_AGE=0`, so a leaked session lock can't survive into the next task. Procrastinate reuses connections between tasks when `CONN_MAX_AGE` is above 0.
2. **Add an attempt token, and make every status write conditional.**
   - The claim, autocommit on `progress`: `UPDATE import SET status='importing', attempt=attempt+1, claimed_at=now() WHERE id=%s AND status='queued' RETURNING attempt`. The job exits if no row comes back.
   - The final `done` update inside the transaction is `WHERE id=%s AND attempt=%s AND status='importing'`, and it raises (rolling back) unless rowcount is 1.
   - Failure writes and checker writes also match on the attempt.
   - Without this, a late or second job, for example after Run again, re-imports every row (Loco K22, Adonis R1/S5).
3. **The checker must cover a `doing` job whose line is still `queued`, and must free the Procrastinate lock.** A crash between Procrastinate's claim and the `importing` write leaves the job `doing` with `lock=table-<id>`. Every later import into that table then stays Queued forever (Elysia F32).
   - The periodic job uses `get_stalled_jobs()` (heartbeat-based) for `run_import` and finishes those jobs as failed.
   - It then marks their lines Interrupted, conditional on the attempt.
   - Set `retry=False` explicitly on `run_import`, so Procrastinate never re-runs an import behind Run again's back.
4. **One liveness function, `history.state(import)`.** The status endpoint, the Imports tab, the app's Imports page and `can_run_again` all call it. The checker's try-lock is `pg_try_advisory_xact_lock` inside a short `atomic()`, never the session form, so a request can't leave it held on a pooled connection (Elysia F26).
5. **Reorder `run_import`.** Today DDL comes at steps 3–4, before the re-plan, so `ALTER TABLE` holds ACCESS EXCLUSIVE through planning and every batch, and the table view and fixes block for minutes (Adonis R2, Loco item 5). The order should be:
   1. Parse the stored original before `atomic()`. Never parse the upload cache, which is deleted after 24 h, and Run again can come days later.
   2. Take locks, then re-check rights and columns.
   3. Plan (reads only).
   4. DDL, with `SET LOCAL lock_timeout='30s'` and one retry.
   5. Batches.
   6. The final `Import` update.
   7. Commit.
6. **Write down one lock order and keep to it:** advisory locks in ascending `(namespace, id)`, then the `Table` row, then the `Import` row, then the row to fix, then the record.
   - An import takes its destination's import lock exclusive, and each link target's import lock *shared*. Otherwise `CREATE TABLE … REFERENCES t_<products>` (SHARE ROW EXCLUSIVE) and a Products import or undo wait on each other until a timeout interrupts one of them (Loco item 6, K30).
   - The attempt guard must never `SELECT … FOR UPDATE` the `Import` row inside the main transaction. The progress `UPDATE` in the same thread would then wait on its own transaction forever, a deadlock Postgres can't see.
7. **Timeouts on every connection.**
   - Web: `lock_timeout` 3 s and `idle_in_transaction_session_timeout` 30 s.
   - The job: `idle_in_transaction_session_timeout` of several minutes, not 30 s, because Python planning between statements counts as idle in transaction. Also `statement_timeout` on each statement.
   - A stall rule in the checker: no progress write for 5 minutes while the lock is held → `pg_cancel_backend(pid)`, with the pid stored at claim. This bounds a frozen worker (Adonis H8, Loco K22).
8. **Test isolation, from day one.**
   - The test database name comes from an environment suffix: `fb2_django_t_<checkout-hash>`, plus pytest-django's own `_gw<n>` under xdist. With a fixed `fb2_django_t_main`, a verifier's run from a fresh clone on the same machine drops the builder's running database (`--noinput` clobbers it).
   - At session end, call `connections.close_all()` and stop the in-process worker before the drop, and retry the drop (Elysia F30, Adonis H17).
   - Transactional tests: a fixture truncates `procrastinate_jobs`, `procrastinate_events` and `procrastinate_workers` (unmanaged, so `flush` leaves them) and drops `t_*` after each test. Do the same once at session start, which is this repo's stale-queue failure.
   - Every test that runs the job body is `django_db(transaction=True, databases=["default", "progress"])`.
   - Under `TestCase`, each alias is wrapped in its own transaction. A progress `UPDATE` of an `Import` created on `default` then silently matches 0 rows. Make the progress writer raise unless rowcount is 1, so misuse fails loudly.
9. **Playwright and `scripts/trace.py` run in slice 1.**
   - Slice 1 ships with its "Try it" as a Playwright spec, run by one documented command next to `pytest`. Loco had no browser tests until checkpoint 3.
   - Pin the review's performance: a 50,000 × 10 review must finish in under about 2 s. Python reading 500,000+ cells on every choice change is this stack's biggest risk (Adonis R10). Memoise each column's reads by `(column, ColumnSpec, Reading)`, so a change re-reads only that column, and compute suggestions once per upload.
10. **One `normalise_key`, with an agreement test against `fb_key()`.** Spell out the whitespace class in both: NBSP, U+2000–U+200B, U+3000 and tabs. Fix the case rule (`lower` with a fixed collation), and test each character, including İ and ß, through Python and through the unique index (Loco 12, Adonis R11, K5). Links ignore letter case only (see Q9).
11. **Refuse .xls** (see Q2), and drop xlrd, xlwt and the .xls adapter from the design and FRAMEWORK-USAGE.

## Required with the slices that need them
12. **Slice 1: a signed preview snapshot.** `review` returns the set of previewed fix-row numbers, the counts and a hash of the Choices, signed with `django.core.signing`. `start` checks the signature and hash, and stores *that* set. Today `start` recomputes the preview itself, so a rule changed between preview and Import is already in the stored set, and "2 more rows went to Rows to fix…" can never appear. Check the typed 1,200 against the snapshot's update count.
13. **Slice 1: review and start check that `Upload.created_by` is the caller, and answer 404 otherwise** (Elysia F1, Adonis R12). Validate path ids as 1 ≤ id < 2⁶³, so they fail with 422/404 rather than a 500 `DataError` (Elysia F2/F23). Refuse an empty file before any insert (F3).
14. **Slice 1: one error shape, declared in OpenAPI.**
    - One handler maps Ninja's `ValidationError` (`{"detail": […]}`), `AuthenticationError` (401), `Http404`, `Refused` and anything unexpected to `{message}`, with no SQL leaked.
    - Each operation declares its 4xx responses, so `openapi-typescript` types them.
    - Sign-in and sign-out have `auth=None`, so Ninja runs no CSRF check on them. Add Django's `csrf_protect` to both.
15. **Slice 1: the 50 MB refusal.** Django's `DATA_UPLOAD_MAX_MEMORY_SIZE` excludes file data, so a 60 MB file is spooled in full and then reaches the size check. That gives the right sentence. Add:
    - a browser-side size check;
    - an upload handler that stops past 50 MB (`StopUpload`) and answers 413 with "This file is larger than 50 MB.";
    - a rule that nothing reads `request.body` on the multipart route, because that raises `RequestDataTooBig`, a bare 400 (Elysia F35).
16. **Slices 1–2: openpyxl.**
    - Call `ws.reset_dimensions()` before iterating in read-only mode. A wrong or missing `<dimension>` (common from non-Excel writers) otherwise cuts rows short.
    - Yield rows lazily, and drop empty ones before building `Cell`s.
    - Test 500,000 styled empty rows for time and memory, with both passes (Loco K9).
    - Have one date classifier: `ExcelFormat.is_date` decides, and a number with a date format that openpyxl left as a float is converted with the same millisecond rounding. Test `[$-en-IN]dd/mm/yyyy`, `[h]:mm` (a `timedelta`, which `Cell.kind` doesn't cover today) and a 1904 workbook.
17. **Slice 2: `ExcelFormat` scope.** Parse sections (`pos;neg;zero;text`), quoted literals, `\` escapes, `[Red]`, `_x`/`*x` padding, `@`, and `,` thousands scaling.
    - An unsupported code shows as General, and a number going into Text keeps General text, with a technical test per code.
    - The format never decides a *stored* number.
    - Pin the General thresholds for scientific notation in the tests, since the spec doesn't give them.
18. **Slice 2/4: NUL characters.** `jsonb` rejects `\u0000`. Escape NUL in stored original and current cells and in history JSON, and reverse it on export and display. Test a CSV with a NUL whose row waits rather than interrupting the import (Adonis G2, Loco 17).
19. **Slice 3: link columns.**
    - Build the `LinkLookup` from the *destination* column for an existing table (Elysia F22), loading only the keys the file names (`WHERE fb_key(c) = ANY(%s)`).
    - Store `link_to` on `ImportColumn` and `Column` (K15).
    - `show` has no lookup port, so a link would display its record id (K21, Adonis H7). Add a batch display resolver.
    - Test an import into an existing table with a link column, and the stored FK.
20. **Slice 4 (K19): edit, recheck and Save run in one transaction.** §9 keeps the edit in one transaction and saves the record in a second, which is K19: 187 of 200 races doubled the row. Instead:
    - take the shared table lock (3 s);
    - `SELECT … FOR UPDATE` the waiting row;
    - check `status='open'` and the version;
    - write the typed text;
    - recheck;
    - save the record, record the `AddedRecord`, and set the status.

    On the lock timeout, keep the edit in a separate short transaction *only then*, and return the V10 sentence. Discard and assign also check status, version and a non-empty reason (K13).
21. **Slice 4 (K12): a waiting row keeps held cells.** §9 stores current cells "as typed text" and re-reads them from text. That turns 12.345 shown as 12.35 into 12.35, and turns `#N/A` and a formula with no saved value into text (K12). Store `current = {held: Cell} | {typed: str}`, and keep the `Cell` until someone types.
22. **Slice 4 (K26): set-based rechecks, after commit.**
    - The synchronous `rows_saved` signal runs rechecks inside the saving transaction, including the 50,000-row import's, and that is K26.
    - Run the recheck in `transaction.on_commit`, with `SKIP LOCKED`, against an indexed `(table, column, normalised value)` problem key.
    - Persist the recheck result, and have filters and exports read it (Adonis R4).
    - Page the list on the server.
23. **Slice 4: the editor's version (K29, Elysia F36).**
    - After its own save that leaves the row open, the editor adopts the version and cells it gets back.
    - A refetch never replaces an open editor's row.
    - Every version bump sets `updated_by`, or assign and discard don't bump the version the editor checks.
    - Add a browser test: editor open, another session saves, refetch, then Enter (Adonis R5/G4).
24. **Slice 4: per-row rights and the assignee list.** Save needs `add` for an add row and `edit` for an update row. The assignee list comes from a `rights.holders(table, needed_rights)` that includes owners and admins and checks every right the selected rows need (V11, spec "Who can fix", Adonis H9). The server re-checks at assign. The DTO's `can_*` flags call the same functions as the handlers (Elysia F31).
25. **Slice 5 (V7, Elysia F25): the planner never writes the match column.** Compare on `normalise_key`. A row that differs only in spelling counts as unchanged. A miss in update mode stays `update` with "matches no row in <table>". Test that history holds only the changed price (F38).
26. **Slice 6: undo goes through `records`, and counts links from every table.**
    - Add `records.remove_rows`, so deletes write history.
    - Count linking rows across all tables, trashed ones included (Elysia F24), for the add-rows undo and for V14's created-table undo.
    - Map FK error `23503` and lock timeouts to the refusal or to V16's "An import linking to <table> is running…".
    - Undo locks the `Import` row `FOR UPDATE` and refuses unless it is `done`, then locks the open rows to fix, then reads `AddedRecord`.
    - A fix locks the `Import` row `FOR SHARE` and refuses an undone import (Adonis R8).
    - Undo's "<n> rows were updated" counts `RecordChange` rows with a value change from the import *or its fixes* (V16, K25, K28).
    - Purging a table that others link to has to be refused or handled, because `DROP TABLE` fails on the FK.
27. **Slice 7: rights at start, and Run again as a conditional transition.**
    - `start` validates Choices against rights and *refuses*. It never reuses the review's "fall back to an allowed mode" logic (Adonis H1).
    - Write one `required_rights(choices)`, used by review, start and the job.
    - Run again is `UPDATE … SET status='queued' WHERE id=%s AND status='interrupted' RETURNING`, deferring only when a row comes back, with `queueing_lock=f"import-{id}"`. Check the mapped columns synchronously.
    - Offer "Import into Suppliers" on the import's own page, not only on the admin Imports page (Adonis H14).
28. **Slice 7: the worker.**
    - Procrastinate's `concurrency` defaults to 1, so one 50,000-row import would stall every other table's import and the checker. Run 4 or more, with maintenance jobs on their own queue. Budget 2 Django connections per job.
    - New-table imports get the Procrastinate lock `newtable-<module>-<fb_key(name)>`, so a same-name second import queues and then fails fast, instead of blocking a worker on the unique index for the length of the first import.
    - Keep `priority` constant, because FIFO (K27) relies on `id` order.
29. **Every slice: sabotage-proof tests.** Name a test for the version check, the attempt guard, the job's rights re-check, `FOR UPDATE` on a *fitting* row raced against Save on a keyless table (K31), Queued with the worker stopped (Adonis H15), and every refusal rendered in the browser, including Run again and Restore (Adonis H13).

## Optional
1. The `rows_saved` Django signal hides a dependency of `records` on `rows_to_fix`. Prefer an explicit `on_commit` hook registered by `rows_to_fix`.
2. `bulk_create` for `RecordChange` and `AddedRecord`. Use savepoints only on fallback, when a batch hits the unique index, then go row by row (V11).
3. CSV: Python's `cp1252` codec raises on 0x81, 0x8D, 0x8F, 0x90 and 0x9D. Don't use `errors="replace"`, which silently changes values. Decode those five bytes as Latin-1, or refuse the file.
4. Validate profile time zones (`zoneinfo`) and countries (`phonenumbers` regions) on write *and* on read, so a bad stored value can't make every review 500 (Elysia F15).
5. File writes aren't transactional. Delete storage files in `on_commit`, and tolerate orphan `imports/<id>/` copies.
6. An export cell over 32,767 characters needs truncation with a note (Loco K25).

## Spec questions
- **Q1 (CSV encodings and separators): builder right.** Accept, as technical tests. See Optional 3 for cp1252.
- **Q2 (.xls): coordinator call; recommend refuse.** A formula without a value read as blank is a silent blank, which "Never lose or silently change a value" forbids, so xlrd isn't "as reliable as .xlsx" (V9). xlrd and xlwt are both unmaintained, and a test file from xlwt, itself a writer without cached formula values, would check one old library with another. Refusing costs one scenario and removes an adapter and two dependencies.
- **Q3 (date display patterns): builder right.** Accept. Matches V8.
- **Q4 (restoring a table whose name is taken): coordinator call; recommend restoring as "Suppliers (2)".** Use the note "Restored as “Suppliers (2)”: Purchasing already has a table called Suppliers." The builder's refusal "until one is renamed" is a dead end in this build, which has no rename screen. " (2)" matches the column rule and policy P.
- **Q5 (granting rights): builder right.** Accept the `grant` command and the seeds.
- **Q6 (progress count): builder right.** Accept.
- **Q7 (phones with no country): coordinator call; recommend "Keep as written" as the default.** With no profile or browser region, numbers without a code are stored as written. The note reads "Phones without a code kept as written; choose a country to tidy them", with Change. The builder's version sends every row to Rows to fix over a missing setting, which works against policy P and principle S.
- **Q8 (undoing a table that later imports added to): builder right, with one change.** Trashing the whole table matches the spec, and V14 still refuses when *other* tables link to it, trashed ones included (item 26). Count rows that later imports or other people added as changes by others, so the warning names them ("Asha changed 12 rows since.").
- **Q9 (comparing link values): builder right.** Accept: the key rule on the key column, case and surrounding spaces on the display column. It must use the same `normalise_key` and `fb_key()` as item 10.

## Prior-failure checklist
| Finding | What went wrong | This design |
|---|---|---|
| Loco pool of 1 | The worker waited forever on a second connection | **Prevented.** Django opens per-thread connections with no pool. Budget connections per job (item 28) |
| K1 | The review and the run had different rules | **Prevented.** One map and check (§2.3) |
| K2 / V13 | The name-taken check leaked a table | **Prevented** (§12, V13) |
| K3, K16 | CSV encodings and separators | **Prevented** (Q1). See Optional 3 |
| K5 / R11 / DR-12 | Key normalisation drifted from the index | **Gap.** Item 10 |
| K9 | Styled empty rows | **Partly.** Read-only mode; item 16 |
| K11 | A session lock leaked on a pooled connection | **Gap.** Items 1 and 4 |
| K12 | Waiting rows held the shown text | **Not prevented** (§9 keeps "typed text"). Item 21 |
| K13 | Discard had no state guard | **Gap.** Item 20 |
| K14 / K26 | No recheck after a save, then a whole-table recheck in the request | **Half.** The targeted recheck runs inside the transaction. Item 22 |
| K15 | The link target wasn't stored | **Prevented** (ColumnSpec, `link_to`). Test it, item 19 |
| K17 / K24 / K31 | Sabotage passed the tests | **Gap.** Item 29 |
| K19 | Fix and Save ran in two transactions | **Not prevented** (§9 does exactly this). Item 20 |
| K20 | A trashed table's rows could be fixed | **Prevented** (§10) |
| K21 / H7 | Links showed ids | **Gap** (`show` has no lookup). Item 19 |
| K22 / R1 / S5 | No attempt token; a late worker | **Gap.** Item 2 |
| K23 | Head-of-line blocking | **Prevented.** Procrastinate's fetch skips a locked job. Item 28 covers concurrency |
| K25 / K28 / V16 | Undo counts | **Partly** (V16 statuses). Item 26 |
| K27 | Queue order | **Prevented.** Lock order is `priority, id`. Keep priority constant |
| K29 / F36 | An editor's own version | **Gap.** Item 23 |
| K30 | Undo against a linking import | **Gap.** Items 6 and 26 |
| Elysia DR-1 | Parsing inside the transaction | **Gap.** Item 5 |
| Elysia DR-2 / R1(b) | Progress against the import row lock | **Prevented** (`Import` touched last). Keep it, item 6 |
| Elysia DR-3 | Keys repeated across batches | **Prevented.** The check is whole-file before `save_rows` |
| F1 / R12 | Another user's upload | **Gap.** Item 13 |
| F2 / F3 / F23 | Bad ids and empty files gave 500s | **Gap.** Items 13 and 14 |
| F8 / F26 | Crash delay; one liveness rule | **Partly.** Items 3 and 4 |
| F15 | A bad stored profile value | **Gap.** Optional 4 |
| F16 | `<f/><v/>` read as blank | **Prevented** for .xlsx by the second pass. .xls has the same gap (Q2) |
| F22 | Link columns on an existing table | **Prevented** in design (ColumnSpec comes from the stored Column). Test it, item 19 |
| F24 | A trashed table's foreign keys | **Gap.** Item 26 |
| F25 / V7 / F38 | Rewriting the match column | **Gap.** Item 25 |
| F30 / H17 | The test database left behind | **Gap.** Item 8 |
| F32 | A dead job blocked its group | **Gap**: a Procrastinate `doing` job keeps its lock. Item 3 |
| F35 | A large body | **Partly.** Item 15 |
| Adonis H1 | A lost right silently changed the plan | **Partly** (the job re-checks). Start must refuse, not degrade. Item 27 |
| H3 / H15 | Queued state | **Prevented** (`queued` status, Procrastinate lock). Test it, item 29 |
| H8 | A frozen worker held locks with no bound | **Gap.** Item 7 |
| H9 | Assignable didn't mean able to fix | **Gap.** Item 24 |
| H13 | Refusals rendered as a developer overlay | **N/A** (fetch SPA). Browser tests of refusals, item 29 |
| H14 | "Import into" reachable only by admins | **Gap.** Item 27 |
| H16 / V14 | Undo of a created table that others link to | **Covered** by spec. Count trashed linkers, item 26 |
| R2 | DDL early | **Not prevented** (§7 steps 3–4). Item 5 |
| R3 / L1 | The preview set | **Half.** It is recomputed at start. Item 12 |
| R4 | Rechecked problems persisted | **Gap.** Item 22 |
| R5 / R6 / G4 | Stale editor and late review replies | **Gap.** Items 23 and 12. Also `keepPreviousData`, and disable Import while fetching |
| R7 / G1 | Suggestion and reading disagreed | **Prevented** (`suggest` is separate from `read`). Keep `looks_like` per reader |
| R8 | Undo and fix lock order | **Gap.** Item 26 |
| R9 | Undo deleted around `records` | **Gap.** Item 26 |
| R10 | An unbounded review | **Gap.** Item 9 |
| G2 | NUL in jsonb | **Gap.** Item 18 |
| F2 (Adonis) | A `00000` format lost its zeros | **Prevented** (ExcelFormat, spec Text case) |
