# Verification 4: v2-adonis, the spec sync to 80c8cec and VERIFY-3's H1–H11

Checked: `featherbase-stack-implementations/v2-adonis` at commit **e7bf21f4**. This round only:
`1608773..e7bf21f4`, 23 commits (the spec sync c3ae307, about 41 scenarios built or retagged, H1–H11,
and f85c973's shorter test waits).

Date: 2026-10-03, 10:55–11:40 IST. Model: Opus. I did not use a Fable model.

## Method

- **Clone.** A fresh clone in my own scratch folder (`/private/tmp/claude-501/v4chk-adonis`). The
  builder's checkout and `fb2_adonis` were never touched.
- **Spec.** `openspec/` was compared with `git archive 80c8cec openspec` from `featherbase` (read-only)
  by `diff -r`.
- **Credentials.** `.env` was made by `cp` of `secrets/fb2-adonis.env`, plus the non-database keys of
  `.env.example`. sed changed only `DB_DATABASE` and the database name in `DATABASE_URL`, to
  `fb2_adonis_t_v4chk`. Nothing in it was printed.
  - The database was created by my login and then given the same owner as `fb2_adonis`, looked up in
    `pg_database`, so the credential was never read.
- **People.** Five people, inserted with scrypt hashes from the app's own driver and generated passwords
  kept in a scratch file. The seeded people were never used.
  - Vera: admin.
  - Ed: may create tables in Purchasing; editor, with or without change-columns, on several tables.
  - Vi: viewer (later view+edit, no add, on Bulk V4).
  - Ada: add only.
  - Mo: month/day dates, New York time and the US.
  - Rights were granted with SQL, since there is no access screen.
- **Files.** Written with openpyxl and xlwt, not the builder's helpers. They include:
  - a 50,000-row file and a 50,000-row update file;
  - General-format numbers;
  - times to the minute with one 09:45:07.250;
  - clashing names, links, an `.xls` and a `.jpg`.
- **Driving the app.** My own server on port 8231 and my own workers. The browser was headless Chromium
  through Playwright from the clone's `node_modules`, with real login, clicks and typing. HTTP used the
  session and XSRF cookie.
- **Sabotages.** Nine one-line breaks, run in a separate git worktree of my clone, each restored with git
  and checked clean.

## Verdict: NOT YET

**What the builder claimed holds:**
- `openspec/` is byte-identical to 80c8cec.
- 367 tests pass, twice. The trace is 191 of 194, and the 3 without a test are the Automations.
- **All of H1–H11 are fixed**, as a user sees them, in the browser as well as over HTTP. H12 (spec drift)
  is closed by the sync.
- The hard parts still hold:
  - `kill -9` at 6,000 of 50,000 → Interrupted at +30.2 s, nothing left behind → Run again → "50,000
    added" in 4.05 s;
  - a SIGSTOPped worker's transaction now ends after about 60 s, so Run again finishes without the
    frozen process coming back;
  - two imports at once into one table queue, then run one after the other.
- Every expectation changed in the test diff is required by 80c8cec's wording. I found no laundering.
- 8 of 9 sabotages were caught, including S5, S6 and V7's key spelling, which VERIFY-3 found unguarded.

**What keeps it from ACCEPT is one new Medium, H13.** In the browser, every refused **Run again** and
every refused **Restore** shows Inertia's developer error overlay, with the raw JSON below it:

> All Inertia requests must receive a valid Inertia response, however a plain JSON response was received.

The JSON reads `{"message":"Since no longer exists in Frozen V4; start a new import.","code":"E_RUN_AGAIN_REFUSED"}`.

This is the newly built scenario "Run again after a column is gone" as a person meets it. The server's
answer is right, and the overlay leaks internals in place of a sentence on the page. The fix is a few
lines: catch the error in the two `<Form>`s, or answer Inertia requests with a flash and a redirect. Add
one browser test.

The other new findings are Low or Info:
- H14: "Import into" is reachable only by admins.
- H15: Run again's Queued state is unpinned.
- H16: undoing a new table that other tables link to (an open question).
- H17: a fast-failing run can leave its test database.

A re-check could be limited to H13, plus H14 and H15 if the builder takes them.

## Commands (fresh clone, Node 24.12.0, PostgreSQL 17)

| Step | Command | Result | Time |
|---|---|---|---|
| clone | `git clone … && git checkout e7bf21f4` | clean; `git log 1608773..e7bf21f4` = 23 commits | — |
| spec | `diff -r` of `openspec/` against `git archive 80c8cec openspec` | **identical** | — |
| install | `npm ci` | exit 0; 28 high advisories (unchanged since VERIFY-3, `braces`/`micromatch` through `@adonisjs/*`) | 8.6 s |
| env | `cp` secrets → `.env`, other keys from `.env.example`, sed of the database name, `node ace generate:key` | ok, nothing printed | — |
| database | `createdb fb2_adonis_t_v4chk`, owner set to `fb2_adonis`'s owner | ok | — |
| migrate | `HOST=localhost node ace migration:run` | exit 0, **14** migrations (3 new this round), tree clean | 0.76 s |
| seed | `HOST=localhost node ace db:seed` | exit 0 | 0.72 s |
| typecheck | `npm run typecheck` | exit 0 | 4.8 s |
| lint | `npm run lint` | exit 0 | 5.6 s |
| tests, run 1 | `HOST=localhost node ace test` | **367 passed (367)**, exit 0 | 190.2 s |
| tests, run 2 | same | **367 passed (367)**, exit 0; no test database left | 182.5 s |
| trace | `npm run trace` | exit 0; **191 of 194**; without a test: "The preview names the automations", "Automations run", "An admin turns automations off"; 69 tests name no scenario | <1 s |
| git | `git status --porcelain` after every step and after the dev server | empty | — |
| run | `HOST=localhost PORT=8231 npm run dev`, `HOST=localhost npm run worker` | login 200 within seconds | — |
| sabotage | 9 one-line breaks in a worktree, targeted files or the full suite | 8 caught, 1 not (below) | 2–188 s each |

**The trace is honest.**
- `scripts/traceability.mjs` counts a scenario only on an exact match of a `test(...)` title.
- The 194 scenario names are unique.
- There is no "not applicable" escape. Both "An .xls file, where .xls is read" and "…isn't read" have real
  tests (the second flips `imports.readXls` off).

## H1–H12: status

| # | Was (VERIFY-3) | Now | Evidence (my own files and people) |
|---|---|---|---|
| H1 | Import after losing a right silently changed the plan | **Fixed** | See [H1](#h1) |
| H2 | An undone import's page said "Interrupted" | **Fixed** | See [H2](#h2) |
| H3 | No "Queued" | **Fixed** | See [H3](#h3) |
| H4 | Link-block wording not V3's | **Fixed** | See [H4](#h4) |
| H5 | S3, S5, S6 survived sabotage | **Fixed** | Sabotages A (S5), B (S6), C (S3/V7) are now each caught by a named test (below) |
| H6 | A row that starts to fit showed no problem and no Save; stale filters | **Fixed** | See [H6](#h6) |
| H7 | Link samples were record ids | **Fixed** | See [H7](#h7) |
| H8 | A frozen worker blocked Run again with no word, unbounded | **Fixed** | See [H8](#h8) |
| H9 | Assignable ≠ able to fix; bare "Access denied" | **Fixed** | See [H9](#h9) |
| H10 | Times shown to the minute whatever the cells show | **Fixed** | See [H10](#h10) |
| H11 | Cosmetics | **Fixed, except the dev-only frames** | See [H11](#h11) |
| H12 | Clone's spec was pre-fold | **Fixed** | `openspec/` identical to 80c8cec; the trace counts 194 scenarios |

### H1

**Over HTTP:**
- Ed previews "Update matching rows on Code": "2 will be updated · 1 unchanged · 1 will go to Rows to
  fix". He then loses `can_edit` and presses Import → **422 "You can’t edit records in Products V4."**,
  and no import row is created (1 → 1).
- Ed maps Colour to "Add as a new column", then loses `can_change_columns` → **422 "You can’t change the
  columns of Products V4."**. No import, still 5 columns.
- Ada (add only) sending `mode: 'update'` → 422 "You can’t edit records in Products V4."

**In the browser,** with real clicks through File → Header → Destination → Columns → Preview:
- the preview read "Into Products V4 · Update matching rows on Code … 2 will be updated · 2 unchanged",
  with "Import 2 rows";
- I removed the right, then clicked Import → "You can’t edit records in Products V4." under the preview,
  and no import was created.

### H2

As Ed in the browser:
- Undo from the Imports tab. The dialog read "This removes the 1 row it added. / 3 rows waiting in Rows
  to fix are discarded."
- The line then read "Undone · Undone by Ed, 3 Oct 11:08".
- Clicking the file name opened `/imports/2`: "**Undone** v4-price.xlsx / Undone by Ed, 3 Oct 11:08 / It
  had 1 added in “Products V4”."

### H3

**Two imports at once (browser):** a 50,000-row import into Queue V4, and Ed's 4,000-row import 0.3 s
later. Watching Ed's import page:
- +0.12 s: "**Queued** · Waiting for a worker to start it."
- +1.18 s: "**Queued** · Waiting for another import into Queue V4 to finish"
- +3.23 s: "Imported · 4,000 added in “Queue V4”"

**Run again with no worker running:** "**Queued** · Waiting for a worker to start it." until I started a
worker, then Importing, then Imported.

### H4

- I imported 2 rows into Race V4, then made Links V4 with 3 rows linking to them.
- The undo warning read "**3 rows of Links V4 link to rows this import added.**", with `blocked: true`.
- Undo → 409 with the same sentence, and the import stayed done.

### H6

- I made the P-900 update row fit by adding P-900 to Products V4.
- Ed's Rows to fix showed "Row 5 · **Fits now** · **Save**". The row stayed `open` in the database until
  Save.
- The Problem filter now offers only "All problems".
- The Import filter tells the two same-named imports apart: "v4-price.xlsx · 3 Oct 11:07" and
  "v4-price.xlsx · 3 Oct 11:13".
- Clicking Save → `updated`.

### H7

- Orders V4 with Supplier set to "Link to Suppliers V4".
- The samples read "**Supplier 1 · Supplier 2 · Supplier 3**". `S-3` matched by key and `supplier 1` by
  display name, ignoring case.

### H8

- I SIGSTOPped the worker at 5,000 of 50,000 into a new table. It was Interrupted at +30.2 s, and
  `pg_stat_activity` showed the frozen backend `idle in transaction`.
- I started a second worker and pressed Run again. The page read "Queued · Waiting for a worker",
  then "Queued · Waiting for another import into Frozen V4 to finish".
- At +27.6 s (about 61 s after the frozen transaction's last activity) its backend was gone. The run
  went to Importing and finished "50,000 added" at +29.6 s.
- SIGCONT afterwards: attempt 2 is done, one "Frozen V4", 50,000 rows and 50,000 history rows. The thawed
  attempt committed nothing.

### H9

- The assignee list on Products V4, whose open rows are updates: **Ed, Siraj, Vera**. There is no Ada (add
  only) and no Vi (viewer).
- The browser picker read "Choose a person… · Ed · Siraj · Vera · Nobody".
- On Bulk V4 (add rows) the list is Ada, Ed, Siraj, Vera.
- Assigning to Ada → 422 "**Ada can't fix rows in Products V4.**"; to Vi → "Vi can't fix rows in Products
  V4."; to Ed → 200.

### H10

- Cells formatted `dd/mm/yyyy hh:mm` → "**Shown to the minute, as most cells show**", with Change.
- After choosing the second, the note read "Shown to the second", with samples `14/06/2024 09:45:07`.
- Stored `09:45:07.25+05:30`. The table shows "14/06/2024 09:45:07".
- Mo (New York) sees "14/06/2024 00:15:07": the order comes from the cell (V8), the time from his zone.

### H11

- "1 row was updated; undo can't restore its old values." (the test checks this; I saw the plural form
  live).
- A blank or whitespace comment → "Write a comment first."; 2,001 characters → "A comment can be at most
  2,000 characters."
- **Not changed:** in development, an unknown import, module or assignee still answers 404 "Row not found"
  with stack frames (dev-only).
- The 28 advisories are unchanged.

## Laundering check

**Every test title that disappeared is a rename.** I compared all `test(...)` titles at 1608773 (218)
and e7bf21f4 (268). The 8 that vanished are each renamed to a scenario name, with the body kept or made
stronger:
- "An .xls file" → "…where .xls is read";
- "F5: a header longer than 100…" → "A column name that is too long";
- "F5: a rename that clashes…" → "Two columns with one name";
- "G1: a mostly-numeric column…" → "Mostly numbers";
- "G6: a column change waiting…" → "Changing the table during an import";
- "G6: formulas with no saved value…" → "Only formulas without values";
- "Q18: undo is refused while other rows link…" → "Other rows link to added rows";
- "[R5] a save made from an old version…" → "Someone else changed the row".

**Changed expectations, each checked against 80c8cec:**

| Test | Old | New | 80c8cec | Verdict |
|---|---|---|---|---|
| `try_it_slice_5` (browser) | button "Import 10 rows" (7 updated + 3 unchanged) | "Import 7 rows" | "Several counts": 2 added, 8 updated, 3 unchanged → "the button reads "Import 10 rows"", so unchanged rows don't count | **required** |
| `fix_a_row` "Someone else changed the row" | "…Your change wasn't saved; here is the row as it is now." | "…Your change wasn't saved." | rows-to-fix:61, "I see "Asha changed this row while you were editing it. Your change wasn't saved." with the row as it is now"; `body().row.cells` is still asserted | **required** |
| `undo_an_import` "Other rows link to added rows" | "1 row in Orders links to these rows. Remove or change those links first." | "3 rows of Orders link to rows this import added." (plus 409 message and status `done`) | spreadsheet-import:528, verbatim; V3 | **required** (and stronger) |
| `review_the_columns` "A column name that is too long" | the name cut at 40 characters with "…" | the whole name | spreadsheet-import:200, "The column name “<name>” is longer than 100 characters." | **required** |
| `review_the_columns` "Two columns with one name" | Code renamed "Supplier name" → "Supplier name (2)" | "Supplier name" renamed "Code" → "Code (2)", plus the note | spreadsheet-import:194–196, verbatim, note included | **required** (same rule, scenario's direction, plus the note) |
| `numbers` "I change the decimal places" | stored/shown only | plus the note "3 decimal places" | stronger | — |
| `interrupted_and_run_again` "Run again" | status Importing | plus "every status seen before Importing is Queued" | V6 Q26 | stronger in intent, but vacuous (H15) |
| `fix_a_row` V10 waits, heartbeat test | 1000 ms, 4 × 3000 ms | 300 ms, 3 × 1500 ms | f85c973: `TABLE_LOCK_TIMEOUT_MS` 1.5 s and `IMPORT_HEARTBEAT_MS` 1 s under the test runner only | not an expectation; the app keeps 5 s (live: undo refused after **5.16 s**) |

**Code wording changes:** the button count (`added + updated`), the whole long name, and the conflict
sentence. Each traces to the same 80c8cec lines. No assertion was weakened to make code pass.

## Spot-checks of newly built spec-sync scenarios (as a user)

| # | Scenario | How | Result |
|---|---|---|---|
| 1 | **Cells in General format** | `v4-general.xlsx` (12.5, 1.23e-16, 7, 3.25, 100, no number format) | Number, "Numbers", samples `12.5 · 1.23E-16 · 7`. The column has no decimal places (settings empty). The table in the browser shows **`1.23E-16`** |
| 2 | **How precisely times are shown** | cells to the minute | "Shown to the minute, as most cells show" with Change |
| 3 | **I show seconds** | choose second, import, open the table | `14/06/2024 09:45:07`, ms stored |
| 4 | **The display column is chosen** | Suppliers V4 (Code key, Name, City) | display column Name. Orders V4's links show "Supplier 1…" |
| 5 | **I choose another display column** | `displayColumn: 3` on Names V4 | table display column City |
| 6 | **A row that starts to fit** | browser, above (H6) | Fits now, Save, stays open until Save |
| 7 | **Editing isn't enough to add** | browser as Vi (view+edit, no add on Bulk V4): Qty "1.5" → 2, Enter | edit kept after a reload (version 3, `updated_by` Vi), "Fits now", **no Save**, Discard offered, row `open`, records unchanged (33,002) |
| 8 | **Two columns with one name** | `v4-names.xlsx`, rename "Supplier name" to Code | "Saved as “Code (2)”: another column is called Code."; columns `Code (2) · Code · City` |
| 9 | **A mapped column is gone** | preview Code+Discount into Products V4 as an update, then remove Discount (as the builder's helper does), then Import | **422 "Discount no longer exists in Products V4; start a new import."**, no import. A fresh review maps Discount to Skip |
| 10 | **Run again after a column is gone** | 50,000-row update into Frozen V4 mapping Since; `kill -9` of both workers at 5,000; Interrupted at +30.9 s; Since removed; Run again | HTTP: **409 "Since no longer exists in Frozen V4; start a new import."**, stays Interrupted, attempt 1. **Browser: the Inertia error overlay with the raw JSON (H13)** |
| 11 | **Someone took the name first** | Vera and Ed start "Race V4" at once | Ed's: Interrupted, "Purchasing already has a table called Race V4." Vera's done. But "Import into Race V4" is not reachable for Ed (H14) |
| 12 | **A restored table's imports** | browser: Remove table Bulk V4 (29,000 waiting rows), check, restore from Trash | Admin Imports lines "into Bulk V4 (table removed)". After restore: "into Bulk V4", the Imports tab lines unmarked, Rows to fix (29,000), all `open` |
| 13 | **Two people edited the rows** / **Three or more** | update imports into Suppliers V4 by Ed, then Mo, then Vi; Vera's undo warning after each | "Ed changed 1 row since." → "**Ed and Mo changed 3 rows since.**" → "**Ed, Mo and 1 other changed 4 rows since.**" (rows whose values didn't change weren't counted, correctly) |
| 14 | **An .xls file, where .xls is read** | xlwt `v4-old.xls` | 200; Code/Name/Rating as Text/Text/Whole number with the right samples |
| 15 | **An .xls file, where .xls isn't read** | `readXls: false` in my clone (restored with git afterwards) | "suppliers.xls is in the old Excel format. Open it in Excel, save it as .xlsx, and upload that."; a .jpg → "Upload an .xlsx or .csv file." With .xls on: "Upload an .xlsx, .xls or .csv file." (V9 revised) |
| 16 | **Waiting for another import** (Queued) | above (H3) | Queued, then the note, then Done |
| 17 | Undoing an import into a table while an import runs | worker SIGSTOPped mid-import into Queue V4; undo of Queue V4's first import | **409 after 5.16 s, "An import into Queue V4 is running; try again in a moment."**, still done. Unfrozen, an undo that starts while an import has under 5 s left waits and then succeeds (seen: 200 at +1.76 s, 2 ms after the import finished), which is the V10 pattern |
| 18 | Several counts (button) | the browser preview | "2 will be updated · 2 unchanged" → "Import 2 rows" |

## Sabotage (worktree of my clone; each restored with git and checked clean)

| # | One-line break | Caught? | By |
|---|---|---|---|
| A (S5) | final Done update without `attempt` | **yes** | "a worker whose import was run again while it was away commits nothing" |
| B (S6) | run-time add/edit check → `if (false)` | **yes** | "rights taken away between Import and the run stop it" |
| C (S3, V7) | the update writes the match column again | **yes** | "Letter case and spaces in a key", "The stored spelling of the key stays" |
| D (H1) | drop `if (plan.refusals.length) throw` | **yes**, 3 | "H1: Import after losing the edit right…", "H1: an add-only person asking to update…", "H1: Import after losing the column right…" |
| E (H9) | assignee list ignores the rows' needs | **yes** | "H9: the assignee list leaves out people who lack a right the rows need" |
| F (H3) | `isQueued` always false | **yes**, 2 | "Waiting for another import", "H8: a run waiting behind a frozen attempt on a new table says so" |
| G (H8) | remove `idle_in_transaction_session_timeout` from the app's connection | **yes** | "H8: the app's connections end a transaction left idle" (it pins the setting, not the behaviour; my SIGSTOP run pins the behaviour) |
| H (V6 Q26) | a not-yet-started import isn't Queued (`!imp.startedAt` → `false`) | **no**, 367/367 (full suite, 188 s) | H15 |
| I (H2) | the import page calls an undone import "Interrupted" | **yes** | browser "undo, restore from the trash, remove, find on the Imports page" (Try it slice 6) |

## New findings

Severity as VERIFY-3:
- **High:** wrong or lost data, or a flow a person cannot complete.
- **Medium:** a binding decision or documented promise not kept, or a page that tells a person something
  untrue or shows internals.
- **Low:** cosmetic, advisory, or a test gap.

### H13 (Medium) A refused Run again or Restore shows Inertia's developer overlay with raw JSON

**Steps:**
1. Interrupt an import, then remove a column it maps (scenario "Run again after a column is gone").
2. On the import page, click Run again.

Restore shows the same:
1. Undo the import that created General V4, then import a new General V4.
2. On Trash, click Restore.

**Expected:** the scenario's sentence, "Since no longer exists in Frozen V4; start a new import.", shown
on the page, and the import still Interrupted. For Restore, "Purchasing already has a table called
General V4. Rename that one first." as a message.

**Actual:** a full-page modal reading "All Inertia requests must receive a valid Inertia response, however a
plain JSON response was received.", with `{"message":"…","code":"E_RUN_AGAIN_REFUSED"}` (or
`E_RESTORE_REFUSED`) printed below it. I took screenshots.
- The server is right: 409 with the right sentence, and nothing changes.
- The same happens for every Run again refusal: a removed table, a lost right, "Only an interrupted
  import can be run again." from a second click.

**Cause:**
- `inertia/pages/imports/show.tsx:148` and `import_lines.tsx:98` post Run again through an Inertia
  `<Form>`; `trash/index.tsx:31` does the same for Restore.
- On success the controllers redirect or flash.
- On refusal the `UserFacingException` answers JSON, which Inertia's client treats as an invalid
  response and shows in its overlay (in production as well).
- Undo and the other actions use `fetch` with their own error text, which is why they read cleanly.

**Tests:** no browser test exercises a refused Run again or Restore. The Run-again test and the
restore test are HTTP-only (`.accept('json')`).

### H14 (Low) "Someone took the name first": only an admin can reach "Import into"

- **Steps:** Vera and Ed (not an admin) each start a new table "Race V4" at once. Ed's loses: Interrupted,
  "Purchasing already has a table called Race V4." This part is right.
- **Expected (80c8cec):** "my import's history line shows "Interrupted" with "Purchasing already has a
  table called Suppliers." and "Import into Suppliers"".
- **Actual:**
  - `importInto` is rendered only on history lines: the table's Imports tab and the admin Imports page.
  - Ed's import never had a table, so it is on no table's tab, and the admin page is 403 for him.
  - His only view of it is `/imports/24`, which offers "Run again" and no "Import into". This holds even
    after I gave Ed view on Race V4.
  - Pressing Run again just fails the same way (attempt 2, same reason).
- **The test is built around this.** The builder's test makes both people admins, with the comment "An
  admin, to see the app's Imports page: the import never had a table."
- **Fix:**
  - render `importInto` on the import page;
  - don't offer Run again when the name is still taken.
- A non-admin can work around it by starting a new import into Race V4 by hand.

### H15 (Low, test gap) Run again's "Queued until its job starts" is unpinned

- **The break:** sabotage H made a not-yet-started import read Importing, not Queued (VERIFY-3's H3 for
  Run again). All 367 tests passed.
- **Why the test misses it:** "Run again" (`interrupted_and_run_again.spec.ts:115–123`) collects the
  statuses seen before Importing and asserts `seen.every(s => s === 'Queued')`. If the first read is
  already Importing, `seen` is empty and the check passes.
- **Impact:** the behaviour is right today (seen live, above), but nothing guards it.
- **Fix:** run the Run-again check with the worker stopped, as "rights taken away…" does, and assert
  Queued.

### H16 (Info, open question) Undoing a new table that another table links to

- **Steps:** Orders V4 has a Link column into Suppliers V4. Undo the import that created Suppliers V4.
- **Actual:**
  - The warning has no link line; the undo succeeds, and Suppliers V4 goes to the trash.
  - Orders V4 still shows "Supplier 1…4", through the trashed table's rows.
  - Nothing is lost, and Restore brings the table back.
- **Spec (80c8cec, Undo an import):** "An undo that would leave other rows linking to rows it removes is
  refused, naming them." Whether sending a table to the trash "removes" its rows isn't stated. The
  scenario covers only rows added to an existing table, and that case is refused correctly (H4).
- **Owner's call:** ratify, file as a defect, or ask. Not a builder decision.

### H17 (Low) A fast-failing test run can leave its database behind

- Sabotage D failed in 632 ms and logged "Could not drop test database fb2_adonis_t_161f1897: permission
  denied to terminate process". The run still exited 1, correctly.
- This is the `WITH (FORCE)` caveat VERIFY-3 noted (Elysia's F30). In this case it happened, and a
  database was left on the server. I dropped it, since it was mine.
- Only seen on a run that failed immediately. Neither green run left anything.

### Also noted, not findings

- **API default mode.** A draft sent without `mode` after Ed lost his edit right ran as the then-default
  Add, "1 added · 3 sent to Rows to fix".
  - The browser always sends the mode the preview showed (`pinnedMapping`), so a person can't hit this.
  - An API caller who omits the mode gets the review's default, which is arguably what they asked for.
- **Undone page wording.** "It had 1 added in “Products V4”." reads oddly ("It had added 1 row…"), and it
  leaves out the 3 sent to Rows to fix.
- **The H8 wait is called another import.** While attempt 2 waits behind its own frozen attempt 1, it
  says "Waiting for another import into Frozen V4 to finish". It's accurate enough, and bounded now.

## Code quality

**`RowsToFix` still grows:** 831 → **871 lines**, 10 → 11 static entry points. The split VERIFY-3
suggested is still open: the write path (`hold`, `retry`, `edit`, `groupFix`) and the views (`list`,
`offers`, `export`). H6 and H9 both landed in the view half (`list`'s filters, `needsOfOpenRows`,
`fixersOf`).

**Is the new rights logic in one place? Partly.**
- **Improved:**
  - who has which right is now decided once, by `tableRights` (`app/access/rights.ts`, 71 lines), through
    the Bouncer policies;
  - `fixersOf` asks `tableRights` instead of re-spelling the rule in SQL (VERIFY-3's leak is gone). It
    does make one `tableRights` call per candidate, which is fine at this size.
- **Still repeated:** the mapping from what an import does to the right it needs is written three times:
  - `modes.ts:41` (offered modes) and `modes.ts:55–60` (the new refusal);
  - `runner.ts:306–315` (run time);
  - `row_to_fix_policy.ts:21` (`action === 'add' ? rights.add : rights.edit`).
- **Also repeated:** "adding a column needs change-columns" is checked in three places:
  - `importer.ts:502`;
  - `column_planner.ts:103`;
  - `runner.ts:314`.
- **Sentences:** the refusal sentences ("You can’t …" at start, "Stopped: you can no longer …" at run time)
  are composed in each place, not in `shared/messages.ts`.
- **Suggested seam:** a single `requiredRights(mode, addsColumns)` beside `tableRights` would remove the
  mode→right duplication.

**H1's seam is now right.** The review still falls back and shows its choice, and `start` refuses
through `plan.refusals`. The two jobs are kept apart.

**The rest of the round is clean:**
- `queued.ts` is one predicate, shared by the history line and the page;
- `waitBriefly` puts the lock wait in one place;
- the idle-transaction timeout is a documented connection option;
- each fix commit names the test it saw red first, and the commit messages match the code.

## Clean-up

- **Processes:** I stopped only my own, by PID:
  - the web server (npm 89201 → `node ace serve` 89273 → server 1970; the parents needed `kill -9` after
    SIGTERM);
  - worker 1 (89274, by the `kill -9` test);
  - worker 2 (94367; frozen and thawed, then `kill -9` in the Run-again test);
  - worker 3 (95590, same test);
  - worker 4 (npm 7705 → 7743).
  - Port 8231 is free.
- **Databases:** I dropped `fb2_adonis_t_v4chk`, and `fb2_adonis_t_161f1897`, which my sabotage D run
  had left (H17). Only `fb2_adonis` remains.
- **Files:** I removed the sabotage worktree, then the scratch folder
  `/private/tmp/claude-501/v4chk-adonis`, by explicit path. It held:
  - the clone and its `.env`;
  - workbooks, scripts and logs;
  - the screenshots (never inside a git worktree);
  - the venv and the generated-passwords file.
- **Untouched:** the builder's checkout and `fb2_adonis`.
- This file is written, not committed.
