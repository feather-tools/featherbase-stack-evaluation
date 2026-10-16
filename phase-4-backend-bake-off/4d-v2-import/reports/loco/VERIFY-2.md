# Verification 2: v2-loco, checkpoint 2 (slices 2–4 and the K1–K11 fixes)

Checked: `featherbase-stack-implementations/v2-loco`, commit **c831680**, cloned
fresh into a scratch folder. I never wrote to the builder's checkout and never
connected to `fb2_loco`. My database was `fb2_loco_t_v2chk`, made with the
fb2_loco login. The env file's database name was changed and checked by grep
(user name untouched), and every command ran through a wrapper that masks URLs
and the password.
Spec: the clone's `openspec/` (tasks.md sections 2–4). Context: VERIFY-1
(K1–K11), the Loco design review (items 5, 6, 13, 15, 17, 19, 20), decisions
V1–V13, design.md, FRAMEWORK-USAGE.md, README, docs/progress.md,
docs/spec-questions.md (L7–L13), and the Elysia and Adonis checkpoint-2
reports. Stack: Loco 1.2.0, rustc 1.99.0, Postgres 17.9, Node 24.12 /
pnpm. Date: 2026-10-03, 11:30–13:10 IST.

Method:
- **Setup.** I followed the README from scratch, then created three users of
  my own with a generated password: Vera (admin), Asha V (can create tables in
  Purchasing) and Sam V (no rights). Rights were granted per table as each
  check needed.
- **Server.** I ran the server from a copy of the built binary
  (`start --all`, port 5297), so sabotage rebuilds couldn't change it.
- **Browser.** I drove a headless Chromium with my own Playwright script:
  real `click()`, `fill()`, `press()`, a `filechooser` upload, two browser
  contexts for two people, and a captured download. Screenshots stayed in
  the scratch folder.
- **Files.** Every workbook came from openpyxl, not the builder's
  rust_xlsxwriter. Formula cells with saved values were patched into the
  sheet XML; a real BIFF `.xls` came from xlwt, and a genuinely encrypted
  `.xlsx` from msoffcrypto-tool, all in a scratch venv. CSVs were written by
  hand in several encodings and delimiters.
- **Stored values.** I read them with psql against my own database.
- **Sabotage and stress.** 21 one-at-a-time sabotages through
  `scripts/test.sh`. Hard parts: a `kill -9` partway through a 50,000-row
  import with misfit rows, a same-name race, request latency during an
  import, V10 with a held table lock, V11 with two parallel fixes, and
  memory on 500,000 styled empty rows.

## Verdict: NOT YET

Most of slices 2–4 works, and works exactly:
- **Every value type.** Each is stored with the held value from my own
  openpyxl workbook: 12.5 for a 0.125 percent cell, 1250 with "Read as
  fractions", 1234.5 in ₹ with the one $ cell refused, and `2021-02-11` by
  the day/month majority with "12/25/2020" refused. Also `chennai` merged,
  or kept apart and stored as `chennai`; `https://` added; `+91 44 2345
  6789`, or `+94 …` after changing the country; 2,469 from a formula with a
  saved value; `09:45:07.25+05:30`; `{Red,Blue}`; `00043`. Date order on
  display follows the cell's format (V8).
- **Messy files.** Hidden sheets, the notes sheet, title rows, blank and
  repeated headers, renaming, the key's "1 repeated key", the module
  tie-break, search, the V13 offer, .xls, password, 60 MB and 50,001 rows
  all behave as specified.
- **Rows to fix by hand and in groups.** In the browser, with real clicks:
  the hand fix, Round all, Fill selected and Fill all, Make Long text,
  discard, the filters and export. Rights per person hold. V10, V11 and
  item 20 behave as decided.
- **Hard parts.** `kill -9` and the name race leave nothing half-done. No
  request waited on a running import.
- **Fixes.** K1, K2, K4–K8, K10 and K11 are fixed.

Two High findings keep it from ACCEPT. Both sit in the paths the brief cares
most about:

- **K12 (High): Rows to fix silently changes values.** A waiting row keeps
  each cell's *displayed* text, and every re-check re-reads misfit cells from
  that text. Some examples:
  - 3.5 formatted `0` is shown as "4", so it fits;
  - ₹12.345 shown as "₹12.35" fits;
  - a `#N/A` error cell becomes the text "#N/A";
  - a formula with no saved value becomes blank.

  Straight after the import (the post-commit re-check), those problems vanish
  and the rows show "Fits now". One Save, or a Fill all on another column,
  stores 4, 12.35, "#N/A" and NULL.
- **K15 (High): "Link to…" doesn't survive the import.** The stored import
  choices drop the link target. The new table's Link column has no target and
  no foreign key (so no ON DELETE RESTRICT). Every row goes to Rows to fix,
  including the 5 of 8 the preview matched. Each then claims "Fits now", and
  Save answers 500.

Three Medium findings, then test gaps:
- **K13:** Cancel on the discard prompt still discards.
- **K14:** waiting rows aren't re-checked after a fix saves a key.
- **K16:** a Windows-1252 CSV is refused as "not a spreadsheet", and
  semicolon or tab CSVs are split wrongly.
- **K17 (test gaps):** three sabotages survived, and item 20's required
  browser test doesn't exist.

Fix K12 and K15 first, each with a test through import → Rows to fix
(K12) and import → stored link (K15). Then fix K13, K14 and K16.

## Status of K1–K11

| # | Checkpoint 1 | Now | Evidence |
|---|---|---|---|
| K1 | preview offered an import the run refused | **fixed** (interim block, then replaced by Rows to fix in 4.1) | misfit rows now wait: "29 added · 11 sent to Rows to fix" |
| K2 | review named and offered a table the person can't see | **fixed** (V13) | Asha V naming "Suppliers" (no right): the sentence, `existing_offer: null`; naming "Suppliers B" (rights): offer given; Sam V (view only on B): offer given, as V13 allows |
| K3 | CSV promised, not read | **fixed for UTF-8**, see K16 | UTF-8 and UTF-8-BOM CSVs read, every value text, `00041` kept, quoted commas, quotes and line breaks right; Windows-1252 and other delimiters fail (K16) |
| K4 | tests needed `frontend/dist` | **fixed** | `config/test.yaml` has `static.enable: false` |
| K5 | two vacuous tests | **fixed** | X20 (NBSP removed) now fails `every_key_space_is_removed…` and `the_unique_index_agrees…`; X21 (sidecar fallback off) fails `disagreeing_positions_fall_back_to_general` |
| K6 | two clicks after a rename; wrong module from a locked one | **fixed** | one click on Next after typing a name reached Columns; Asha V opening `/import?module=2` (Sales) gets Purchasing selected and "in Purchasing" |
| K7 | 404 showed Loading… for 7 s | **fixed** | Sam V on `/tables/10`: "Resource was not found" after 49 ms |
| K8 | "Queued" while parsing | **fixed** | the 50,000-row line went Queued → "Reading the file…" → "0 of 50,000 imported" |
| K9 | sidecar mapped every styled empty cell | **still open (Low)** | the sidecar now drops empty cells, but `read_part` still reads the whole 54 MB sheet XML into a `String` and scans it to the end (styled empty rows never reach the row cap). 500,000 styled empty rows: upload 9.46 s, review 9.52 s, peak RSS +122 MB on a fresh process (VERIFY-1: 9.1 s, +132 MB) |
| K10 | percent shown to 1 decimal | **fixed** | `0.0%` cells → Percent, "1 decimal place, as most cells show", shown 12.5% · 8.0% · 10.0%, stored 12.5 / 8 / 10 |
| K11 | code-read items | **fixed** | `SessionLock` drop guard; `Stop` from `DbErr` gives `STOPPED_BY_DATABASE` with the detail logged; table DDL retried once inside a savepoint on lock timeout; tasks.md ticked |

## Findings

Severity: High = wrong or lost data, or a flow a person cannot complete.
Medium = a documented promise not kept, a rights leak, or a flow that leads to
a failure. Low = cosmetic, advisory or test-quality.

### K12 (High): Rows to fix re-reads misfit cells from their displayed text and stores changed values

- **Steps:** `shown.xlsx` (openpyxl) has 12 rows, with Name made Required.
  Rows 2–5 have a blank Name, and on the same rows:
  - Qty: a number cell 3.5 formatted `0` (Excel shows 4), set to Whole
    number;
  - Amount: ₹12.345 formatted `[$₹-4009]#,##0.00`;
  - Note: a `#N/A` error cell in a Text column;
  - Total: a formula with no saved value, set to Whole number.

  Import it into a new table, then "Fill all with…" "Filled" on Name.
  Variant: the same file with Name not required.
- **Expected:**
  - The rows go to Rows to fix holding these values with their reasons: "has
    decimals", "has more decimals than ₹ allows", "is an Excel error", "has no
    saved value" (the preview shows them).
  - Filling Name leaves them open with those reasons.
  - The spec says "A value from the file MUST reach the table with the meaning
    it has in the file, or its row goes to Rows to fix holding that value and
    the reason."
- **Actual:**
  - The preview is right: "8 will be added · 4 will go to Rows to fix",
    "Qty: has decimals (1)", "Amount: has more decimals than ₹ allows (1)",
    "Note: is an Excel error (1)", "Total: has no saved value (1)",
    "Name: is blank (4)".
  - **Right after the import** the four rows show only "Name: is blank".
    `rows_to_fix.problems` holds only the Blank problem. "Round all" isn't
    offered.
  - Fill all saved all four (`{"saved": 4}`), stored as `4 | 12.35 | #N/A |
    NULL`.
  - In the variant, all four rows show **"Fits now"** with an empty reason and
    Save.
  - Four real clicks on Save in the browser stored the same values: 4 (file:
    3.5), 12.35 (₹12.345), "#N/A" as text (an error cell), and NULL (a formula
    with no saved value).
  - Neither change writes a "rounded" history note.
- **Why:**
  - `plan.rs` stores `original: cell.shown()` (the formatted text) and no
    value for a misfit cell.
  - `rows_to_fix::evaluate` re-reads every cell whose `value` is `None` as
    `Cell::text(current.text)`. The first time is `recheck_import`, straight
    after the import commits.
  - The held number, the error kind and "formula without value" are lost, so
    the text "4" fits a Whole number, "₹12.35" fits ₹ with 2 places, "#N/A"
    fits Text, and "" is blank.
- **Not caught by tests:**
  - `round_all` uses General-format numbers, whose displayed text is the held
    value.
  - `a_value_is_never_blanked` uses the text "twelve".
- **Fix:** keep the held cell for misfits (number, error, no-value). Re-read a
  cell from text only when someone has typed into it. Test it with a
  formatted 3.5 and the other three cases through import → recheck → Fill all.
  This is the same class as Elysia F16 and the brief's "never silently change
  a value".

### K15 (High): "Link to…" on a new table loses its target at import

- **Steps:**
  1. Import `products.xlsx` (Code as key; Name becomes the display column) as
     "Products" in Sales.
  2. Import `orders.xlsx` (Order, Product, Qty) as a new table "Orders",
     with Product set to Link → Products.
  3. Press Save on a waiting row.
- **Expected:**
  - As the review showed: "Link · 3 of 8 don't fit", samples "Gear · Gear ·
    Widget", the preview "5 will be added · 3 will go to Rows to fix", "Product:
    matches more than one row in Products (1)" and "Product: matches no row in
    Products (2)".
  - The table's Product column is `bigint REFERENCES t_8(id) ON DELETE
    RESTRICT` (design §8, V2/V4).
- **Actual:**
  - The summary says **"8 sent to Rows to fix"**, with 0 added.
  - `columns.link_to_table_id` for Product is NULL, `c_80` is a plain
    `bigint`, and `t_9` has only its primary key, so there is no foreign key.
  - After the re-check, all 8 waiting rows have `problems: []` and **"Fits
    now"**, including "Acme" (two matches), "12" and "nothing".
  - Save gives **500 Internal Server Error**. The log reads `column "c_80" is
    of type bigint but expression is of type text`.
- **Why:**
  - `import_columns::Model::store` doesn't write `link_to_table_id`. `plans()`
    reads it back as `None`, so the job builds the Link column with no target.
  - The planner then reads every Link value against an empty `LinkIndex` (all
    misfit).
  - `rows_to_fix::evaluate` reads the same cells with `cell_values::read`
    (no index), finds they "fit" as text, and `records::save` sends text into
    the `bigint`.
  - The same omission also turns off the run's link-target locks (design 6.1),
    because `c.spec.link_to` is `None`.
- **Not caught by tests:**
  - `i_make_a_column_a_link` stops at the review.
  - `each_link_case` tests `LinkIndex` directly.
  - No test imports through a link, and none checks the foreign key.
  - Because of this, ON DELETE RESTRICT can't be reached through the product
    at all in this build.

### K13 (Medium): Discard ignores Cancel, accepts an added row, and accepts no reason

- **Steps:**
  - In the browser, press Discard on row 31 and press **Cancel** in "Why
    discard this row?".
  - Over the API, `POST /api/rows-to-fix/29/discard {"reason": ""}` for a row
    whose status is `added` (record 9).
- **Expected:**
  - Cancel discards nothing.
  - Discard needs a reason ("discard a waiting row with a reason") and applies
    only to a waiting row.
- **Actual:**
  - Row 31 was discarded with no reason; it is listed under Discarded as
    "discarded". The UI sends `window.prompt(...) ?? ""`.
  - The added row became `discarded`, with `record_id` 9 still in the table
    and an empty reason. `discard()` checks neither `status = 'open'`, nor
    the version, nor that the reason is filled.
  - By contrast, `edit` refuses a non-open row with 409 "This row is no
    longer waiting."

### K14 (Medium): Waiting rows aren't re-checked after a fix saves the same key

- **Steps:**
  1. Import `parts.xlsx` with Code as the key. Row 3 (P-101) has a blank
     required Name, and row 9 repeats P-101.
  2. Row 9 shows "Fits now" after the import, which is right, because P-101
     isn't in the table yet.
  3. Fix row 3's Name; row 3 is added with P-101.
- **Expected:** the spec says "Waiting rows are also checked again after any
  save into the table that involves the same key, unique or linked value", so
  row 9 shows "Code: “P-101” already exists".
- **Actual:**
  - Row 9 still shows "Fits now", with an empty reason and Save
    (`can_save: true`).
  - Only pressing Save reveals "Code: “P-101” already exists".
  - No data is wrong, because the save re-checks, but the list misleads.
- **Why:** design §2.4/§2.6 describe `recheck(db, table, touched values)`
  after every save. Only `recheck_import` exists, and it runs only after an
  import commits. Group fixes don't re-check the rows they don't touch either.

### K16 (Medium): A CSV from Excel on Windows, or with ; or tab, can't be imported

- **Steps:** upload the same 7-row supplier list as
  - `cp1252.csv` (Excel's "CSV (Comma delimited)" on Windows saves Windows-1252;
    "Café");
  - `semicolon.csv` (Excel's CSV in comma-decimal locales);
  - `tab.csv`;
  - `utf16.csv` (Excel's "Unicode Text").
- **Expected:** "The app MUST accept an .xlsx or .csv file": the same columns
  as the UTF-8 file, or at least a message that says what's wrong.
- **Actual:**
  - cp1252 and UTF-16 get **"This file isn't a spreadsheet. Upload an .xlsx or
    .csv file."**, which is K3's contradiction again for a real CSV. The
    browser shows the same message under the file box.
  - Semicolon and tab files are read as comma-separated. The amount
    "1,231.50" splits the data rows into two cells, so the header lands on
    row 2 ("Café 1;00041;Chennai;1", "231.50"), and every value is cut at
    its comma.
  - Nothing is silent, since the header step shows it, but these files can't
    be imported, and there's no delimiter choice.
- The spec doesn't name encodings or delimiters. Excel's default Windows CSV
  is the most common CSV a person will have, so the Text-encoding fallback
  (cp1252 when the bytes aren't UTF-8) and delimiter sniffing are worth
  having. If the owner disagrees, it should at least be a spec question.

### K17 (Medium, tests): What the suite doesn't pin

- **Three sabotages left all 178 tests green.**
  - X8: 255 characters no longer fits Text.
  - X13: the row-version check removed, so a stale edit overwrites someone
    else's.
  - X14: the Edit right enough to save a row that is to be added (item 19).
  - The scenarios for X13 and X14 belong to 7.1, but the code exists now.
- **Item 20 asked for a browser test** ("editor open, another session saves,
  refetch, then Enter"). The repo has no browser tests at all. My run of
  exactly that sequence behaved (below), but nothing guards it.
- **No test goes through import → Rows to fix with formatted numbers, error
  cells or no-value formulas** (K12), and none goes through import with a link
  (K15). Both High findings live in those gaps.
- **Reading the tests.** The builder's own sabotages (8 + 8 + 6) aren't
  named in the commits, so I can't say which overlap mine. All 18 of my
  others were caught.

### K18 (Low): Rough edges

- **Stale save.** After the 409 the editor keeps the typed "4" and shows
  "Asha V changed this row while you were editing it. Your change wasn't
  saved." The server returns the current row in `errors`, but the UI doesn't
  show it; "three" appears only after Cancel. The spec says "with the row as
  it is now".
- **After a fix times out on a running import (V10)**, the row shows the
  typed "2" with the old reason "Rating: “n/a” isn't a whole number" until it
  is fixed again.
- **"Keep them" (spaces), "Keep as written" (links, phones) and "Keep them
  apart" (choices) make their note disappear**, so there is no way back
  short of restarting the wizard. Percent's "Read as fractions" does offer
  "Read as percentages". Policy P says every choice is shown and can be
  overridden.
- **Renaming a column "code" beside "Code"** says "Saved as “code (2)”:
  another column is called code." It should name the other column as it is:
  "Code".
- **The export writes every value as a text cell** (Rating "3", Quantity
  "2"), so Excel flags numbers stored as text. An export with no matching
  rows has only "Row, Reason" and none of the file's columns.
- **Preview groups say "Code: is also in an earlier row (1)".** Per row it is
  "is also in row <n>". L11 decided this for the filter; the preview groups
  follow it. This is consistent but differs from the other builds ("is also
  in row 6 (1)").
- **A malformed choice** (`header: "NoHeader"`) gets a bare 422
  `{"error":"Bad Request"}` with no sentence (API only).
- **The Rows to fix list isn't paginated.** 2,000 rows list in 0.2 s and
  Fill all takes 2.0 s, so this is fine today, but every list call also loads
  every open row a second time for the filters and offers.

## Sabotage (one at a time, full `scripts/test.sh`, restored with `git checkout`, tree clean after)

| # | Change | Caught by |
|---|---|---|
| X1 | Percent: an Excel percent cell not ×100 | `percent::each_percent_case` |
| X2 | Text dates: the minority order wins | `each_text_date_case`, `i_see_the_order` |
| X3 | Choices: merged as the least common spelling | `im_told_about_merged_spellings` |
| X4 | URL: `http://` added instead of `https://` | `each_email_url_and_phone_case` |
| X5 | Phone: the chosen country ignored (always India) | `i_change_the_country` |
| X6 | Formula without saved value read as blank | `each_formula_case`, `each_reason` |
| X7 | Excel error cell read as blank | `each_formula_case`, `each_reason` |
| X8 | Text limit off by one (255 characters doesn't fit) | **not caught** (K17) |
| X9 | S12 rerun: sheet choice considers hidden sheets | `several_sheets` (was uncaught at checkpoint 1) |
| X10 | S11 rerun: no history entry written | `round_all` (was uncaught at checkpoint 1) |
| X11 | Destination: same-module tie-break removed | `the_same_module_ranks_first` |
| X12 | Links: display column matched before the key | `each_link_case` |
| X13 | Rows to fix: version check removed | **not caught** (K17) |
| X14 | Rows to fix: Edit right enough to add (item 19) | **not caught** (K17) |
| X15 | Column-changing offers shown without the right | `a_fixer_who_cant_change_the_table` |
| X16 | Export: skipped columns left empty | `skipped_columns_in_the_export` |
| X17 | L13: NUL not escaped in stored cells | `a_nul_waits_in_rows_to_fix` |
| X18 | V10: the fix waits 30 s, not 3 s | `fixing_while_an_import_runs` |
| X19 | Rows to fix: rule problems before value problems | `export_rows_from_one_import` only (`a_row_with_two_bad_cells` tests the planner's order, not the Rows-to-fix one) |
| X20 | K5 recheck: NBSP removed from the key spaces | `every_key_space_is_removed…`, `the_unique_index_agrees_with_normalise_key` |
| X21 | K5 recheck: sidecar fallback switched off | `disagreeing_positions_fall_back_to_general` |

18 of 21 were caught, each by the test named for the rule I broke, and both
of VERIFY-1's uncaught S11 and S12 are now caught. Each run took 52–80 s.
Every throwaway database was dropped by its run. The builder admits slices 2
and 4 weren't run red first. Even so, the value tests are table-driven over
generated workbooks and specific enough to catch one-character changes. The
three holes are rights and concurrency (X13, X14) and one boundary (X8).

## Scenario coverage (slices 2–4)

Every scenario of tasks 2.1–4.6 has a test function named after it
(`/// Scenario: …`). I read the bodies of `tests/rows_to_fix/*`,
`never_lose_or_silently_change_a_value.rs`, the link tests and spot-checked
the value-table files: each asserts its THEN with exact wording.

| Task | Scenarios | Test asserts | Gap |
|---|---|---|---|
| 2.1 Percent | Each case; I see how plain numbers were read; I read them as fractions | stored/shown per row, "Plain numbers read as percentages (12.5 = 12.5%)" + "Read as fractions" | — |
| 2.1 Text dates | Each case; I see the order; I change the order | the four-row table incl. the majority row, "day/month", 2 November / "doesn't fit" | — |
| 2.1 Choices | Each case; merged; kept apart | stored spelling, "chennai and Chennai merged as Chennai" + "Keep them apart", stored "chennai" (e219f55) | — |
| 2.1 Email/URL/Phone | 6 scenarios | each table row; "https:// added to 14 links", "6 phone numbers tidied", "Phones without a code read as India (+91)", +94 | — |
| 2.1 Formulas | Each formula case | 240 / "has no saved value" / "is an Excel error" at the reader | the import → Rows to fix path re-reads them wrongly (K12) |
| 2.2 | Each reason (value types) | every value-type reason in format | — |
| 2.3 | Each suggested type (all 13) + 8 more | type and exact reason; "2 of 40 don't fit"; "Mostly whole numbers"; "No saved values"; "6 different values"; "Chosen by you" | no 255/256 boundary test (X8) |
| 3.1 | 10 scenarios | V9 sentence; CSV text and `00042`; "Archive" hidden (hidden-first fixture); the limit sentences; 60 MB | CSV only UTF-8 (K16); the password fixture is the builder's; a real encrypted file works too |
| 3.2 | 4 more | row 3; row 4 with rows 1–3 left out; "Column 1"…; "Name", "Column 2", "Name (2)" | — |
| 3.3 | 7 more | rename, module, existing chosen, new instead, module tie-break, search, "Purchasing already has a table called Suppliers." + offer | — |
| 3.4 | 12 more | each THEN incl. "Saved as “Code (2)”…", the 100-character sentence, "2 blank in a required column", "1 repeated key", display column | "I make a column a link" stops at the review (K15) |
| 3.5 | Each link case | `LinkIndex` cases incl. "the key wins" and never the id | not through import (K15) |
| 4.1 | 5 | "37 will be added · 3 will go to Rows to fix", groups, left-out wording, "No rows would be added; all 40…" + its button, next id after cancel | — |
| 4.2 | Rows that don't fit wait | "38 added · 2 sent to Rows to fix" | — |
| 4.3 | Rows wait (5); Fix a group (6); Discard; Export (3) | open/add/"Rating: “n/a” isn't a whole number", tab count, original on hover, both filters, "Round all 3" + 4/3/4 + "rounded", Add Pune (API), Fill all/selected, Long text, 403 and no offers for Asha, discard reason, export columns | Round all only on General-format numbers (K12) |
| 4.4 | 5 | added; "already exists" after the import; "three" stays; 409 sentence + edit kept; "11/02/2021" day/month | "Fixing while an import runs" holds the lock by hand; the "saved as soon as the import lets it" half is untested |
| 4.5 | A row with two bad cells | the planner's "Rating: “n/a” isn't a whole number; Supplier name: is blank" | Rows to fix's own order only via export (X19) |
| 4.6 | A value is never blanked | row 17 holds "twelve" | formatted numbers, errors and no-value formulas aren't covered (K12) |

Not built, and correctly so: assign and comment (slice 7, no routes), "Someone
else changed the row" and "Editing isn't enough to add" as scenarios (7.1;
code exists, see K17), and every update-mode scenario (slice 5; choosing an
existing table gives L8's interim sentence).

## Real use (browser, real clicks, my own files)

- **Slice 2: every value type** (`every-type.xlsx`, 24 rows, 21 columns).
  - **Columns step:**
    - Discount: Percent "Percent cells", 12.5% · 8.0% · 10.0%, "1 decimal
      place, as most cells show".
    - Plain pct, retyped to Percent: "Plain numbers read as percentages (12.5
      = 12.5%)". "Read as fractions" showed 1,250% and "Read as percentages"
      brought it back.
    - Amount: "₹, as most cells show", "1 of 24 don't fit".
    - Since: "Dates written as text read as day/month", "12/25/2020" refused.
    - City: "chennai and Chennai merged as Chennai", then "Keep them apart"
      gave four options.
    - Web: "https:// added to 16 links".
    - Phone, retyped: "13 phone numbers tidied", "Phones without a code read
      as India (+91)". Changing the country to LK gave "+94 44 2345 6789".
    - Total (formulas with saved values): Whole number, 2,469.
    - NoVal (no saved values): Text "No saved values", "24 of 24 don't fit".
    - Err: "2 of 24 don't fit", the `#N/A` sample shown as written.
    - Notes: Long text. A 255-character value is Text; 256 is Long text;
      forced to Text it gives "is longer than 255 characters".
    - When: "Shown to the minute…", "Times read as India Standard Time".
    - MonthFirst (`mm/dd/yyyy`) shown 06/14/2024 and DayFirst 14/06/2024
      (V8).
  - **Preview:** "16 will be added · 8 will go to Rows to fix" with six
    groups. The table showed 12.5%, ₹1,234.50, chennai kept, +94…, 2,469 and
    `00043`.
  - **Stored values,** read back with psql: see the verdict. Ambiguous text
    dates use my order; a month/day majority reads month/day.
- **Slice 3: messy file** (`messy-vendors.xlsx`: hidden "Archive" first, a
  two-line "Read me", "Vendors 2026" with a title, an empty row, header `Name,
  (blank), Name, Code, City`, two empty rows among the data, V-003 twice).
  - "Vendors 2026, chosen for you", "Archive hidden".
  - "Row 3 is the first row with at least two filled cells" and "Rows 1–2
    above the header and 2 empty rows are not imported". Clicking row 4 gave
    "Rows 1–3…"; clicking row 3 went back.
  - Name, Column 2, Name (2), Code, City.
  - Key on Code gave "1 repeated key".
  - The preview read "7 will be added · 1 will go to Rows to fix".
  - The destination ranked my earlier tables (3 of 5 columns match, which is
    at least half) and showed L8's interim sentence. "A new table" plus a
    rename worked with one click.
- **Slice 3 refusals in the browser:** `.xls` (xlwt) gave V9's sentence; an
  msoffcrypto-encrypted file gave the password sentence; a 60 MB CSV gave
  "This file is larger than 50 MB."; cp1252 hit K16.
- **Slice 4** (`suppliers-to-fix.xlsx`: "n/a" ×2 and "twelve" ratings, three
  blank required names, 3.5/2.5/4.25, a 300-character note, a key repeated
  in the file):
  - **Preview:** "29 will be added · 11 will go to Rows to fix", value groups
    before rule groups (V5).
  - **Done:** "29 added · 11 sent to Rows to fix". The link opened `?tab=fix`
    with "Rows to fix (11)", the row with the repeated key already "Code:
    “SUP-010” already exists", and the offers "Round all 3", "Fill all
    with…", "Make Notes Long text".
  - **Fixes, in order:**
    1. Hand fix "three" stays open with the reason; hover shows "In the
       file: n/a".
    2. Typing 3 then Enter gave (10).
    3. Round all gave (7): 4/3/4, history "rounded from 3.5 / 2.5 / 4.25".
    4. Fill for the two selected rows gave (5); row 12 stayed open.
    5. Fill all gave (4).
    6. Make Long text gave (3); the column is Long text with 300 characters
       stored.
    7. Discard with a reason gave (2); Discard with Cancel gave (1) (K13).
  - **Filters and export:** the problem filter gave [17] and [5, 9, 12]. The
    Export button downloaded the list as filtered (Row, Reason, the file's
    columns). A skipped Notes column was exported with the file's values.
  - **Records:** 37 `added_records`.
- **Rights:** Asha V (add and edit, no column changes) sees Round all and
  Fill, no Long text; `long_text` gives 403. Sam V (view only) sees the list
  with `can_fix: false`; edit, discard and fixes give 403; export gives 200.
- **Item 20 (two browser contexts):**
  1. Vera opened the editor on row 17 and typed 4.
  2. Asha V saved "three" through her editor.
  3. Vera's list re-fetched under the open editor (she discarded another
     row).
  4. On Enter: "Asha V changed this row while you were editing it. Your
     change wasn't saved.", with "4" still in the editor (K18 for the
     row-as-now).
- **V10:** I held `pg_advisory_lock(2, <table>)` from psql, as a running
  import would. A fix through the browser answered after **3.35 s** with "An
  import into Suppliers B is running; try again in a moment.", and the typed
  "2" was kept, in the editor and in `current_cells`. In this slice no import
  can run into a table that already has waiting rows (that needs slice 5), so
  only the simulation is possible, as in the builder's test.
- **V11:** two parallel PATCHes on rows 5 and 6 with "Z-1" and "z-1 ".
  - One was added, stored trimmed as "z-1".
  - The other answered 200, open, "Code: “Z-1” already exists", typed text
    kept. No 409 and no 500.
  - A stale-version PATCH gave 409 with the sentence and the current row.

## Hard parts

- **`kill -9` partway through a 50,000-row import with 500 misfit rows**
  (key on Code):
  - Progress read Queued → "Reading the file…" → "3,000 → 9,000 → 15,000 →
    22,000 of 50,000 imported", and I killed it at 22,000.
  - Afterwards the counts of `tables`, `rows_to_fix`, `added_records` and
    `data.*` tables were unchanged (11 / 79 / 157 / 11). The line was
    `importing` with `claimed_at` set.
  - The server restarted in about 1 s. The first `GET /api/imports/12` gave
    `interrupted`, "The server stopped during the import. Nothing was saved.",
    `can_run_again: true`.
- **Two imports into one new name at once** (Vera and Asha V, both "Race",
  each with 10 misfit rows): one is `done` with 30 added and 10 to fix; the
  other is `interrupted` with "Purchasing already has a table called Race.".
  There is one `tables` row, its 10 waiting rows all from the winner, and no
  stray `data.t_*`.
- **The re-check after commit, and no request waiting.**
  - `recheck_import` runs after `txn.commit()`, in its own transaction, with
    `FOR UPDATE SKIP LOCKED` (code read; it can't be timed from outside).
  - During a full 50,000-row import (8.3 s, debug), requests on another
    table answered within 29 ms: 24 list calls (≤ 28 ms), 24 table views
    (≤ 29 ms), 24 exports (≤ 26 ms) and 10 fixes (≤ 16 ms).
  - Fix transactions set `lock_timeout = '3s'` and
    `idle_in_transaction_session_timeout = '30s'`.
- **Deadlock between a fix and an import into linked tables:** none is
  possible in slice 4, by code read.
  - An import takes its link targets shared and a new-name lock. A fix or a
    group fix takes its own table's lock shared.
  - Shared locks don't conflict. A fix only inserts records, so it never
    contends with the import's `FOR KEY SHARE` on the target rows.
  - I couldn't test it empirically, because K15 removes both the foreign key
    and the target locks. Re-test once K15 is fixed and slice 5 adds updates.
- **Memory on 500,000 styled empty rows:** K9 is still open (status table).

## Code quality (codebase-design vocabulary)

- **`rows_to_fix` is deep but carries two jobs.**
  - Its interface is small: `insert`, `list`, `open_count`, `edit`, `save`,
    `discard`, `group_fix`, `export`, `recheck_import`.
  - Behind it sit storage escaping (L13), the cell-reading choices per
    column, rights per row (`can_save` / `can_fix`, the same functions the
    handlers enforce, per item 19), the bounded lock wait, the offers and the
    export.
  - At 1,333 lines it is now the largest file. Its weak seam is the cell
    model. `Current { text, value, original }` keeps the displayed text,
    not the cell, so the module must re-parse text it didn't type. That is
    K12. A `Current` that holds the `Cell`, or a `Held` value, until someone
    types would fix the behaviour and the depth together.
  - `group_fix` also edits `columns` metadata inline (options, type), where
    design §2.5 says `table_design::add_option` / `make_long_text` is "the
    only module" for column changes. Neither function exists yet.
- **One row-save path: yes.** `records::save` is called only from `run.rs`
  (import batches) and `rows_to_fix::save_if_fits`, which serves hand edits,
  Save, Round all, Fill and the column-changing fixes. History, `version`,
  normalised keys and the unique-violation fallback live there once. Two
  things are duplicated around it:
  - the `added_records` insert (in `run.rs` and in `save_if_fits`);
  - **the table rules.** `plan::analyse` checks required, unique and "is
    also in row" in memory against `existing`, while `records::check_new_rows`
    re-implements required, unique and "already exists" for saves and for
    Rows to fix. There are also two cell-reading paths, the planner's (from
    `Cell`) and `rows_to_fix::evaluate`'s (from text). They disagree in K12,
    and with links in K15: the planner uses an empty `LinkIndex`, while
    `evaluate` uses plain `read`.
- **Duplicated rules:** apart from the above, none found. Reasons and group
  texts come from `reasons.rs`, and normalisation from `keys.rs`. Design
  §6.2's "group fixes … skip rows changed since they were listed" isn't
  built (group fixes lock every open row and ignore versions), and §2.6's
  `recheck(touched values)` isn't built (K14).
- **The format reader's growth.** `xlsx_formats.rs` went from 242 to 307
  lines and `formats.rs` stays at 355. The new part is the "keep only valued
  cells, stop at the row cap" pass, with a test. It is still defensive (no
  `r`, missing `s`, positions checked, General fallback, now tested for real
  by X21). The remaining cost is K9: `read_part` loads the sheet XML into one
  `String` instead of streaming from the zip entry.
- **SQL only from ids: yes.**
  - Runtime identifiers are `t_<id>`, `c_<id>` and `k_<id>`, through
    sea-query `Alias` or `format!("c_{id}::text")` in `links.rs`.
  - `set_status`'s `IN (…)` comes from constants, and every value is bound.
  - People's text (table names, values, the problem filter) is data only. The
    filter compares in memory, and `search=%` returns `[]`.
- **Framework use** is unchanged from checkpoint 1 and matches FRAMEWORK-USAGE.
  It adds `csv` and `validator` and declares no new hand-rolled parts. One
  design claim is wrong: design.md §2.5a says each `LinkIndex` is loaded
  "from that column's own target", but the import never stores that target
  (K15).

## Commands and timings (fresh clone, debug profile)

| Step | Command | Result | Time |
|---|---|---|---|
| clone | `git clone … && git checkout c831680` | clean | 0.1 s |
| build | `cargo build` | exit 0 | 74.5 s (cold) |
| local config | `./scripts/write-local-config.sh` | wrote `config/development.local.yaml` (gitignored) | <1 s |
| frontend | `pnpm install --frozen-lockfile && pnpm build` (`tsc -b && vite build`) | ok, 495 kB JS | 6.1 s |
| migrate | `cargo loco db migrate` | 15 migrations | 3.1 s |
| seed | `cargo loco db seed` | 4 users, 2 modules | 2.5 s |
| tests | `./scripts/test.sh` | **41 unit + 137 integration passed**, database dropped (the builder's numbers confirmed) | 88.6 s (45 s running) |
| lint | `cargo clippy --all-targets -- -D warnings` | exit 0 | 32.7 s |
| git | `git status --porcelain` | clean | — |
| run | `PORT=5297 featherbase-cli start --all` (copied binary) | UI 200, `/api/me` 401 within 3 s; restart after `kill -9` in ~1 s | — |
| upload / review, 50,000 rows | API | 0.1 s / 4.5 s | — |
| import, 50,000 rows with 500 misfits | API, until done | "49,500 added · 500 sent to Rows to fix" | 8.3 s |
| Rows to fix, 2,000 rows | list / Fill all | 0.2 s / 1.99 s | — |
| sabotage | 21 × `scripts/test.sh` | see above | 52–80 s each |

`target/` reached 7.2 GB, and free disk went from 36 GB to 30 GB during the
run.

## The verifier's own notes

- **Tooling installed in the scratch folder only:** `playwright-core` (npm),
  and a Python venv with xlwt, msoffcrypto-tool and openpyxl (PyPI). Both
  were removed afterwards.
- **No credentials shown.** The fb2_loco password never appeared in output;
  the wrapper masked URLs and the password in every psql, cargo and server
  log line.
- **My API probes sometimes resolved to an existing table.** When a file
  matched an earlier table by at least half its columns, the review chose
  that table and silently dropped my `table_name` (as Elysia F21). That is by
  the spec; I then sent `destination: {kind: "new"}`.

## Cleanup

- Stopped my server by PID (29822, then 47820 after the kill test); port 5297
  is free.
- Dropped `fb2_loco_t_v2chk`. Every `fb2_loco_t_*` test database was dropped
  by its run, so only `fb2_loco` remains.
- Ran `cargo clean`, and removed the clone, the copied binary, my env copy,
  the password file, the venv, the Playwright folder, the generated files,
  logs and screenshots from the scratch folder.
- The builder's checkout and `fb2_loco` were not touched.
