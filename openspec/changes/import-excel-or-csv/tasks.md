# Tasks

Each task is built through every layer with tests named after its scenarios.
Test files are generated in code by the tests themselves.

## 1. A clean workbook becomes a table
- [x] 1.1 Choose a file: A workbook with one sheet
- [x] 1.2 Find the header row: Header on row 1
- [x] 1.3 Choose where the rows go: Into a new table
- [x] 1.4 Reading cell values, all scenarios of: Text; Numbers and currency; Dates and times; Yes/No
- [x] 1.5 How a type is suggested: Each suggested type, for Yes/No, Whole number, Number, Date & time, Date and Text
- [x] 1.6 Review the columns of a new table: Samples and counts
- [x] 1.7 Preview the import: Everything fits
- [x] 1.8 Import the rows: The new table opens with every row

Try it: upload a clean 40-row suppliers.xlsx with Name, Code, Rating, Active
and Since; see the suggested types and samples; preview ("40 will be
added"); import; open the table.

## 2. Every value type
- [ ] 2.1 Reading cell values, all scenarios of: Percent; Dates written as text; Choices; Email, URL and Phone; Formulas
- [ ] 2.2 Reasons a value doesn't fit: Each reason, for the reasons of the value types above
- [ ] 2.3 How a type is suggested: the remaining rows of Each suggested type, and all remaining scenarios

Try it: import a sheet with 12.5% cells, ₹ amounts, text dates, "chennai",
"acme.in" and "044-2345 6789"; check each stored value and each message on
the review.

## 3. Messy files and the review
- [ ] 3.1 Choose a file: all remaining scenarios
- [ ] 3.2 Find the header row: all remaining scenarios
- [ ] 3.3 Choose where the rows go: all remaining scenarios
- [ ] 3.4 Review the columns of a new table: all remaining scenarios
- [ ] 3.5 Reading cell values: Links, all scenarios

Try it: upload a workbook with a title row and a hidden sheet; pick the
header; rename the table; make Code the key and see "1 repeated key".

## 4. Rows to fix
- [ ] 4.1 Preview the import: Rows that will need fixing; Rows left out; Each left-out case; No row fits a new table; I cancel
- [ ] 4.2 Import the rows: Rows that don't fit wait
- [ ] 4.3 Rows to fix, all scenarios of: Rows wait until they are fixed; Fix a group at once; Discard a row; Export the list
- [ ] 4.4 Rows to fix, Fix a row: A fixed row joins the table; A repeated key is checked against the table; Still doesn't fit; Fixing while an import runs; Typed text is read as the import read it
- [ ] 4.5 Reasons a value doesn't fit: A row with two bad cells
- [ ] 4.6 Never lose or silently change a value: A value is never blanked

Try it: import a file with "n/a" ratings, a blank name and "Pune"; open Rows
to fix; fix one row by hand, "Round all", "Fill all with…"; export what's
left.

## 5. Into an existing table
- [ ] 5.1 Map the columns of an existing table: all scenarios
- [ ] 5.2 Add or update rows: all scenarios
- [ ] 5.3 Preview the import: Updates can't be undone; No row fits an existing table; Several counts
- [ ] 5.4 Import the rows: A large update needs typing; A smaller update needs no typing
- [ ] 5.5 Rows to fix, Fix a row: A fixed row updates its record; A corrected key is matched again; A row that starts to fit
- [ ] 5.6 Reasons a value doesn't fit: Each reason, for the key, unique and no-match reasons
- [ ] 5.7 Rows to fix, Fix a group at once: Add as an option, checked in the browser (it can't arise in a new-table import, so slice 4 covers it by an API test only)

Try it: import a price list into Products; see "Update matching rows" on
Code; check that only prices changed and the blank Discount kept its value.
Import suppliers with "Pune" into Suppliers, whose City has fixed options, and
use "Add Pune as an option" in Rows to fix.

## 6. History and undo
- [ ] 6.1 See past imports: all scenarios
- [ ] 6.2 Undo an import: all scenarios
- [ ] 6.3 Rows to fix: Each import's share

Try it: undo an import that created a table and restore it from the trash;
remove a table and find its imports on the app's Imports page.

## 7. People, rules and size
- [ ] 7.1 Who can import: all scenarios; Rows to fix: Assign and discuss (all scenarios); Who can fix; Fix a row: Someone else changed the row
- [ ] 7.2 Import the rows: The table changed after the preview; A mapped column is gone; Someone took the name first; Waiting for another import; Changing the table during an import; A large file; Closing the browser; An interrupted import; Run again; Run again after a column is gone
- [ ] 7.3 Automations during an import: all scenarios. This waits until automations exist; build the rest without it.

Try it: sign in as Sam with view-only access and see Products missing from
the destinations; import 50,000 rows and watch the count; force a failure
mid-import and see "Interrupted", then "Run again".
