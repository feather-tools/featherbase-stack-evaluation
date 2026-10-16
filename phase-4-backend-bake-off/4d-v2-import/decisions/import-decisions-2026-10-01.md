1. Held value, rounded as Excel does (15 significant digits; times to the millisecond). A number cell going into a Text column stores the text Excel shows.
1a. The values spec is split by type, one small table per type.
1b. Examples are minimal and MECE (mutually exclusive, collectively exhaustive). No CSV-specific cases until we hit an issue.
1c. Percent: store the percentage (0.125 shown as 12.5% → 12.5). The column takes its decimal places from the Excel format (12.50% → 2). New field: decimal places on Number, Percent and Currency columns.
1d. Numbers: the values tables cover simple reading only (12.345 shown as 12.35 → 12.345; 0.1+0.2 → 0.3; ₹1,234.50 → 1234.50, with the format setting the display).
1e. A value that doesn't fit the destination column (3.5 into Whole number, 12.345 into rupees) is a separate requirement: it is offered as an error, or with the choice to round. Detail to settle when we reach it.
1f. Dates: a real Excel date is stored as the date; the format sets only the display (order, and whether minutes or ms are shown); ms are kept; float noise is rounded to the ms.
1g. Text dates: one order per column. Inferred from unambiguous values (25 in first place → day/month; in second → month/day); on contradiction the majority wins and the rest don't fit. When every value is ambiguous, the importing person's own date order is used (profile setting, else browser locale). The order is shown on the review and can be changed; a value is never read the other way.
P. POLICY: every decision the app makes for me is a sensible default that is shown and can be overridden (never silent, and not a forced question). Applies to type suggestions, date order, trimming, match column and so on.
1h. Text: spaces around a Text value are trimmed, and the review says so ("12 values had spaces around them; trimmed", with Keep them to override). Long text keeps spaces. 00042 stays "00042"; line breaks survive in Long text.
1i. Yes/No: an Excel TRUE/FALSE cell; the text Yes/Y/1/true → yes and No/N/0/false → no, in any letter case; anything else does not fit.
1j. Choices: matched ignoring letter case, and the column spelling wins; Multiple choice is split on commas; for a new table, spellings that differ only in case are merged into one option, shown and undoable.
1k. Email: well-formed text is stored, "kovai@" does not fit. URL: stored as is; a missing https:// is added, shown ("https:// added to 14 links") and undoable. Phone: tidied into one international layout ("044-2345 6789" → "+91 44 2345 6789"), using the importing person country when the number has no country code; shown and undoable.
1l. Links: only A in this change. Values go into an existing link column, or a column I set to Link to… myself, matching the key column first, then the display column, ignoring letter case; two matches do not fit; never matched by record id. Suggesting links (searching tables), several sheets with links between them, and turning a text column into a link go to a later change, "Link tables on import".
1m. Later change "Link tables on import": when a workbook holds master sheets (products, customers) and a transaction sheet (sales) that refers to them, recommend importing the masters first, whatever their sheet order; at least tell the user. Write this into the proposal's later list and research.md as the recommendation to develop.
1n. Formulas: a formula cell is imported as the value it shows (=B2*2 → 240). A formula with no saved value does not fit ("formula has no saved value"). Keeping or showing the formula text is a later feature area.
2. Type suggestion: accepted as the ordered table (90% of non-blank values; Single choice at most 12 distinct values across at least 20 rows; leading zeros never a number; the review shows why each type was chosen, and every suggestion can be changed).
2a. Choice suggestion: a column is suggested as a choice when its distinct values (for Multiple choice, the distinct comma-separated parts, with at least one cell holding two or more) are fewer than a quarter of its non-blank rows. No fixed cap. The review shows "City: 6 different values — Single choice", and one click makes it Text. Multiple choice (order 11) comes before Single choice (12).
2b. Text holds up to 255 characters; a column with a longer value, or with any line break, is suggested as Long text. Long text is plain text with no practical limit. Formatting (Markdown or rich text) goes on the later list as a "formatted" option on Long text.
4. Blanks: in a column that isn't required, a blank stays blank (no default applied). In a required column, the row is imported with the cell blank and flagged as missing, not failed; the rehearsal counts it ("5 rows have no Supplier name"). When updating, a blank keeps the stored value. Empty rows are skipped and reported. A blank key when updating fails the row.
4a. New feature tables/fill-blanks in this change, with one requirement and its own screen, "Fill in missing values": per required column with blanks, fill with the column's default or a typed value, for all the blanks or only selected rows. The import summary links to it; the grid reuses it later.
S. PRINCIPLE: separate concerns into their own requirements and screens where that makes each simpler (import brings data in faithfully; cleaning up is a separate job).
Q. Quarantine: design C with A as a view. Every table has one "Needs fixing" list collecting rows that didn't fit, from every import, including rows with a blank required cell (this supersedes 4 and 4a). Each row keeps its original values, its problems, its import, a status (open, added or discarded), an assignee and comments. It can be filtered by import, problem or assignee, and each import shows its own slice ("4 of 18 left"). A fixed row joins the table through the normal save. The failed-rows download becomes an export of the list. Fill in missing values becomes a bulk action inside it. New feature: tables/needs-fixing, replacing tables/fill-blanks.
Q1. The rehearsal shows counts only ("40 will be added · 5 will go to Needs fixing"), with the reasons grouped. All fixing happens in the Needs fixing list, with group fixes per problem (round all; add as an option; fill all with a default or value, for all or selected rows; make the column Long text), plus hand edits, assign, comment and discard. Each fix re-checks the row; a row that fits joins the table. The draft scenario "I correct a failing cell" moves out of the rehearsal.
5. Import history is an audit trail: a tab on each table plus an app-wide Imports page. It is kept forever, including after the table is removed (the line keeps the table name as it was and is marked "table removed"). Each line: file, who, when, counts, status (done, interrupted or undone), undone by and when, links to its Needs fixing rows. The original uploaded file is kept with every import, always, and can be downloaded from its line.
5a. Undo, simplified as the owner described:
- an import that created a table sends the whole table to the trash (restorable), with a warning that names others' edits and still allows it;
- an import that added rows removes them, with a warning naming rows others edited;
- updated rows are never reversed, and the history says so (the rehearsal warns beforehand);
- who can undo: the importer or the table's owner.
Row change records only the added record ids. Depends on the trash feature. An interrupted import has one outcome: none of its rows are in, and it shows as Interrupted, ready to run again.
5b. Who can undo: the person who ran the import, the table owner, and admins.
15. "Rehearse" becomes "Preview" everywhere ("Preview import", then "Import 40 rows").
9. Automatic choices (all shown, all overridable):
- header row = the first row with at least two filled cells;
- new table name = the file name cleaned up ("suppliers-2026.xlsx" → "Suppliers");
- column matching = names equal, ignoring case and spaces;
- match column = the key column, else I choose a unique column;
- module = the one the import was started from;
- existing-table suggestion = ranked by how many of the file's column names match each table's columns, plus how close the table name is to the file name (a deterministic edit-distance score such as Levenshtein); tables in the same module rank higher; I can also search all tables.
18a. Permissions: import never grants anything the grid would not. New table: whoever can create tables in the module. Adding rows: whoever can add records. Updating rows: whoever can edit records. Needs fixing: whoever can add or edit records in the table, or the person a row is assigned to.
18b. The table own rules apply: an imported row is a normal save (required, unique, key, and automations later), checked again at import if the table changed after the preview. The preview warns when the table has automations ("This table sends an email for each new record — 40 will be sent"). Admins can turn automations off for one import; they are on by default.
18c. Who can fix: only editors of the table (people who can add or edit its records) can fix, discard or assign waiting rows; rows can be assigned only to such people (the picker lists only them); anyone who can view can comment on a waiting row. This supersedes "or the person a row is assigned to" in 18a.
R2a. Bare digits: a column of 10 to 15 digits with no other characters is suggested as Phone, shown and changeable.
R2b. Several sheets: the first visible sheet with data under a header is chosen, shown and changeable.
R2c. Undo and Needs fixing: the import's open rows are discarded with the reason "import undone"; rows later added from that import's Needs fixing are removed too; columns the import added stay.
R2d. A Date & time with no time zone is read in the importing person's time zone (profile, else browser), and the review shows it.
N. Names: tables/import → tables/spreadsheet-import; tables/values → tables/reading-cell-values (prose: "Reading cell values (value parsing)" on first use); tables/needs-fixing → tables/rows-to-fix (screen: "Rows to fix (23)").
R3. Accepted (third review):
1. A row to fix remembers its intended action (add, or update plus the matched record); once fixed it applies it, with the status "updated" for updates.
2. An interrupted import leaves no table, columns or rows to fix; every choice is stored for Run again.
3. The list and the export show current values; the original file values stay on the row.
4. A plain number into Percent is read as the percentage, shown with "Read as fractions" to override; text numbers are read.
5. A new column takes the most common format among its cells, shown and changeable; an existing column keeps its own; a different currency does not fit ("is in $, not ₹").
7. The Imports tab is visible to anyone who can view the table; downloading the file needs edit rights; the app-wide Imports page is for admins.
Plus the plain fixes: task order, override scenarios (time zone, phone country, no key → Add every row), Keep per column, <n> placeholders, owner/admin split, one-column sheet, Excel error cells, the "Import <n> rows" label.
V1. Rights (owner, 2026-10-02): per-table rights view, add, edit, change columns and own; a per-module right to create tables; an app admin. Viewer, Editor, Owner and Admin are presets of these rights.
V2. Decided by the coordinator under D85: the builders follow the design reviewers' recommendations on the remaining spec questions, recorded in each docs/spec-questions.md. Links vs undo: ON DELETE RESTRICT; undo is refused, with a warning naming the linking rows.
V3. Coordinator, under D85 (from Elysia's Q25–Q29):
- A start whose preview is out of date is refused with "The table changed since your preview; check the preview again." and the preview is re-planned.
- An import waiting behind another on the same table shows "Queued".
- Wording: "An import into <table> is running; try again in a moment." and "<n> rows of <table> link to rows this import added."
- A date-and-time cell going into a Date column doesn't fit ("isn't a date") unless its time is midnight.
- When a sheet is chosen automatically, it qualifies only if its header row has at least two filled cells, so a one-column notes sheet is skipped.
V4. Coordinator, under D85 (from AdonisJS):
- Q18: links use ON DELETE RESTRICT; undo is blocked, with a warning naming the linking rows (same as V2).
- The builder's wording for type reasons and format notes is accepted ("Only yes and no values", "Whole numbers", "Numbers", "Dates", "Dates with times", "Currency cells").
- Numbers are displayed with thousands separators.
V5. Coordinator, under D85 (Elysia Q30–Q32):
- A new table's display column defaults to the first Text column that isn't the key.
- A row's value problems are listed before table-rule problems, in the preview groups too.
- "Add <value> as an option" doesn't arise in new-table imports; it is covered by an API test and checked in the browser in slice 5.
V6. Coordinator, under D85 (Elysia final):
- Q25 refined: a design change after the preview doesn't refuse the start. The import goes ahead, and the history line counts the extra rows sent to Rows to fix, as the scenario "The table changed after the preview" requires. Start refuses only what can't be done: a mapped column that's gone, a removed table, or lost rights. The sentence "The table changed since your preview" is withdrawn.
- Q26: Run again also shows "Queued" until its job starts.
V7. Coordinator, under D85 (Elysia F25):
- An update never rewrites the match column when the file differs only in letter case or spaces; the stored spelling stays.
- Such rows count as unchanged if nothing else differs.
- In update mode, rows that match nothing say "matches no row in <table>".
V8. Coordinator, under D85 (spec fold, 2026-10-03):
- Owner decision 1f stands: a date's display, including its order (day/month or month/day), comes from the cell's format, not the viewer's own date order. Both builders had decided on the viewer's order; that is overruled, because it re-argues an owner decision.
- The viewer's own date order is still used where 1g says: reading ambiguous text dates.
- The spec already said this, so it is unchanged. The builders are told to align, and verifiers check it.
- Spec folded into v2-rewrite 1e3e66e (V1–V7 plus the builders' decided answers).
V9. Owner, 2026-10-03: .xls is not an import format.
- Only .xlsx and .csv are accepted. Everyone uses .xlsx now, and a client can re-save an .xls file.
- An .xls upload is refused with "suppliers.xls is in the old Excel format. Open it in Excel, save it as .xlsx, and upload that." The coordinator wrote the wording.
- Spec commit dc8d9dc on v2-rewrite. This removes the Loco build's biggest risk, a hand-written BIFF8 reader.
V9 revised. Owner, 2026-10-03: "keep it as an optional - if the library supports it, why not."
- .xls is optional. A build accepts it only when its spreadsheet library reads .xls as reliably as .xlsx, including number formats. Otherwise the upload is refused with the message above.
- The not-a-spreadsheet message lists the types that build accepts.
- Elysia and AdonisJS (SheetJS) keep .xls. Loco is expected to refuse it, because calamine gives no number formats and a hand-written BIFF8 reader isn't worth it.
- Spec commit ecb0728 replaces dc8d9dc's wording.
V10. Coordinator, under D85 (Loco design review, 2026-10-03):
- L1: the import stores the set of row numbers the preview sent to Rows to fix, not only a count, and "N more rows" is worked out from that set. This matches Adonis.
- L2: a crashed import says "The server stopped during the import. Nothing was saved."
- L3: Date & time values are shown in the viewer's time zone, as already written.
- L4: users are seeded (admin, Asha, Sam, Ravi), with a command-line task to add more. There is no add-users screen and no public sign-up.
- New: a row can be fixed while an import into its table runs. The fix waits a few seconds; if the import still holds the table, the user sees "An import into <table> is running; try again in a moment." and the edit is kept. Spec commit 80c8cec, scenario "Fixing while an import runs" in task 4.4.
V11. Coordinator, under D85 (AdonisJS final report, 2026-10-03):
- Adonis Q26 accepted. When two fixes give the same key at the same moment, the second is answered normally: its row stays waiting with "<column>: “<value>” already exists", and the typed value is kept. That is what the fixer would see a second later, and nothing is lost. It isn't a 409, because the edit is saved on the waiting row. A version conflict on the same row is still "Someone else changed the row".
- Adonis Q27 accepted: rows can be assigned to people with the right to add or edit records in the table, owners included, and to admins.
V12. Coordinator, under D85 (Elysia spec-sync report, 2026-10-03):
- V10-L1 (storing the previewed row numbers) is a design answer to a Loco question, not a requirement. A build that gets "N more rows went to Rows to fix" right from a stored count meets the spec. Elysia doesn't have to change.
V13. Coordinator, under D85 (Loco VERIFY-1 K2, 2026-10-03):
- When someone proposes a new table whose name is already taken in the module, the review may say "Purchasing already has a table called Suppliers.", because they typed the name and names are unique per module. Only people who can view that table are offered "Import into Suppliers". Nothing else about the table is revealed.
V14. Coordinator, under D85 (Adonis VERIFY-4 H16, 2026-10-03):
- Undoing an import that created a table is refused while other tables' rows link to that table's rows, even though the undo only sends the table to the trash. The message is the same sentence, "<n> rows of <table> link to rows this import added.", and the table stays where it is. This follows owner decision R2: links block undo.
- Spec commit 2c1d679, new scenario "Other rows link to a table the import created". It applies to all three builds.
V15. Coordinator, under D85 (Loco VERIFY-3 K25 / L17, 2026-10-03):
- In "Update matching rows", a second file row with the same key keeps its reason "<column>: “<value>” is also in row <n>" after the import, so it never shows as fitting with no reason. Its options are to change it or discard it. Once its key is changed, it is checked again like any other row. This matches the spec's preview wording and stops a hidden second update of the same record.
V16. Coordinator, under D85 (Loco L24/L25, 2026-10-03):
- Waiting rows keep the owner's four statuses: open, added, updated, discarded. A fix that leaves its record's values unchanged is marked updated. Undo's "<n> rows were updated" counts only records whose values the import or its fixes actually changed. There is no fifth "unchanged" status.
- An undo while an import into the same table runs keeps the spec's exact sentence, "An import into <table> is running; try again in a moment." Only when the running import merely links to the table, a case the spec doesn't cover, may the build say "An import linking to <table> is running; try again in a moment."
V17. Coordinator, under D85 (Django design review, 2026-10-13):
- Q2 (.xls via xlrd): refused under V9. xlrd reads a formula saved without a value as a blank cell instead of "No saved value", which is a silent loss. That isn't "as reliable as .xlsx", and xlrd is unmaintained. Django refuses .xls with the V9 sentence, as Loco does.
- Q4 (restoring a table whose name has since been taken): restore it as "<name> (2)" and say so. Refusing would be a dead end, because there is no rename screen.
- Q7 (phones when neither the profile nor the browser gives a country): default to "Keep as written", shown with Change, following the defaults policy P. The rows are not sent to Rows to fix.
- Q8: the builder is right. The undo warning counts rows that later imports added as changes made by others.
V18. Owner, 2026-10-13: the Django builder picked up the owner's new global rule (a Codex review after every non-trivial change, looped until no blocker) and ran 12 Codex rounds on slice 1, about 1.5 hours. The owner then turned Codex reviews off for this build entirely, to match the other three builds; the independent verifiers stay the quality gate. The 12 rounds already run on slice 1 stay in the history, and the comparison notes them.
V19. Coordinator, under D85 (Django checkpoint 1, Q10–Q16, 2026-10-13):
- Q10: the key rule lives once, in Python, and fills hidden normalised-key columns that the unique index sits on. Accepted, as Loco does.
- Q11: wording the spec doesn't give is the builder's, recorded in spec-questions.
- Q12: General shows scientific notation at 1E15 and above, or below 1E-9, up to 15 significant digits. Accepted.
- Q13: a time that doesn't exist because of a daylight-saving gap doesn't fit. A time that exists twice is read as its first occurrence. Accepted.
- Q14–Q16: the hardening limits are accepted as sensible defaults: 5,000,000 cells per sheet, 10,000,000 per workbook, 1,000 columns, 1,000 MB uncompressed, 200,000,000 characters of text, and 100-character table names. So are refusing damaged workbooks, refusing a header row beyond the rows kept, and 29 Feb 1900 not fitting. None changes a spec scenario. They were found by the 23 Codex rounds (V18), which the other builds didn't have.
V20. Coordinator, under D85 (Django checkpoint 2, Q17–Q19, 2026-10-14):
- Q17: the builder's wording for override notes the spec doesn't word ("Spellings kept apart" / "Merge them", "Text dates read as …") is accepted.
- Q18: until slice 5, choosing an existing table is refused with "Importing into an existing table isn't available yet; choose A new table." This is interim, like Loco's L8.
- Q19: a Link column with no target table chosen blocks the import with "Choose the table <column> links to." Accepted.
V21. Coordinator, under D85 (Django final, Q21–Q23, 2026-10-14):
- Q21: accepted. The undo warning leaves out the person undoing; a removed table's original files stay downloadable by whoever can restore it.
- Q22: accepted as interim stand-ins, since rights and column screens are outside Import's scope. `manage.py grant` stands in for a rights screen; "Add column" is a minimal text-column form; removing a column has no screen. This matches Loco's interim column API (L20).
- Q23: 7.3 waits for automations, as in the other three builds.
