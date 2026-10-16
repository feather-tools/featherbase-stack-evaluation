# Verification 1: v2-django, slice 1 (a clean workbook becomes a table)

Checked: `featherbase-stack-implementations/v2-django`, commit **f296458**, cloned
fresh into a scratch folder. I never wrote to the builder's checkout and never
connected to the `fb2_django` database.
- **Spec:** the clone's `openspec/` (tasks.md section 1).
- **Context:** design.md, FRAMEWORK-USAGE.md, README, docs/progress.md,
  docs/spec-questions.md (Q1–Q16), the Django design review (items 1–29 and its
  prior-failure table), decisions V1–V19, and the Loco, Elysia and AdonisJS
  VERIFY-1 reports.
- **Stack:** Django 6.1.2, Django Ninja 1.7.1, Procrastinate 3.10.0, Python
  3.14.6 with uv 0.11.2, Postgres 17, Node 24.12 and pnpm 10.33.
- **Date:** 2026-10-13, 17:09–18:05 IST.

**Method.** I followed the README from scratch.
- **Browser:** slice 1's Try it, the rights checks (Sign out, then Sign in as
  someone else) and the refusals, in Chromium with real clicks. I drove it with
  my own Playwright script: `locator.click()`, typing, and uploads through the
  `filechooser` event.
- **Files:**
  - workbooks I made with openpyxl: formats, 50,000 rows, text codes, misfits,
    rich text;
  - XlsxWriter files with inline strings, and a hand-edited sheet XML;
  - a real BIFF `.xls` from xlwt;
  - a CSV, a 60 MB file, and the review and try files.
- **Database:** I read stored values with psql against my own
  `fb2_django_t_v1chk`.
- **Sabotage:** 33 changes, one at a time, each through the full pytest run.
- **Hard parts:**
  - `kill -9` of the Procrastinate worker partway through a 50,000-row import;
  - SIGSTOP of the worker, twice;
  - two imports racing for one new table name.

## Verdict: NOT YET

Slice 1's own path is correct, and it holds up under the hard cases:
- **Try it, end to end in the browser.**
  - Upload goes straight to the header step, with row 1 chosen.
  - The destination is a new table "Suppliers" in Purchasing.
  - Each column shows its type, its reason, three samples and "all 40 fit".
    Changing Rating to Yes/No gives "32 of 40 don't fit" and "Chosen by you".
  - The preview says "40 will be added" with the button "Import 40 rows".
  - The line shows Queued, then Importing, then "40 added" after 1.3 s.
  - Open table shows 40 records.
- **Tests.** `./scripts/check.sh` is green as claimed (155 pytest, 10
  Playwright, trace OK). Every slice-1 scenario has a test named after it that
  asserts its THEN, with the exact wording.
- **Stored values read back exactly:**
  - `12.345` (shown 12.35);
  - `0.1+0.2` → 0.3;
  - `09:45:07.250` in IST stored as `2024-06-15 09:45:07.25+05:30`;
  - ₹ stored as `1234.50`;
  - `00042` kept when the column is Text.
- **A crash, a frozen worker and a race leave nothing half-done:**
  - After `kill -9` at 16,500 of 50,000 rows there was no table, no `t_*` and
    no added records, and the line read "The server stopped during the import.
    Nothing was saved."
  - Two late resumes of a frozen worker committed nothing.
  - The name race made one table, and the other line was Interrupted with the
    name-taken sentence.
- **Speed.**
  - A 50,000 × 6 file: upload and first review 5.0 s, each later review
    0.3–0.5 s, import 10.4 s.
  - During the import, other requests answered within 42 ms.
- **The hand-rolled .xlsx reader** matched openpyxl on 1,604 cells, and
  matched XlsxWriter's inline strings. Where they differed, it decoded `_x005F_`
  escapes the way Excel does and openpyxl doesn't.

Two High findings block the checkpoint:
- **D1:** rows that don't fit are reported as "2 sent to Rows to fix", but
  they are stored nowhere, because Rows to fix doesn't exist yet.
- **D2:** after a worker crash, the dead Procrastinate job keeps its lock, so
  every later import into that table name stays Queued for good. This is the
  design review's item 3, which it required before slice 1 (Elysia F32 again).

Four Medium findings should be fixed with them:
- **D3:** `.xls` gets the wrong refusal (V17, item 11).
- **D4:** codes with leading zeros are suggested as Whole number and stored as
  numbers (Adonis F2 again).
- **D5:** CSV isn't read, but the screen and the message say ".csv".
- **D6:** a frozen worker shows Importing indefinitely, because the stall rule
  (item 7) is missing.

D3 to D6 are known from the other builds and are small to fix. Several items
that design.md and FRAMEWORK-USAGE describe are not in the code (D7).

## Findings

Severity: High = wrong or lost data, or a slice-1 flow a person cannot
complete. Medium = a documented promise not kept, a rights leak, or a flow that
leads to a failure. Low = cosmetic, advisory or test-quality.

### D1 (High): Rows that don't fit are reported as sent to Rows to fix, and are lost

- **Steps:**
  - As Siraj, upload `misfit.xlsx`: 40 rows, with Rating "n/a" in 2 of them.
    The same happens with `suppliers-messy.xlsx` (Rating) and
    `suppliers-to-fix.xlsx` (5 rows).
  - Preview, then Import.
- **Expected:** until Rows to fix exists (slice 4), a preview with rows that
  don't fit must not offer an import that drops them. Loco K1 and Adonis both
  block with a reason. The spec's principle is "Never lose or silently change a
  value".
- **Actual:**
  - The preview says "38 will be added · 2 will go to Rows to fix", with
    "Rating: isn't a whole number (2)", and **Import 38 rows is enabled**.
  - The line ends `done` with "38 added · 2 sent to Rows to fix".
  - There is no `RowToFix` model or table (`rows_to_fix/models.py` is 3
    lines), so those 2 rows exist only in the stored original file.
  - The summary tells the person their rows are waiting somewhere they aren't.
- **Why:** `import_job._work` saves only `ADD` rows and sets
  `sent_to_fix = len(planned.rows) - len(to_add)`.
- **Note:** the README's "Known gaps" says rows that don't fit "aren't kept
  yet", but the person using the app is told the opposite.
- **Fix:** in slice 1, add the misfit count to `blocked` (and refuse it in
  `start`); remove that in slice 4.

### D2 (High): After a worker crash, later imports into that name stay Queued for good

- **Steps:**
  - Start a 50,000-row import into a new table "Crash".
  - `kill -9` the worker's Python process at 16,500 rows.
  - Restart the worker, then start another import named "Crash" (any file).
- **Expected:** design review item 3, required before slice 1:
  - a periodic sweep uses `get_stalled_jobs()` and finishes the dead job as
    failed, freeing its `newtable-…` (or `table-<id>`) lock;
  - the next import then runs.

  design.md §7.3 and FRAMEWORK-USAGE ("Import liveness … the sweep, the stall
  rule") both describe this.
- **Actual:**
  - The first line correctly becomes Interrupted on the next read.
  - But `procrastinate_jobs` keeps job 8 `doing` with lock `newtable-1-crash`
    and `worker_id 1`, the dead worker, whose heartbeat stopped at 17:22.
  - The second import (job 9, `todo`, same lock) was still Queued 30 minutes
    later. The live worker skips it, as Procrastinate's fetch is designed to.
  - The person sees Queued forever and has no way out. Run again is slice 7,
    and a fresh import of the same name queues behind the same lock.
  - The same will happen to every import into an existing table once slice 5
    adds `table-<id>` locks.
- **Code:** there is no periodic task and no `get_stalled_jobs` anywhere.
  `imports/jobs.py` registers only `run_import`. design.md §17 moved the sweep
  to slice 7, against the review's "Required before slice 1".

### D3 (Medium): An .xls file gets "This file isn't a spreadsheet" instead of the V9 sentence

- **Steps:** upload `suppliers.xls`, a real BIFF8 file made with xlwt, by API
  and in the browser.
- **Expected:** "suppliers.xls is in the old Excel format. Open it in Excel,
  save it as .xlsx, and upload that." This is V9 and V17, and design review
  item 11, required before slice 1. The brief for this check names it too.
- **Actual:** 422 "This file isn't a spreadsheet. Upload an .xlsx or .csv
  file.", the same answer as for a JPEG.
- **Code:**
  - `open_workbook` only checks for `PK`.
  - `olefile` is a runtime dependency that nothing imports. FRAMEWORK-USAGE
    says it "finds the `Workbook` stream of an .xls, which is refused (V17)".
  - The encrypted-workbook check it also claims isn't there either.
  - The scenario is task 3.1, but the review required the refusal before
    slice 1.

### D4 (Medium): Codes with leading zeros are suggested as Whole number and stored as numbers

- **Steps:** upload `text-codes.xlsx` (Code is the text "00001" to "00040"),
  or `formats.xlsx` (Code is the number 42 with the format `00000`, shown
  "00042").
- **Expected:**
  - The spec says: "A value made only of digits with a leading zero, such as
    00042, is never a number" (decision 2).
  - The design review's prior-failure table marks Adonis F2 ("a `00000` format
    lost its zeros") as **Prevented**.
  - Loco kept them as Text "00043".
- **Actual:**
  - Both are suggested as **Whole number** ("Whole numbers", "all 40 fit"),
    with samples "1 · 2 · 3" and "42 · 43 · 44".
  - With the default choices, the table stores `1` and `42`.
  - Choosing Text by hand gives "00042", so the reader is right. The fault is
    in the suggestion.
- **Why:** `suggest` tries `whole_number` through the reader, and
  `number_from_text("00001")` is 1. A number cell with a `00000` format is a
  plain NUMBER.
- **Note:** the scenario "Codes with leading zeros" is task 2.3. But the
  default path changes data in slice 1, and the samples are the only signal.

### D5 (Medium): CSV is promised but not read

- **Steps:** upload `orders.csv` (review files) or a 3-line `Name,Code` CSV.
- **Expected:**
  - The spec requires .xlsx or .csv.
  - The upload card reads "Upload an .xlsx or .csv file of up to 50 MB".
  - FRAMEWORK-USAGE lists ".csv: Python's `csv` module, `csv.Sniffer`", and
    the spreadsheet package's docstring says the adapters are ".xlsx (openpyxl)
    and .csv".
- **Actual:** 422 "This file isn't a spreadsheet. Upload an .xlsx or .csv
  file.", which tells the person to upload what they just uploaded. There is no
  CSV adapter.
- **Note:** this is Loco K3 again. The scenario is task 3.1. Either build it,
  or say ".xlsx" until slice 3.

### D6 (Medium): A frozen worker shows Importing indefinitely

- **Steps:** SIGSTOP the worker at 10,500 of 50,000 rows.
- **Expected:**
  - Design review item 7, required before slice 1: if there is no progress for
    5 minutes while the run lock is held, `pg_cancel_backend(worker_pid)`.
  - `worker_pid` is stored for exactly this.
- **Actual:**
  - The line read "Importing — 10,500 of 50,000 imported" for as long as the
    worker was stopped.
  - Postgres's 10-minute `idle_in_transaction_session_timeout` would end the
    main transaction. But the `progress` session, which is idle and not in a
    transaction, keeps holding the run lock, so the line stays Importing until
    the process resumes or dies.
- **What does work:** the endings are right in both of my runs.
  - **Main connection terminated while frozen,** then SIGCONT: the line became
    Interrupted ("The server stopped…"), with no table and no added records.
  - **Progress connection terminated while frozen:**
    - `history.state` marked the line Interrupted at once;
    - after SIGCONT the late worker committed nothing, and its job ended
      `failed`;
    - attempt stayed 1.

### D7 (Low): design.md and FRAMEWORK-USAGE describe code that isn't there

As well as D2, D3, D5 and D6, these are described in present-tense "From the
community" and "Hand-rolled" rows, but the code doesn't have them:
- `records.on_saved`, "instead of a Django signal";
- the `maintenance` queue;
- the 24-hour upload cleanup;
- the "one retry" of DDL.

Also, `locks.lock_import_exclusive` is defined but never called.

The brief's rule is that a document describing another artifact at a distance
drifts. Here the drift already reaches five rows. Mark what is planned for a
later slice as planned.

### D8 (Low): Tests that can't fail for the reason they exist (see Sabotage)

- **The key rule.**
  - `test_normalise_key` loops over the implementation's own `WHITESPACE`, so
    removing NBSP (S4) left everything green. This is Loco K5 again.
  - İ is untested, though item 10 asked for it.
- **Milliseconds from Excel serials (S7).**
  - The "Each date and time case" table builds `Cell`s directly, so no test
    reads a millisecond serial from a file.
  - Rounding `_xlsx._date_cell` to whole seconds passed all 155 tests. The
    value itself is right today (checked in the database).
- **The final `done` guard (S12).**
  - `test_a_second_job_does_nothing` runs the second job after the first has
    finished, so only the claim's `status = queued` is exercised.
  - Dropping `attempt=… status=importing` from the final update passed.
- **`excel_format.py`:** 1 of 6 sabotages caught.
  - The General threshold that the code comment says is "pinned by tests"
    (V19 Q12) isn't pinned (E2).
  - Also uncaught: millisecond formats (E3), `mm:ss` minutes (E4), `Rs`/`INR`
    in a format code (E5) and commas before the point (E6).
- **Smaller ones:** the Text 255 boundary (S25) and the progress writes (S28)
  have no test.

### D9 (Low): The wizard leads people who can't create tables to a refusal at the last step

- **Sam and Vera** have no rights.
  - The Home page shows "Import from Excel or CSV" under both modules, though
    `/api/modules` returns `can_create_tables: false`.
  - They go through every step to an enabled "Import 40 rows". Only then do
    they see "You can't create tables in Purchasing."
- **Asha** opens Import under Sales, where she can't create tables.
  - The module select is empty, the note says "will be in Sales", and the
    Import button is enabled. Pressing it gives "You can't create tables in
    Sales."
  - `review` doesn't put the rights problem in `blocked`, and
    `destination.choose` keeps a module she can't use. Default to the first
    module in `new_table_modules`.
- **What is right:** the server is correct at every entry point.
  - Review and start of someone else's upload: 404.
  - `/api/tables/1/rows` for Sam and Asha: 404.
  - Asha's `GET /api/imports/1`: 404.
  - Ids ≥ 2⁶³ or 0: 422.
  - Signed out: 401 "Sign in to continue."
  - A choices change after the preview: 409 "The preview is out of date; check
    the preview again."

### D10 (Low): A taken name is found only by the job

This is task 3.3, and the builder disclosed it.
- **Steps:** rename the new table to "Race", which exists, then Import.
- **Actual:** the line ends Interrupted with "Purchasing already has a table
  called Race." Nothing on the destination step flags it. The rename itself
  needed only one Next click.
- **The race spelling.** In the race, Asha typed "race ", and her line reads
  "…already has a table called race.". That is her spelling, not the existing
  table's "Race".

### D11 (Low): Catch-alls from the hardening turn program errors into user answers

- `read_xlsx` maps *any* exception to "This workbook is damaged. Open it in
  Excel, save it again, and upload that.", and logs nothing.
- `ExcelFormat.of` maps any parsing exception to General.
- Both are safe defaults for hostile files. But a bug in the 290-line reader
  or the 630-line formatter would surface as a believable message, not as an
  error anyone sees. Log the exception in both.

### D12 (Low, advisory for slice 2)

- **Percent:** `0.0%` cells (12.5 %, 8 %) are suggested as Number, 1 decimal
  place, and shown "0.1". The stored 0.125 is the held value. This is Loco K10
  again.
- **Currency:** `[$₹-4009]#,##0.00` cells are suggested as Number and shown
  without ₹ (Currency suggestion is slice 2). Chosen as Currency, they give ₹,
  2 places, stored `1234.50`.
- **Line breaks:** a Notes column with line breaks is suggested as Text, not
  Long text.
- **`[h]:mm`:** it gets `date_pattern` "mm" (the `[h]` token isn't seen as an
  hour). This is harmless today because durations aren't read into Date
  columns.

## Design review items, checked in the code

| Item | In code? | Evidence |
|---|---|---|
| 1 run lock as a session lock on `progress` | yes | `try_run_lock` before the claim, released in `finally`, connection closed if the unlock fails; `progress` has `CONN_MAX_AGE=0`; `test_the_run_lock_outlives_the_rollback` (S22 caught) |
| 2 attempt token, conditional writes | yes (one test gap) | claim `… WHERE status='queued' RETURNING attempt`; `_progress` raises unless rowcount 1; `_finish` and `history.state` match the attempt; the final update raises `ProgressLost` unless 1 row. The final guard is untested (S12, D8) |
| 3 sweep for stalled jobs, `retry=False` | **no** (`retry=False` yes) | no periodic task (D2) |
| 4 one liveness function | yes | `history.state`, using `pg_try_advisory_xact_lock` in `atomic()`; its only caller so far is `GET /api/imports/<id>` |
| 5 run order | yes, minus the retry | parse the stored original, then `atomic()`, then the rights re-check, then plan, then DDL with `lock_timeout 30s`, then batches of 500, then the final update; no DDL retry |
| 6 lock order | written down | `tables/locks.py`; slice 1 relies on Procrastinate's `newtable-<module>-<key>` lock, and `lock_import_exclusive` is unused (D7) |
| 7 timeouts and the stall rule | timeouts yes, stall rule **no** | web `lock_timeout 3s`, `idle_in_transaction 30s`; the job sets `10min`/`5min`/`60s` with `SET LOCAL`; `worker_pid` stored but unused (D6) |
| 8 test isolation | yes | `fb2_django_t_<sha1(server path)[:8]>`: the builder's is `…_06a3dc85`, mine `…_b8c35baf`, e2e `…_e2e`; close-all and drop retried; Procrastinate tables truncated at session start and after committing tests. Every run dropped its database |
| 9 Playwright, trace, review speed | yes | 10 browser tests in `check.sh`; `test_a_large_review_is_fast` (50,000 × 10 under 2 s); I measured 0.3–0.5 s per review change on 50,000 × 6 |
| 10 one `normalise_key` | yes, as V19 Q10 | Python only, stored in `name_key` (and `k_<id>` later); casefold covers ß; the test loops over its own list and İ is untested (D8) |
| 11 refuse .xls | **no** | wrong sentence; `olefile` unused (D3) |
| 12 signed preview snapshot | yes | `django.core.signing` of upload, choices hash, viewer, counts and fix rows; `start` refuses a mismatch (S20 caught) and stores `preview_fix_rows`; the viewer settings come from the snapshot |
| 13 ownership, ids, empty file | yes | `_own_upload` filters `created_by` (S15 caught); `Id = Annotated[int, Ge(1), Lt(2**63)]`; empty file gives "empty.xlsx is empty. Upload an .xlsx or .csv file with rows in it." |
| 14 one error shape | yes | `{message}` for Refused, 401, 404, 422 and 500 (no SQL); OpenAPI checked by a test; `csrf_protect` on sign-in and sign-out |
| 15 the 50 MB refusal | yes | browser check before upload; `LimitedUploadHandler` raises `StopUpload` and the server answers 413 "This file is larger than 50 MB." (60 MB checked both ways) |
| 16 the .xlsx reader | superseded | openpyxl's reader was replaced by a streaming OOXML reader (see the Codex rounds below); 1904, serial 60, `[h]:mm` and lazy sparse rows are handled; 500,000 styled empty rows: 7.0 s, "10 will be added" |
| 29 sabotage-proof tests | partly | version check: n/a yet; attempt guard (claim only, D8); job rights re-check (S14 caught); Queued with the worker stopped: not tested; refusals in the browser: one e2e test (a bad time zone) |

## Hard parts probed early

- **`kill -9` mid-import (50,000 × 6).**
  - I killed the worker's Python process at "16,500 of 50,000 imported".
  - Before any read, the line was raw `importing`, attempt 1.
  - There was no "Crash" table, no new `t_*` and 0 `AddedRecord`s.
  - The first `GET` turned the line into Interrupted with "The server stopped
    during the import. Nothing was saved."
  - The Procrastinate job stayed `doing`, which leads to D2.
- **Two imports into one new name at once.**
  - Siraj ("Race") and Asha ("race ") pressed Import on a thread barrier.
  - Both got 202 and were serialised by the `newtable-1-race` lock.
  - Siraj's line is done with 40 added. Asha's is Interrupted with
    "Purchasing already has a table called race.", with no table offered (V13).
  - There is one `tables_table` row.
- **Frozen worker, then a late commit:** see D6. The attempt guard and the
  run-lock liveness rule behaved correctly.
- **The progress connection while the import transaction is open.**
  - Progress rose every 500 rows in about 0.5 s steps (1,500 → 7,500 → … →
    50,000).
  - Asha's `GET /api/tables/2/rows` stayed within 42 ms throughout.
  - The worker parsed for about 4 s before the first batch, while the line
    said "Importing — 0 of 50,000 imported".
- **50,000-row review speed.**
  - `big.xlsx` (50,000 × 6): upload and first review 5.0 s. Changing one
    column's type and renaming: 0.33–0.51 s.
  - `fifty-thousand.xlsx` (50,000 × 3): 2.6 s, then 0.32 s.
  - The builder's "about 12 s" was for 50,000 × 10. It scales with cells and
    happens once per upload, in the request.
  - Django's memory grew by about 150 MB with one 50,000-row workbook cached;
    `_MEMORY_SIZE` keeps 4.
- **Full run:** 50,000 rows to "50,000 added" in 10.4 s.

## Browser checks (real clicks, Chromium)

| Check | Result |
|---|---|
| Try it (Siraj, from the Purchasing link) | passes, as in the verdict; `t_1` has `text, text, numeric, boolean, date`, version 1, history rows with `source_import_id` |
| Sign out → Sign in as Asha | Home shows only "Asha Suppliers"; `/tables/1` says "That doesn't exist, or you can't see it." within 161 ms |
| Sign out → Sign in as Sam | no tables; Import links still shown, refused at the end (D9) |
| Asha imports into Purchasing | "Asha Suppliers", 40 added, owned by her |
| Asha starts from Sales | empty module select, refused at Import (D9) |
| `suppliers.xls` (real BIFF8) | "This file isn't a spreadsheet. Upload an .xlsx or .csv file." (D3) |
| `small.csv`, `orders.csv` | the same message (D5) |
| 60 MB file | "This file is larger than 50 MB." before upload; the API also answers 413 |
| `suppliers-messy.xlsx` | sheet step first, with Suppliers chosen; header row 3; City "1 value had spaces around it; trimmed" / Keep them; Phone, GSTIN and Since Text; Rating "2 of 40 don't fit"; then D1 and D12 |
| `suppliers-to-fix.xlsx` | "15 will be added · 5 will go to Rows to fix", with "Quantity: has decimals (2)", "Rating: isn't a whole number (2)" and "Notes: is longer than 255 characters (1)"; samples show 3.5 as written (D1 applies) |
| `formats.xlsx` (openpyxl) | ms date-time → "Dates with times", "Shown to the minute, as most cells show", "Times read as India Standard Time", stored `09:45:07.25+05:30`; `0.00` → Number, 2 places, `12.345` shown 12.35; General 12.5 → "General format, as most cells show"; `00000` → D4; `0.0%` and ₹ → D12 |
| `strings.xlsx` (rich text, emoji, Tamil, `_x000D_`) | "Bold part end", "emoji 😀", "Tamil தமிழ்", and CR decoded |
| Name taken ("Race") | Interrupted with the reason, rendered in the destructive alert (D10) |

## Sabotage (one at a time, full `uv run pytest`, restored with `git checkout`)

| # | Change | Caught by |
|---|---|---|
| S1 | Number tried before Whole number | `test_each_suggested_type`, `test_samples_and_counts`, `test_the_90_percent_rule` |
| S2 | reason "Whole numbers" → "Whole number" | `test_each_suggested_type`, `test_the_90_percent_rule` |
| S3 | "N will be added" counts the rows to fix too | `test_the_preview_is_signed` (`test_everything_fits` has no misfit row) |
| S4 | NBSP removed from the key's whitespace | **not caught** (D8) |
| S5 | key rule `lower()` instead of `casefold()` | `test_normalise_key` (ß) |
| S6 | header = first row with 3 filled cells | `test_blank_or_repeated_headers`, `test_a_late_header_is_refused_not_cut` |
| S7 | milliseconds dropped from Excel serials | **not caught** (D8) |
| S8 | date-times read in UTC whatever the zone | 7 tests incl. `test_each_date_and_time_case`, `test_i_show_seconds` |
| S9 | no trimming | `test_each_text_case`, `test_im_told_about_trimmed_spaces`, `test_i_keep_the_spaces` |
| S10 | a number cell into Text stores the held number (`00042` → `42`) | `test_each_text_case`, `test_number_masks_with_literals`, `test_1904_serials_below_one` |
| S11 | attempt guard: the claim ignores the status | `test_a_second_job_does_nothing` |
| S12 | attempt guard: the final `done` update ignores attempt and status | **not caught** (D8) |
| S13 | `start` skips the right to create tables | `test_start_refuses_without_the_right` |
| S14 | the job skips its rights re-check | `test_the_job_rechecks_rights` |
| S15 | ownership check on an upload removed | `test_someone_elses_upload_is_not_found` |
| S16 | rich-text runs dropped from shared strings | `test_rich_text_runs_decode_one_by_one` |
| S17 | inline strings read as blank | 5 tests incl. `test_inline_strings_read_exactly` |
| S18 | Windows epoch off by one day | 7 tests incl. `test_samples_and_counts`, `test_the_new_table_opens_with_every_row` |
| S19 | "all N fit" → "all N fits" | `test_samples_and_counts` |
| S20 | `start` ignores the choices hash | `test_start_checks_the_snapshot`, `test_metadata_that_must_fit_its_fields` |
| S21 | ms rounding truncates (09:14:59.9999 → .999) | `test_each_date_and_time_case` |
| S22 | run lock released before the interrupted write | `test_the_run_lock_outlives_the_rollback` |
| S24 | DST-gap check removed | `test_a_time_in_a_dst_gap_doesnt_fit` |
| S25 | Text limit 255 → 256 | **not caught** (only 300 characters is tested) |
| S26 | Yes/No accepts "maybe" | `test_each_yes_no_case` |
| S27 | serial 60 read as a real date | `test_serial_60` |
| S28 | no progress write per batch | **not caught** |
| E1 | `excel_format`: no thousands separators | 6 tests incl. `test_each_number_and_currency_case`, `test_rs_means_rupees` |
| E2 | General's scientific threshold 1E15 → 1E16 | **not caught** |
| E3 | millisecond formats read as seconds | **not caught** |
| E4 | `mm` before `ss` no longer minutes | **not caught** |
| E5 | Rs/INR in a format code not a rupee | **not caught** |
| E6 | commas before the point don't scale | **not caught** |

**Caught: 23 of 33**, every one of the brief's examples except key whitespace
(S4) and milliseconds from the serial (S7):
- the suggested type (S1);
- a reason text (S2);
- the "N will be added" count (S3);
- key letter case (S5);
- the header row (S6);
- the time zone (S8);
- trimming (S9);
- leading zeros in the reader (S10);
- the attempt guard's claim (S11);
- the right to start (S13);
- the ownership check (S15).

Each run took 39–66 s. `git status` was clean after every one.

## Scenario coverage (slice 1)

Every scenario has a pytest test marked `@pytest.mark.scenario("<name>")`, and
`scripts/trace.py` fails if one is missing. Each asserts its THEN, comparing
quoted wording exactly. Six also have a Playwright test of the same name.

| Task | Scenario | Test asserts |
|---|---|---|
| 1.1 | A workbook with one sheet | `first_step == "header_row"`, one sheet "Suppliers" with 41 rows; e2e: the header heading appears and there is no Sheet step |
| 1.2 | Header on row 1 | header row 1, names, 12 data rows, first 10 rows shown; e2e "Row 1 is the header; the 40 rows below it are the data." |
| 1.3 | Into a new table | `{"kind": "new", "name": "Suppliers", "module": Purchasing}` from `suppliers-2026.xlsx`; e2e "The new table “Suppliers” will be in Purchasing." |
| 1.4 Text | Each Text case; I'm told about trimmed spaces; I keep the spaces | the 7-row table incl. `00042` from a `00000` number, 300 characters and NUL don't fit; "12 values had spaces around them; trimmed" + "Keep them"; kept spaces in samples, City still trimmed |
| 1.4 Numbers | Each case; The most common format; The most common currency; I change the currency; I change the decimal places; Cells in General format; A column changed to Currency; Rs means rupees | stored type and value plus shown text per row; "2 decimal places, as most cells show"; "₹, as most cells show", "2 of 32 don't fit", "is in $, not ₹"; "30 of 32 don't fit", "is in ₹, not $"; "12.345", "3 decimal places"; "12.5", "1.23E-16"; ₹ with 2 places, both changeable; 1200.00 / ₹1,200.00 |
| 1.4 Dates | Each case; How precisely times are shown; I show seconds; I see my time zone; I change the time zone | every row, incl. 09:14:59.9999 → 09:15:00.000 and kept to the ms; "Shown to the minute, as most cells show" + "Change"; "14/06/2024 09:45:07"; "Times read as India Standard Time" + "Change"; "Times read as UTC" and stored `…09:15:00+00:00` |
| 1.4 Yes/No | Each Yes/No case | TRUE/FALSE cells, Yes/y/1/TRUE, No/N/0/false, "maybe" → "isn't yes or no" |
| 1.5 | Each suggested type (6 of 13) | type and exact reason for Yes/No, Whole number, Number, Date & time, Date and Text |
| 1.6 | Samples and counts | 5 columns, 3 samples each, "all 40 fit" and "1 of 40 don't fit" |
| 1.7 | Everything fits | "40 will be added", "Import 40 rows", no groups |
| 1.8 | The new table opens with every row | Queued, then done, "40 added", table "Suppliers", 40 rows, the first and last row's cells; e2e "40 records", 41 rows |

**Gaps (none blocking):**
- The value tables are read through `values.read` with hand-built `Cell`s, so
  the file → `Cell` step for milliseconds isn't covered (S7).
- "I keep the spaces" asserts the samples, not the stored rows.
- Technical tests: 86, most added by the Codex rounds.

## The Codex rounds (V18, V19)

- **Size.** From 20a274c to fb04288: 23 rounds, +2,110 / −190 lines in 46
  files, 923 of them tests. The slice itself, scaffold included, was +8,221.
- **What they bought.**
  - A streaming OOXML reader in place of openpyxl's reader:
    `_xlsx.py` (287 lines) and `_ooxml_strings.py` (72 lines).
  - V19's limits:
    - cells per sheet and per workbook;
    - 1,000 columns;
    - 1 GB uncompressed;
    - 200 M characters;
    - 100-character names.
  - Damaged-workbook refusals.
  - About 50 edge-case tests: DST gap and overlap, year 10000, exponent width,
    surrogates, `_x005F_`, serial 60, 1904, sparse sheets, out-of-order cells,
    and the defused-XML entity test.
- **Did the hardening add risk?**
  - **The reader is correct on everything I gave it:**
    - 1,604 cells of an openpyxl workbook: shared strings, rich text with bold
      and italic runs, Tamil, emoji, tabs, line breaks, ms date-times, dates,
      times, booleans, `#N/A`, big and tiny numbers, hidden and sparse sheets;
    - 200 rows of XlsxWriter inline strings, with cached formula results;
    - a hand-edited sheet with an inline rich run, a phonetic run (skipped), a
      cell with no `r`, cells out of order, `t="str"`, an uncached `1/0`,
      `#DIV/0!`, and a dangling shared-string index (→ `#REF!`).

    The only differences from openpyxl were 37 strings where openpyxl leaves
    `_x0041_` and `_x005F_x0041_` undecoded and the reader decodes them as
    Excel does.
  - **The parser is still defused.** openpyxl's `fromstring` and `iterparse`
    come from defusedxml when it is installed (checked in
    `openpyxl/xml/functions.py`).
  - **The risk is in what surrounds it:**
    - two catch-alls hide bugs as user messages (D11);
    - `excel_format.py` (630 lines) behaves correctly on 32 of 32 codes I
      rendered against Excel's output, but its tests catch 1 of 6 sabotages
      (D8).
  - **The cost was focus.** The rounds went deep on edge cases while
    review-required items stayed undone: the sweep, the stall rule and the
    `.xls` sentence (D2, D3, D6). D1's dropped rows weren't stopped either.

## Code quality (codebase-design vocabulary)

- **Deep modules behind small interfaces.**
  - **`tables.values`** is the strongest module. Its interface is
    `read(cell, column, reading) → Fits | DoesntFit`, plus `show_value`,
    `settings_for` and `suggest`. One reader per type sits behind it, in
    `_readers.py`, 245 lines. `ColumnSpec` is built from a stored `Column` or
    a planned one.
  - **The suggestion goes through the readers** (`_fits`), so a suggestion and
    a reading can't disagree. That is why D4 needs a rule in the suggestion,
    not in the reader.
  - **`imports.spreadsheet`** exposes `open_workbook`, `open_upload`, `store`
    and `Workbook.rows`, and hides the zip, the XML, styles, shared strings,
    the budgets and the cache.
  - **`imports.pipeline`** is the import pipeline:
    - `review(upload, choices, user, viewer) → Review`;
    - `start(...) → Import`;
    - `_plan.plan` (frame, then columns, then check, then preview), shared by
      the review, `start` and the job, so the three can't drift.
  - **The API handlers** are 3–10 lines each.
- **One reader and one rule-checker for the import and Rows to fix.**
  `values.read` and `_check.check` are the only paths. Rows to fix doesn't
  exist yet, so the sharing is untested by use. Its seams (`Reading` stored on
  `ImportColumn`, held cells) are in place.
- **One row-save path.** `records.save_rows(table, drafts, by, source)` writes
  the rows and their `RecordChange` history in bulk, and nothing else writes
  records. It applies no table rules yet: required, unique and keys are slice
  3–5 work.
- **SQL built only from ids.**
  - `_runtime_sql` builds `t_<int>`, `c_<int>` and `k_<int>` through
    `psycopg.sql.Identifier`, and binds every value.
  - The other dynamic SQL is the choice between two advisory-lock function
    names in `locks.py`, and status values as parameters in `import_job`.
  - Names people type live only in `Table` and `Column` rows, with a
    `(module, name_key)` unique constraint.
- **Duplicated rules.** These are small, but they will drift:
  - the "unstorable character" regex appears 4 times (`_readers`, `_frame`,
    and twice in `choices`);
  - `NAME_LIMIT = 100` twice (`destination`, `_plan`);
  - `SERVER_STOPPED` twice (`import_job`, `history`);
  - `_filled` and the "≥ 2 filled cells" header rule twice (`_workbook`,
    `_frame`);
  - 50 MB three times, plus the front end.
- **Other notes.**
  - `import_job._work` builds its own `Destination` and `NewColumn` list
    instead of going through `start`'s helpers. That is acceptable for now.
  - The parsed-workbook cache is a module-global `OrderedDict` of 4 entries,
    per process. The column memo is locked and bounded.
  - `mypy` isn't configured (the builder disclosed this).

**Score: 7/10.** The values module, the shared plan, ids-only SQL and the
attempt and run-lock design are strong. The deductions:
- a summary that misreports dropped rows (D1);
- review-required liveness items missing (D2, D6);
- documentation that describes absent code (D7);
- a large formatter whose tests pin little (D8);
- the catch-alls (D11).

## Commands and timings (fresh clone)

| Step | Command | Result | Time |
|---|---|---|---|
| clone | `git clone … && git checkout f296458` | ok | 0.2 s |
| env | `cp …/secrets/fb2-django.env server/.env`, sed `DB_DATABASE` and the `DATABASE_URL` database to `fb2_django_t_v1chk` (checked by key match, never printed) | ok | — |
| dev database | `createdb fb2_django_t_v1chk` (via the `postgres` maintenance database, as `fb2_django`) | ok | <1 s |
| install | `cd server && uv sync` | ok (uv cache warm) | 0.3 s |
| migrate | `uv run python manage.py migrate` | ok | 4.4 s |
| seed | `uv run python manage.py seed` | 4 users, 2 modules | 1.9 s |
| web | `pnpm install` / `pnpm exec playwright install chromium` | ok (caches warm) | 2.1 s / 0.9 s |
| spec CLI | `npm ci` | ok | 1.4 s |
| all checks | `./scripts/check.sh` | openspec 1 passed; trace OK (195 scenarios, 29 with a test, 86 technical); no missing migration; **155 passed**; API client up to date; tsc clean; **10 passed** Playwright; "all checks passed" | **73.4 s** (pytest about 40 s, e2e 17.7 s) |
| git | `git status --porcelain` | clean | — |
| users | `manage.py shell`: a generated password for every seeded user, plus `vera` | ok | — |
| run | `runserver 127.0.0.1:5291`, `procrastinate worker --concurrency 4`, `vite --port 5292` (started separately so the worker could be killed alone) | up in 6 s | — |
| sabotage | 33 × `uv run pytest -q` | see above | 39–66 s each |
| review, 50,000 × 6 | API upload / later reviews | 5.0 s / 0.33–0.51 s | — |
| import, 50,000 × 6 | API until done | "50,000 added" | 10.4 s |
| styled empty rows | 10 rows + 500,000 × 6 styled blanks (6.5 MB) | "10 will be added" | 7.0 s |

## The verifier's own notes (disclosed)

- **Connections.** I connected only to `fb2_django_t_v1chk`, the test
  databases the runs made, and the `postgres` maintenance database (to create,
  drop and list databases). I never connected to `fb2_django`.
- **Credentials.** No credential was printed. Every psql call went through a
  wrapper that reads `server/.env` and masks the password and any URL in its
  output.
- **One package from PyPI.** To make a real `.xls`, I ran `xlwt==1.3.0` once
  through `uv run --no-project --with`, in an isolated environment.
- **Browser.** I used my own Playwright script rather than the MCP browser.
  Screenshots went only to the scratch folder and were deleted with it.
- **Wait loop.** My first wait loop matched "will be added" on the preview, so
  two runs printed "Queued" as their last state. I re-checked those lines in
  the database (done), and used a stricter wait for the name-taken run.

## Cleanup

- Stopped my server, worker and Vite by PID. Ports 5291 and 5292 are free.
- Dropped `fb2_django_t_v1chk`. Every `fb2_django_t_b8c35baf` and `…_e2e`
  database was dropped by its own run. Only `fb2_django` remains.
- Removed the clone (with its `.env` copy), my generated files, the
  screenshots, logs and tools from the scratch folder.
- The builder's checkout and `fb2_django` were not touched.
