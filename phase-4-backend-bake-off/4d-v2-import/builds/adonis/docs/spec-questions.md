# Spec questions

Questions about `openspec/changes/import-excel-or-csv`. The owner delegated
spec decisions to the coordinator (D85), so:
- **Decided** answers are final;
- **Proposed** ones are my answer, built as written until the coordinator
  confirms or corrects them.

Numbers are stable; design.md refers to them.

## Q1. Rights: add and edit are separate, but the roles join them — **decided**
- Per-table rights: view, add records, edit records, change columns, own.
- A per-module "create tables" right.
- An app admin.
- Viewer, Editor and Owner (and Admin) are presets; tests use add-only and
  edit-only grants.
- Whoever creates a table owns it.

## Q2. Key and unique values ignore letter case and spaces — **decided**
- The same comparison for matching, "is also in row <n>" and "already exists".
- One `normalizeKey()`, also used for the unique index.
- Links match ignoring letter case only.

## Q3. A value Postgres text can't hold (NUL) — **decided**
- It doesn't fit, with the new reason "has a character that can't be stored".
- The row goes to Rows to fix holding the value.

## Q4. Which sheet is chosen — **decided**
- The first visible sheet whose header row has at least two filled cells and
  at least one row below it.
- Failing that, the first visible sheet with any data.

## Q5. The key column is always required — **decided**
A blank key goes to Rows to fix with "<key>: is blank", in every mode.

## Q6. How text typed into a waiting row is read — **decided**
- With the import column's choices: date order, time zone, percent reading,
  phone country, kept-as-written.
- A column with no import column uses the fixer's profile settings, falling
  back to the browser's.

## Q7. A date with a time, into a Date column — **decided**
It doesn't fit ("isn't a date"), unless the time is exactly 00:00.

## Q8. How dates and times are shown — **decided** (date order revised by V8)
- ~~Dates are shown in the viewer's date order.~~ Replaced by V8 (the
  coordinator, from owner decision 1f): a date is shown in its cells'
  format, day/month order included: "14/06/2024", "14 Jun 2024",
  "06/14/2024 09:45". A column of dates written as text shows them in the
  order they were read. A column with no format of its own (none of its
  cells had one) falls back to the viewer's date order.
- Date & time is shown to the minute, in the viewer's time zone.
- Seconds and milliseconds are kept, and shown when editing.

## Q9. Wording when only some rows are left out — **decided**

| Case | Wording |
|---|---|
| One row above the header | "Row 1 above the header is not imported" |
| Only empty rows | "3 empty rows are not imported" |
| One empty row | "1 empty row is not imported" |
| Above the header and one empty row | "Rows 1–2 above the header and 1 empty row are not imported" |

## Q10. Phone tidying — **decided**
1. Use libphonenumber-js `formatInternational()` when the number is valid for
   the country: "044-2345 6789" becomes "+91 44 2345 6789", and 9800040001
   becomes "+91 98000 40001".
2. Otherwise use the fallback rule: keep the grouping, drop one trunk 0, dashes
   and dots become spaces, prefix "+<code> " ("+94 44 2345 6789").
3. A number already starting with + is kept as written.

## Q11. Recognised currencies — **decided**

| Symbol | Currency |
|---|---|
| ₹ | INR |
| Rs | INR |
| $ | USD |
| € | EUR |
| £ | GBP |
| ¥ | JPY |

- A bare "$" is USD.
- Messages use the symbol.
- Others are added when a file needs them.

## Q12. Changes between the preview and the run — **decided**
**Causes:**
- a removed right;
- the new table's name now taken;
- the table moved to the trash;
- a mapped column removed or retyped.

**What happens:**
- The import stops as Interrupted, nothing is saved, and the line gives the
  reason ("Stopped: Purchasing already has a table called Suppliers.").
- "Run again" is offered.
- Column rule changes (required, unique) are not stops: those rows go to Rows to
  fix, with the "<n> more rows …" summary.

## Q13. "Removed" means in the trash — **decided**
- Restoring a table clears "table removed" on its import lines; an undone
  import stays "Undone by …".
- The table's rows to fix go to the trash and come back with it.
- A round-trip test covers it.

## Q14. Wording the spec doesn't give — **decided**

| Situation | Wording |
|---|---|
| An import waits for another import into the same table | "Waiting for another import into Products to finish" |
| Someone else changed a waiting row while I edited it | "Asha changed this row while you were editing it. Your change wasn't saved; here is the row as it is now." |
| A column change while an import writes | "Products is being changed by an import. Try again when it finishes." |
| A file over the size limit | "This file is larger than 50 MB." |
| An import that stopped with no progress (the sweep) | "The import stopped: no progress since <time>." |
| The typed update count no longer matches the recount | "The table changed; preview again." |

## Q15. Reading a table while an import adds a column — **decided**
- Accepted, with the DDL moved to the end of the run, so the table is locked
  only for the write phase (seconds), not the whole import.
- Readers' queries wait out that phase.

## Q16. Exporting one import's rows: skipped file columns — **decided**
- Every file column, in file order.
- Mapped columns get the current value; skipped ones get the file's original.

## Q17. Upload size limit — **decided**
50 MB per file, checked before parsing.

## Q18. Undo when other rows link to the import's added rows — **decided**
**Where:** "Undo added rows". Link columns hold a foreign key, and blanking the
link would silently change a value.

**Proposed:**
- The foreign key is `ON DELETE RESTRICT`.
- The undo warning says "<n> rows in <table> link to these rows. Remove or
  change those links first.", and Undo is not offered until they are gone.
- Undo of an import that created a table (sent to the trash) is not affected.

## Q19. Wording the slices chose — **decided**
- The reason shown under each suggested type: "Only yes and no values",
  "Whole numbers", "Numbers", "Dates", "Dates with times", "Currency cells";
  "<n> different values" (from the spec); "Chosen by you" once I change it.
- Format notes: "2 decimal places, as most cells show" and "₹, as most cells
  show", without "as most cells show" once I've overridden them.
- Numbers, currency and percentages are shown with thousands separators
  ("₹1,234.50").

## Q20. Two new columns with the same name — **decided** (the coordinator, on checkpoint 1 finding F5)
**Where:** "I rename a column". Renaming "Supplier name" to "Code" when there is
already a Code column would make two columns with one name, which a table
can't have.

**Decided:**
- Clashing names get " (2)", as repeated headers do ("Name (2)").
- Names are compared ignoring letter case; skipped columns don't count.
- The card says why: "Saved as “Code (2)”: another column is called code."
- A name longer than 100 characters is a blocker: "The column name “…” is
  longer than 100 characters. Rename it."

## Q21. Preview wording for updates — **proposed, proceeding**
**Where:** "Preview the import". The spec quotes "40 will be added", "37 will be
added · 3 will go to Rows to fix" and "7 will be updated · 3 unchanged", but
not how they combine, nor the button when no row fits an existing table.

**Proposed:**
- The headline lists the non-zero counts in this order, joined by " · ":
  "2 will be added · 8 will be updated · 3 unchanged · 1 will go to Rows to
  fix". With nothing to import at all it reads "0 will be added".
- ~~The button counts every row that fits, unchanged ones included.~~ The
  final spec (80c8cec) decides it: the button counts the rows added or
  updated ("Import 10 rows" for 2 added, 8 updated and 3 unchanged).
- No row fits an existing table: the button reads "Send 10 rows to Rows to
  fix".
- The summary after the run lists the same counts: "2 added · 8 updated · 3
  unchanged in “Products”".

## Q22. A column that is mostly numbers — **decided** (the coordinator, on checkpoint 2 finding G1)
**Where:** "How a type is suggested". A column of 17 whole numbers, "n/a"
twice and "twelve" fits Whole number only 85% of the time, so by the 90% rule
it fell through to Single choice, whose options (built from text cells) none
of the 17 numbers fit.

**Decided:**
- When more than half of a column's values are numbers, it is suggested as
  Whole number ("Mostly whole numbers") when at least 90% of those numbers are
  whole, else Number ("Mostly numbers"). The rest are counted as values that
  don't fit, and their rows go to Rows to fix.
- Formulas without a saved value and Excel errors don't count towards a
  choice: a column of only those is Text, "No saved values" (G6).

## Q23. Undo wording beyond the spec's examples — **proposed, proceeding**
**Where:** "Undo an import". The spec quotes the new-table line, "Sam changed 3
rows since.", "Sam changed 1 of the 2 added rows since." and "8 rows were
updated; undo can't restore their old values".

**Proposed:**
- An import into an existing table: "This removes the 2 rows it added."; with
  none added, "It added no rows, so nothing is removed."
- Waiting rows: "3 rows waiting in Rows to fix are discarded."
- Q18's block, per linking table: "1 row in Orders links to these rows.
  Remove or change those links first."
- "Changed since" counts the records anyone other than the importer added or
  updated after the import started, per person.

## Q24. Who may run an interrupted import again — **proposed, proceeding**
The spec doesn't say. **Proposed:** the person who ran it, and admins. The run
checks their rights again, as any run does.

## Q25. A column added to an existing table — **proposed, proceeding**
"I add a column" suggests a type. **Proposed:** it takes its name (made unique
against the table's columns with " (2)"), type and reading choices from the
review, can be required or unique, and is never the table's key.

## Q26. Two saves of one key at the same moment, in Rows to fix — **decided** (V11 accepts it)
The coordinator asked for "a 409, not a 500" when two fixes race. **Proposed
(built):** the second fix answers 200 with its row still waiting, "Code:
“ZZ-1” already exists", and the typed value kept: exactly what the fixer sees
when fixing a second later. Nothing is lost, and the person can act on it. A
409 would say "your change wasn't saved", which isn't true: the cell edit is
saved on the waiting row. Easy to switch if the 409 is preferred.

## Q27. Who can be assigned waiting rows — **decided** (V11 accepts it; the final spec adds that rows go only to people holding every right they need)
"Only people who can fix". **Proposed:** people with the right to add or edit
records in the table (owners included), and admins.

## Q28. Fixing while an import runs (V10) — **decided** (the coordinator)
Added to the rows-to-fix spec by hand (the spec commit 80c8cec is on another
branch) and to task 7.2. A fix waits for the table's import lock for up to 5 s.

## The final spec (v2-rewrite 80c8cec), synced on 2026-10-03
The spec folds V1–V7 and both builders' decided answers into named
scenarios; where it words a question above differently, the spec wins.
.xls stays on (config/imports.ts, readXls), as V9's revision allows.
