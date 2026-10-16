# Verification 2: v2-adonis, checkpoint 2 (slices 1–4)

Checked: `featherbase-stack-implementations/v2-adonis`, branch `v2/adonis`, commit
**e6e587d**, cloned fresh into a scratch folder of its own (the builder's checkout
and `fb2_adonis` were never touched; the secrets file was read once by a script to
build my own `.env` for a throwaway `fb2_adonis_t_v2c2`). Spec: the clone's
`openspec/` (tasks.md sections 1–4). Context: VERIFY-1 (F1–F11), the design review
([R1]–[R12]), the owner's decisions, VERIFY-CHECKLIST.md, design.md and
FRAMEWORK-USAGE.md. Date: 2026-10-02, 15:05–15:50 IST.

## Verdict: PASS

Everything checkpoint 1 asked for is done and holds up: a fresh clone follows the
README to a clean tree with lint, typecheck and three green test runs (201 tests,
35 s each); every slice-2–4 scenario has a test that asserts its THEN; twelve of
fourteen sabotages across slices 2–4 turned the named test for the broken rule
red (the two that stayed green are the client-side guards R5 and R6, G4 below);
the real-browser walk through my own
workbooks (openpyxl, not the builder's) stored every value exactly; the hand fix,
Round all, Add as an option, Fill selected and Fill all, Make Long text, discard,
export, the editor under a reload and two people on one waiting row all behaved;
a SIGKILLed worker 0.46 s into a 50,000-row run left nothing behind and the
import ended Interrupted on the second delivery; F1–F11 are all fixed.

What I found is below: six findings, none High. G1 and G2 are the two I would fix
before slice 5 touches the same code (a suggestion that contradicts its own
reading; a CSV with a NUL character failing the whole import instead of one row).
The rest are API-only 500s on inputs the UI never sends, the two client-side
guards (R5, R6) that no test pins down, and cosmetics.

## Findings

Severity: High = wrong or lost data, or a flow a person cannot complete; Medium =
a documented promise not kept, or a 500 where a 4xx belongs; Low = cosmetic or
advisory.

### G1 (Medium) A Single choice suggestion whose own values don't fit it

- **Steps:** a column Rating with 17 cells holding the number 4, "n/a" twice and
  "twelve" once (20 rows). Upload, go to Columns.
- **Expected:** a suggestion whose values fit, or at least options that include
  `4`.
- **Actual:** "Single choice · 3 different values · **17 of 20 don't fit**",
  misfits "Row 2: 4, Row 3: 4, …". Whole number loses (85% < 90%), Single choice
  wins because `suggestType` counts number cells by their shown text, but
  `decideOptions` in `app/values/reading.ts` builds the options from text cells
  only (`texts(cells)`), so the 17 number cells match no option. The reader
  itself (`readers/choices.ts`) does accept number cells; only the options are
  missing. The person sees the contradiction, so nothing is silent, but a
  suggestion that fails 85% of its values is the [R7] class the review warned
  about. Either derive options from every cell's shown text or exclude columns
  with number cells from the choice suggestion.

### G2 (Medium) A NUL character in a CSV fails the whole import

- **Steps:** `nul.csv` with `Name,Code` and a row `A,x\0y`; upload (accepted),
  import into a new table.
- **Expected (Q3, decided):** that row goes to Rows to fix with "Code: … has a
  character that can't be stored"; the rest is added.
- **Actual:** import 8 ends `interrupted`, "The import failed. Nothing was
  saved."; the worker log shows the `rows_to_fix` insert failing (`jsonb`
  rejects `\u0000`). `readCell` does produce the `unstorable_character` misfit,
  but `RowsToFix.hold` then stores the original cells as `jsonb`, which cannot
  hold the character either. The same insert fails for a one-row edit:
  `PATCH /rows-to-fix/14` with `"a\u0000b"` → 500 "Something went wrong. Nothing
  was saved." Strip or escape the NUL in the stored cell (keeping the misfit),
  or store cells as `json`/`text`.

### G3 (Medium, API only) Two 500s with stack frames on inputs the UI never sends

- `POST /tables/5/rows-to-fix/fix` `{kind: "make_long_text", columnId: <a
  Whole number column>}` → 500 `{"message":"Only a Text column becomes Long
  text","name":"Error","frames":[…absolute paths…]}` (`TableCatalog.changeColumn`
  throws a plain `Error`). Should be 4xx with that message.
- `POST /imports` twice with the same `uploadId` (the file was already moved by
  the first start, but the parsed workbook is still in the 15-minute cache, so
  the review passes) → 500 `Cannot move file from "pending/1/<uuid>" to
  "imports/7/original"` with frames. The transaction rolled back (no import 7
  exists), so nothing is lost; but a double submit of Import is the realistic
  way to hit it. Check the pending key exists before creating the Import, and
  answer with F1's "This upload has expired".
- In development the kit's handler also prints frames with absolute paths for
  plain 400/404s (`GET /imports/abc`, malformed JSON); `debug = !app.inProduction`
  hides them in production, so this is dev-only and not counted.

### G4 (Medium) The two client-side guards, [R5] and [R6], are not pinned by tests

- **[R5], the editor under a reload.** The browser test
  (`editor_under_reload.spec.ts`) has Asha change the row through a direct
  call and then presses Enter, with no list reload in between. So an editor
  that reads the row's *latest* version from props instead of the one it
  opened with (sabotage S8) still sends the old version and still gets the
  409: 201 passed. The real FAIL O/P/Q/R sequence is: editor open → the other
  person saves → the list reloads under the editor (a poll, a group fix, a
  filter) → Enter. Add a `reload()` (or a second group fix) between Asha's save
  and Enter; S8 then fails. The server half is pinned (S10 fails two tests),
  and my own browser run of the full sequence (Round all under an open editor,
  then Asha's save, then Enter) behaved, so this is a test gap, not a bug.
- **[R6], late review replies.** design.md §12 says the slice that introduces
  it tests it; none exists. Removing `if (next.revision !== revision.current)
  return` in `use_import_review.ts` (S9) left all 201 green. The mechanism is
  present and reads correctly (monotonic revision, abort of the previous
  request, reply dropped unless its revision is the latest), but it is the
  class that lost the earlier build its first click. A browser test that
  delays the first review reply and sends a second change would do.
- A control sabotage (Enter does nothing) failed 3 browser tests, so the
  bundle the browser tests run is live; these two are green for want of
  coverage.

### G5 (Low) Group-fix and review inputs accepted silently

- `fill` with no `value` → 200 `{"fixed":0,"open":3}`, and the three rows'
  Supplier name cells are now `{"kind":"text","text":""}` with their versions
  bumped (the controller defaults `value` to `''`). Require a value for `fill`
  (the UI does).
- `PATCH /rows-to-fix/13` with a column id of another table (`{"1":"zzz"}`) →
  200, the stray cell is stored in `current_cells` and the version bumps.
- A review draft with `currency: "XXX"` is accepted and shown as "XXX";
  `phoneCountry: "ZZ"` is accepted; `destination.moduleId: 999` silently falls
  back to the first module (the start still authorises on the real module, as
  F9 noted). `headerRow: 99999` gives an empty review rather than a message.

### G6 (Low) Cosmetics and small deviations

- A column of formulas saved without a value (openpyxl `<f>…</f><v/>`) is
  suggested as "Single choice · 1 different values" with "12 of 12 don't fit"
  and samples "(no saved value) · (no saved value) · (no saved value)". Text
  (or "No values") would read better.
- V5 says value problems are listed before table-rule problems "in the preview
  groups too". The preview lists groups in order of first occurrence by row, so
  "Supplier name: is blank (3)" came before "Quantity: has decimals (3)" when
  the blank was on an earlier row. Per row the order is right ("Rating: “n/a”
  isn't a whole number; Supplier name: is blank").
- "Read me — 0 rows" in the sheet chooser for a notes sheet that has 2 lines:
  correct by the ≥2-filled-cells rule, but "0 rows" next to a sheet with text
  in it looks like a bug to a person. "no header" would say why.
- The Sri Lanka fallback stores "+94 9800040002" (no grouping) for a 10-digit
  Indian mobile; the design says so (fallback keeps the written grouping), just
  noting it is what a person will see.
- `TableCatalog.changeColumn` sets `lock_timeout = '5s'` [R2] but a timeout
  surfaces as the generic "Something went wrong" rather than the design's
  "Products is being changed by an import. Try again when it finishes."

## Status of F1–F11

| # | Was | Now | Evidence |
|---|---|---|---|
| F1 | "Factory has thrown an error" | **Fixed** | `photo.jpg` and an empty `.csv` → 422 "This file isn't a spreadsheet…"; unknown uuid → 404 "This upload has expired…"; the wizard shows the message under the file box |
| F2 | `00043` lost | **Fixed** | my `00000`-formatted column suggested Text, samples `00043 · 00044 · 00045`, stored `00043` (read back) |
| F3 | required/unique/key not enforced | **Fixed** | Key on Code → "1 repeated key" on the card and "Code: is also in row 6 (1)" in the preview; the run held row 8; `t_2_c_15_unique` index on `lower(regexp_replace(c_15, '[\t\n…﻿]', '', 'g'))`; Required → "3 blank in a required column" and 3 rows held |
| F4 | 500 on bad ids | **Fixed** | `/imports/abc`, `/tables/9999999999`, `/rows-to-fix/abc` → 404; a database error → "Something went wrong. Nothing was saved." (seen in G2) |
| F5 | review passes what the run can't store | **Fixed** | a 136-character header → blocker "The column name “Primary contact person responsible for p…” is longer than 100 characters. Rename it."; renaming Supplier name to "code" → "Code (2)" with "Another column is called Code" |
| F6 | no stalled sweep | **Fixed** | `app/imports/sweep.ts` (`sweepStalledImports`, `stalledLine`), `start/scheduler.ts` schedules it, three functional tests; the import page carries `stalled` |
| F7 | dirty tree, lint failing | **Fixed** | `git status --porcelain` empty after the whole README and after the dev server ran; lint exit 0 |
| F8 | start re-runs the review | **Fixed** | 50,000 × 4: preview 0.06 s and start 44 ms after a 0.74 s columns step (memoised) |
| F9 | cosmetics | **Fixed** | "(no saved value)" in samples and misfits; Asia/Kolkata in the zone list; unknown module → 404 (test) |
| F10 | percent advisory | **Closed** | `0.0%` cell → "Percent · Percent cells · 1 decimal place, as most cells show", stored `12.5`, shown `12.5%`; plain numbers → "Plain numbers read as percentages (12.5 = 12.5%)" with "Read as fractions" |
| F11 | doc drift | **Fixed** | FRAMEWORK-USAGE rows for transformers, events and `drive.fake()` corrected; design.md §13 "Built beyond the spec" lists ten items, each of which I found in the code |

## What passed

**Fresh clone, README in order** (Node 24.12, PostgreSQL 17): `npm ci` 4.7 s (855
packages, 0 vulnerabilities); `cp .env.example .env` and fill; `generate:key`;
`createdb`; `migration:run` 0.76 s (6 migrations, schema classes regenerated as
committed); `db:seed` 0.63 s; `playwright install chromium` (present). `git status
--porcelain` empty before and after, and still empty after `npm run dev` had run.

**Every value type, my own openpyxl workbook** (12 rows, 14 columns), in headless
Chromium: Discount `0.0%` → Percent, 1 decimal; Rate `0.00` → Number, 2
decimals; Amount `"₹"#,##0.00` → Currency ₹; Code `00000` → Text `00043`; When
`dd/mm/yyyy hh:mm` with 09:45:07.250 → Date & time, "Times read as India Standard
Time"; Since text dates ("11/02/2021", "25/12/2020", "03/04/2021") → Date, "Dates
read as day/month"; City (Chennai/chennai/Mumbai/Pune/pune, 12 rows) → Text by
the quarter rule (3 distinct is not fewer than 3), and once set to Single choice:
"chennai and Chennai merged as Chennai" with "Keep them apart", and the same for
pune; Website → URL, "https:// added to 11 links"; Phone → "11 phone numbers
tidied", "+91 44 2345 6789"; changing the country to Sri Lanka → "+94 44 2345
6789"; Email; Active TRUE/FALSE → Yes/No; Doubled (formulas with no saved value)
→ "12 of 12 don't fit", skipped; Notes with one `#N/A` → "1 of 12 don't fit".
Preview "11 will be added · 1 will go to Rows to fix", "Notes: is an Excel error
(1)". Stored (read back with psql): `12.5` (numeric), `12.345`, `1234.50`,
`00043`, `2024-06-14 09:45:07.25+05:30` (`timestamptz(3)`), `2021-02-11` and
`2021-04-03` (day/month), `Chennai` for the row that said `chennai`,
`https://acme.in`, `+94 44 2345 6789`, `t`; `data_columns.options` =
`["Chennai","Mumbai","Pune"]`; the `#N/A` row open in `rows_to_fix` with the
error cell kept as `{"kind":"error","shown":"#N/A"}`.

**The messy file**: a "Read me" sheet (2 lines), "Suppliers" with a title in row
1, an empty row 2, the header on row 3 (Supplier name, Code, City, Supplier
name, blank, a 136-character header), an empty row among the data, and a hidden
"Archive". The chooser listed Read me (0 rows), Suppliers (6 rows, chosen),
Archive "hidden"; row 3 was the header; "Rows 1–2 above the header are not
imported."; naming the table "Every type" → "Purchasing already has a table
called Every type." with "Import into Every type" and Next disabled; "Vendors"
accepted; columns named Supplier name, Code, City, Supplier name (2), Column 5,
and the long one with F5's blocker; Key on Code → "1 repeated key"; "Link to
Every type" → "6 of 6 don't fit" (no matches, as expected); preview "5 will be
added · 1 will go to Rows to fix", "Rows 1–2 above the header and 1 empty row
are not imported.", "Code: is also in row 6 (1)". The destination step also
offered "Every type (Purchasing, 3 of 6 columns match)" as an existing table and
blocked it with "Importing into an existing table arrives with slice 5." (honest).

**Rows to fix, my own file** (20 rows: blank names on 5, 9, 12; 3.5/2.5/4.25 on
6–8; "n/a" on 17 and 19; "twelve" on 20; 349 characters of Notes on 14): with
Supplier name required, Rating and Quantity Whole number and Notes forced to
Text, the preview said "10 will be added · 10 will go to Rows to fix" with the
four groups; "10 sent to Rows to fix" opened the tab with "Rows to fix (10)",
problem cells highlighted (`aria-invalid`), each row "open · to be added". Then:

- hand fix: Edit Rating on row 17, type 3, Enter → added (9 left);
- editor under a reload: Edit Rating on row 19, type 7, press **Round all 3**
  (the list reloads) → the editor stayed open with "7"; Enter → added;
- Round all 3 → rows 6–8 added with 4, 3, 4, `record_history.note = 'rounded'`,
  versions 2;
- Add as an option: this cannot arise for a new table (V5), so I removed Pune
  from `data_columns.options` in my database and reopened the tab: the [R4]
  recheck persisted "City: “Pune” isn't one of the options; Supplier name: is
  blank" on rows 5 and 9, and "Add Pune as an option" appeared; pressing it put
  Pune back and left both rows open on the blank (correct);
- Fill selected: ticked rows 5 and 9 ("Fix a group at once (2 selected)"),
  typed Unknown, Fill all with… → 2 added, "Supplier name: is blank (1)" left;
  Fill all with "Nobody" → row 12 added;
- Make Notes Long text → column `long_text`, row 14 added with 349 characters;
- Discard row 20 with "not a real rating" → "Rows to fix (0)"; Status =
  Discarded lists it with the reason;
- Export: `?status=discarded` → one line (Row, Reason, the file's six columns);
  `?status=added` → nine lines with current values (Unknown, Nobody, 4/3/4, 3,
  7); the "Every type" export kept the number cells as numbers with their
  formats.
- `import_added_records` has 19 rows for the import after the fixes (10 + 9).

**Two people on one waiting row** (Vendors row 8, Code "SUP-007", now "already
exists" after the recheck): Siraj opened the editor and typed SUP-010; Asha, in
a second browser context, changed it to "sup-007" (still exists) and saved;
Siraj pressed Enter → the alert "Asha changed this row while you were editing
it. Your change wasn't saved; here is the row as it is now.", the row showed
"sup-007", the editor kept "SUP-010"; Enter again → added, "Rows to fix (0)".
Over the API, two simultaneous fixes of two open rows with the same new key
"ZZ-1"/"zz-1" → one added, the other "Code: “zz-1” is also in row 101"; no 500
(see the code note on the unique-violation fallback).

**Kill the worker**: a 50,000-row import started over the API; a script killed
my `node ace queue:work` (SIGKILL, child and npm parent) 0.46 s after
`started_at` was set. Left behind: no table, no `data.t_*`, no rows to fix, no
added-record rows; the import stayed `importing` while no worker ran, and 2 s
after a worker restarted (77 s later) it was `interrupted` with "The import
stopped before it finished (the worker restarted). Nothing was saved." A
fresh 50,000-row run with a live worker finished in 2.5 s.

**Rights** (Sam, viewer on "Every type", nothing on "RTF2"): Sam sees the Rows to
fix tab and the export of the table he can view; on the other table every fix,
discard and export is 403 "Access denied"; Sam cannot start an import with
Siraj's upload id ("This upload has expired", [R12]).

**Bad input** (beyond G3/G5): malformed JSON → 400; unknown upload → 404;
`.jpg`, empty `.csv` → 422 with the spec's message; `?import=abc`, `?status=bogus`,
a 3,000-character `?problem=` → 422 with field messages; `PATCH` with a string
version, an array for cells, a number for a cell → 422; unknown row → 404;
`fix` with `kind: bogus`, `rowIds: ["a"]` → 422; `fix` with a column of another
table → 409 "That column is not in this table."; `discard` with `[]` or no
reason → 422; row ids of another table → `{"discarded":0}` / `{"fixed":0}`; a
link column without a table → 422 "Choose the table each link column links
to."; a link to table 9999 → 422 "Choose a table you can view to link to."; a
300-character sheet name, a 200-character search → 422; unknown route → 404.

**Timings for 50,000 × 4** over the API: upload and parse 0.5 s; header step
0.06 s; columns 0.74 s; preview 0.06 s; preview with a key column 0.09 s; start
44 ms (browser-measured).

## Traceability

- `npm run trace`: every scenario of tasks.md sections 1–4 is listed with a
  test of the same title; 27 tests name no scenario (F1–F9 regressions, [R5],
  normalizeKey, the sweep, axe, the Try-its, profile settings), all
  supplementary. No `.todo`, `.skip` or `.only` anywhere under `tests/`.
- A second read of every slice-2–4 test body (delegated, then spot-checked by
  me on percent, text dates, choices, links, fix_a_row, rows_to_fix,
  editor_under_reload): each asserts its THEN with exact values or wording,
  through the app's real path (`buildSheet` → `openWorkbook` → readers →
  `formatValue`/`reasonText`; HTTP routes for fixes, discards and exports; a
  real linked table for links). Caveats worth knowing: "Each reason" covers 16
  of the 22 reasons (the six others belong to slices 5 and later, except that
  "is also in row <n>" is asserted only by its code, never by its text); "I
  cancel" can only be near-tautological for a new table (the sequence does not
  exist yet; the real test is slice 5's existing table); the
  password-protected fixture is a hand-built CFB with the encryption streams,
  not an Excel-encrypted file; "The name is taken" asserts
  `nameTakenBy.canImportInto` rather than the "Import into Suppliers" label
  (I saw the label in the browser).
- Commits: one task per commit since checkpoint 1, and each commit whose tests
  passed at once says so and names the sabotage that turned them red (2.2: "15
  of 16 red"; 3.2: "2 of 4 red"; 3.5: key-first swapped; 4.4: [R5] "seen red
  first"; 4.5 and 4.6: order swapped / misfit blanked). The claims match what
  my own sabotages did to the same tests.

## Sabotage (each in a detached worktree of the clone, full suite per change, file restored after)

| # | Change | Result (of 201) |
|---|---|---|
| S1 | `readers/numbers.ts`: an Excel percent cell stored as its fraction (0.125) | 4 failed: "Each Percent case" ×3 rows, "the review shows each default…" (`0.1%` vs `12.5%`) |
| S2 | `text_dates.ts`: the majority order swapped | 6 failed: "Each text-date case", "I see the order", "Each reason", the slice-2 Try it |
| S3 | `reading.ts`: spellings never merged (grouped by exact text) | 2 failed: "I'm told about merged spellings", the slice-2 Try it |
| S4 | `readers/link.ts`: display column matched before the key | 1 failed: "Each link case" (the key-wins row) |
| S5 | `rows_to_fix.ts`: `list` never rechecks waiting rows [R4] | 1 failed: "A repeated key is checked against the table" |
| S6 | `rows_to_fix.ts`: Round all rounds down | 1 failed: "Round all" |
| S7a | `shared/keys.ts`: `normalizeKey` keeps spaces | 2 failed: "normalizeKey agrees with the unique index expression", "F3: required, unique and key are enforced…" |
| S7b | `table_catalog.ts`: no unique index created | 1 failed: "F3: required, unique and key are enforced, with a real unique index" |
| S8 | `rows_to_fix_tab.tsx`: the editor sends the latest prop's version, not the one it opened with [R5] | **0 failed (201 passed)**: see G4. The [R5] browser test never reloads the list between the other person's save and Enter, so an editor that reads the latest prop still sends the stale version there |
| S9 | `use_import_review.ts`: late review replies rendered [R6] | **0 failed (201 passed)**: no test exists (G4) |
| S10 | `rows_to_fix.ts`: the server ignores `expectedVersion` | 2 failed: "[R5] a save made from an old version is refused…", "another person saves the row while my editor is open…" |
| S11 | `record_store.ts`: rule problems listed before cell problems | 2 failed: "A row with two bad cells", "Export rows from one import" |
| S12 | `rows_to_fix.ts`: a group fix ignores the selected rows | 1 failed: "Fill only the selected rows" |
| S13 | `readers/numbers.ts`: leading zeros may be numbers (number cells) | 2 failed: "F2: codes held as numbers and shown with leading zeros are Text", "F2: a number cell shown as 00043 is stored as "00043"" (the spec's text-cell case stays Text through `parseNumberText`) |
| control | `rows_to_fix_tab.tsx`: Enter does nothing in the editor (browser suite only) | 3 of 20 failed: "See the original value", "another person saves the row…", the slice-4 Try it. So client-side changes do reach the browser tests; S8 and S9 are green because of what the tests cover, not because the bundle is stale |

Twelve of fourteen sabotages turned a named test red, every one of them the
test for the rule I broke. The two that stayed green are both the client-side
guards the design review ranked highest (R5 and R6); the server-side half of
R5 is tested (S10).

## Code quality

- **Deep modules, as designed, and they stayed deep through slices 2–4.**
  `Importer` is still four methods; `column_planner` (260 lines) owns suggest →
  reading → read → review card → rule counts; `RowsToFix` (660 lines) has one
  write path, `retry`, that `edit` and every group fix go through, with the
  [R8] lock order (import row `FOR KEY SHARE` → row `FOR UPDATE` → record) and
  the [R5] version check in one place; `RecordStore` is the single save path
  for the import run and for fixes (`save` is called from `runner.ts` and
  `rows_to_fix.ts` only; `check` from the review, the run and the recheck).
  `TableCatalog.changeColumn` takes the metadata row `FOR UPDATE` before the
  change with `lock_timeout = 5s` [R2]. Controllers are thin (validate,
  authorise, one call). `shared/messages.ts` holds every reason once;
  `shared/keys.ts` holds `normalizeKey` and its SQL twin once, used by
  RecordStore's two comparisons and the index (S7a shows the test that binds
  them).
- **Readers:** one `Reader` per type with `read` and, where it differs,
  `looksLike` [R7]; Percent/Currency/Phone/Whole number/Number have the split.
  The one place the split leaks is G1 (choice options from text cells only).
- **Design drift, small:** design §2.4 says a batch that hits the unique index
  is retried row by row in savepoints and the offending rows come back as
  "already exists"; `RecordStore.insert` has no such fallback. The in-memory
  pass plus `existingKeys` make it unreachable within one import, and my
  two-at-once fix landed on the "is also in row" path; the remaining window
  (two fixes inserting the same key between check and insert) would surface
  as a database error (generic 500) rather than a problem. Worth either
  building or deleting from the design.
- **Framework-native:** VineJS validators for every input I threw at it
  (the 422s above are all VineJS messages); Bouncer `RowToFixPolicy.fix(row)`
  per action [R12]; Drive keys built from the user id [R12]; the queue's stall
  recovery plus the scheduled sweep; Lucid `trx.schema` for DDL and raw SQL
  only where the design says (`FOR KEY SHARE`, the advisory lock, the index
  expression). The hand-rolled list in FRAMEWORK-USAGE matches the code.
- **Duplication:** `cellText`/`shownText` was folded (commit 51ec6b0).
  `RowsToFix.export` filters by problem in memory after loading every row,
  while `list` filters in SQL; one of the two should go. `repeatsOfOpenRows`
  re-reads every earlier open row's cells for each row listed (O(n²) per page
  of 100 over the import's open rows); fine at hundreds, worth a map at
  thousands.
- **Honesty:** the slice-5 blocker on existing tables, the "(no saved value)"
  wording, and the commit messages that say "passed at once" are all accurate.

## Commands and timings (fresh clone, Node 24.12, PostgreSQL 17)

| Step | Command | Result | Time |
|---|---|---|---|
| clone | `git clone … && git checkout e6e587d` | clean | 0.1 s |
| install | `npm ci` | 855 packages, 0 vulnerabilities, exit 0 | 4.7 s |
| env | `cp .env.example .env` + fill, `node ace generate:key` | ok; tree clean | 0.25 s |
| database | `createdb … fb2_adonis_t_v2c2` | ok | 0.1 s |
| migrate | `HOST=localhost node ace migration:run` | 6 migrations, schema classes regenerated, tree clean | 0.76 s |
| seed | `HOST=localhost node ace db:seed` | exit 0 | 0.63 s |
| browser | `npx playwright install chromium` | already present | 0.6 s |
| typecheck | `npm run typecheck` | exit 0 | 4.2 s |
| lint | `npm run lint` | exit 0 | 4.5 s |
| trace | `npm run trace` | all slice 1–4 scenarios listed; 27 tests name no scenario | 0.15 s |
| tests ×3 | `HOST=localhost npm test` | **201 passed** each time, exit 0; no test database left | 35 s, 35 s, 35 s |
| git | `git status --porcelain` | empty after every step, and after the dev server | — |
| run | `HOST=localhost PORT=8147 npm run dev`, `HOST=localhost npm run worker` | ready in 681 ms; worker up | — |
| sabotage | 14 × `npm test` in the worktree | 36–38 s each | ~9 min |

## Cleanup

Stopped my web server, its HTTP child and both of my workers (by PID, checked by
working directory); dropped `fb2_adonis_t_v2c2` (the test runs dropped their own,
none left); removed the sabotage worktree, the clone, my workbooks, exports,
cookie files and logs. The builder's checkout and `fb2_adonis` were not touched.
