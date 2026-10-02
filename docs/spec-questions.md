# Spec questions

Questions about `openspec/changes/import-excel-or-csv`, each with the answer I
propose. Until one is answered, I build the proposed answer, but only in work
that has to depend on it. Numbers are stable; design.md refers to them.

## Q1. Rights: add and edit are separate, but the roles join them
**Where:**
- "Who can import": the scenarios "Edit but not add" and "No right to edit";
- "Can't create tables";
- the brief's roles: viewer, editor (add *and* edit), column-changer, owner, app
  admin.

**Gap:**
- Neither scenario can be set up with those four roles.
- Nothing says who may create tables in a module.

**Proposed:**
- A table grant is a set of rights: view, add records, edit records, change
  columns, own.
- The four roles are presets of it (editor = view + add + edit). The tests use
  add-only and edit-only grants.
- A module grant gives "create tables in this module".
- The app admin has every right.
- Whoever creates a table becomes its owner.

## Q2. Do key and unique values ignore letter case and spaces?
**Where:** "Add or update rows": rows *match* "ignoring letter case and spaces".
The reasons "is also in row <n>" and "already exists" don't say how values are
compared.

**Proposed:** yes, the same comparison everywhere:
- "sup-007" in row 20 is "also in row 8" when row 8 holds "SUP-007";
- the database's unique index uses the same normalized form.

Otherwise one file row could match two records that differ only in case.

## Q3. A value Postgres text can't hold (the NUL character)
**Where:** "Never lose or silently change a value". A CSV cell can hold U+0000;
Postgres `text` refuses it. An earlier build returned a 500 here.

**Proposed:** the value doesn't fit, with a new reason in "Reasons a value
doesn't fit": "has a character that can't be stored". The row goes to Rows to
fix holding the value. Stripping the character would silently change the
value.

## Q4. Which sheet is "the first visible sheet with data under a header"?
**Where:** "Choose a file", "Several sheets".
- "Read me" has 2 lines of notes. Under "Find the header row" (a one-column
  sheet takes its first filled row as the header), that is a header with one
  data row.
- Yet the scenario expects "Suppliers".

**Proposed:**
- Choose the first visible sheet whose header row has at least two filled cells
  and at least one row below it.
- Only when no sheet qualifies, choose the first visible sheet with any data.

## Q5. Is the key column required?
**Where:** "I make a column the key"; "A blank key" covers only "Update matching
rows".

**Gap:** a row with a blank Code, added to a table whose key is Code.

**Proposed:** the key column is always required and unique. A blank key goes to
Rows to fix with "Code: is blank", in every mode.

## Q6. How is text typed into a waiting row read?
**Where:** "Fix a row": I change row 17's Rating from "n/a" to 3.

**Gap:** a typed date, percent or phone needs a date order, a "read as
percentages" choice, a country.

**Proposed:** use the choices of the import the row came from, for that column:
its date order, time zone, percent reading, phone country and kept-as-written.
That way a row is read the same way it was read when it failed.

## Q7. A date with a time, into a Date column
**Where:** "Dates and times" covers a date into Date, and a date and time into
Date & time.

**Gap:** a cell holding 14 June 2024 09:45 going into an existing Date column.

**Proposed:**
- It doesn't fit, with "isn't a date", unless the time is exactly 00:00.
- Dropping the time would silently change the value.

## Q8. How dates and times are shown
**Where:** the "Shown" column of "Dates and times" ("14/06/2024 09:45" for a
value with seconds and milliseconds). The data model stores no display format
for a column.

**Proposed:**
- Dates are shown in the viewer's date order.
- Date & time is shown to the minute, in the viewer's time zone; seconds and
  milliseconds are kept, and shown only when editing.
- The cell's format is not stored.

## Q9. Wording when only some rows are left out
**Where:** "Rows left out": "Rows 1–2 above the header and 3 empty rows are not
imported".

**Proposed** variants, built from the same parts:

| Case | Wording |
|---|---|
| One row above the header | "Row 1 above the header is not imported" |
| Only empty rows | "3 empty rows are not imported" |
| One empty row | "1 empty row is not imported" |
| Above the header and one empty row | "Rows 1–2 above the header and 1 empty row are not imported" |

## Q10. Phone tidying, beyond the two examples
**Where:** "Email, URL and Phone".
- "044-2345 6789" becomes "+91 44 2345 6789" (India).
- It becomes "+94 44 2345 6789" (Sri Lanka).

**Proposed rule:**
- Keep the number's own grouping, drop one leading trunk 0, turn dashes and
  dots into spaces, and prefix "+<code> ".
- Bare digits such as 9800040002 become "+91 9800040002" and count as tidied.
- A number that already starts with + is kept as written.

libphonenumber's own formatting would regroup the digits, so it is used only
for the calling code.

## Q11. Which currencies are recognised
**Where:** "Numbers and currency" (₹ and $).

**Proposed:**
- Recognise these, from Excel formats (`"₹"`, `[$₹-4009]`, `[$$-409]`, `$`)
  and from text such as "₹1,200.00":

  | Symbol | Currency |
  |---|---|
  | ₹ | INR |
  | $ | USD |
  | € | EUR |
  | £ | GBP |
  | ¥ | JPY |
  | Rs | INR |

- A bare "$" is USD.
- Messages use the symbol: "is in $, not ₹".

## Q12. Other things that can change between the preview and the run
**Where:** "The table changed after the preview" covers a changed column.

**Gaps:**
- My right to add or edit records is removed;
- the new table's name is taken by someone else;
- the table is moved to the trash.

**Proposed:**
- The import stops as Interrupted, nothing is saved, and the history line gives
  the reason, for example "Stopped: Purchasing already has a table called
  Suppliers." or "Stopped: you can no longer add records to Products."
- "Run again" is offered; it stops again until the cause is fixed.

## Q13. What "removed" means for a table, and an undone import whose table is restored
**Where:** "See past imports": "A removed table's imports". "Undo a new table"
sends the table to the trash.

**Proposed:**
- "Removed" means in the trash. Permanent deletion is not built in this change.
- When the table is restored, its import lines lose "table removed". An undone
  import stays "Undone by …".
- The table's rows to fix go to the trash and come back with it.

## Q14. Wording the spec doesn't give
**Proposed:**

| Situation | Wording |
|---|---|
| An import waits for another import into the same table | "Waiting for another import into Products to finish" |
| Someone else changed a waiting row while I was editing it | "Asha changed this row while you were editing it. Your change wasn't saved; here is the row as it is now." |
| The table view during an import that adds a column (Q15) | "Products is being changed by an import. It will be back when the import finishes." |
| A file over the size limit (Q17) | "This file is larger than 50 MB." |

## Q15. Reading a table while an import adds a column to it
**Where:** "An interrupted import": no column may be left behind. Adding the
column inside the import's transaction is what guarantees that.

**Trade-off:** Postgres locks the whole table while that transaction runs, so
viewing that table waits until the import finishes (seconds to about a minute
for 50,000 rows). Imports that add no column don't block readers.

**Proposed:** accept it, and show the notice in Q14.

## Q16. Exporting rows from one import: skipped file columns
**Where:** "Export the list": "Row, Reason, then the file's own columns in order"
with current values.

**Gap:** current values are kept per table column, and a skipped file column has
none.

**Proposed:**
- Include every file column, in file order.
- A mapped column gets its current value.
- A skipped column gets the file's original value.

## Q17. Upload size limit
**Where:** not specified. The row limit is 50,000.

**Proposed:**
- 50 MB per file, checked before parsing, with the message in Q14.
- A 50,000 × 8 workbook is about 5.5 MB, so this is generous.
