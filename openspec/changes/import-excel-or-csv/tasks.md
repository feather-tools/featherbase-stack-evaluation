# Tasks

Each task is built through every layer with tests named after its scenarios.
Test files are generated in code by the tests themselves.

## 1. A clean workbook becomes a table
- [ ] 1.1 Choose a file: A workbook with one sheet
- [ ] 1.2 Find the header row: Header on row 1
- [ ] 1.3 Choose where the rows go: Into a new table
- [ ] 1.4 Values, all scenarios of: Text; Numbers and currency; Dates and times; Yes/No
- [ ] 1.5 How a type is suggested: Each suggested type (rows 1, 2, 3, 6, 7 and 14)
- [ ] 1.6 Review the columns of a new table: Samples and counts
- [ ] 1.7 Preview the import: Everything fits
- [ ] 1.8 Import the rows: The new table opens with every row

Try it: upload a clean 40-row suppliers.xlsx with Name, Code, Rating, Active
and Joined; see the suggested types and samples; preview ("40 will be
added"); import; open the table.

## 2. Every value type
- [ ] 2.1 Values, all scenarios of: Percent; Dates written as text; Choices; Email, URL and Phone; Formulas; Reasons a value doesn't fit
- [ ] 2.2 How a type is suggested: all remaining scenarios

Try it: import a sheet with 12.5% cells, ₹ amounts, text dates, "chennai",
"acme.in" and "044-2345 6789"; check each stored value and each message on
the review.

## 3. Messy files and the review
- [ ] 3.1 Choose a file: all remaining scenarios
- [ ] 3.2 Find the header row: all remaining scenarios
- [ ] 3.3 Choose where the rows go: all remaining scenarios
- [ ] 3.4 Review the columns of a new table: all remaining scenarios

Try it: upload a workbook with a title row and a hidden sheet; pick the
header; rename the table; make Code the key and see "1 repeated key".

## 4. Needs fixing
- [ ] 4.1 Preview the import: Rows that will need fixing; No row fits; I cancel
- [ ] 4.2 Import the rows: Rows that don't fit wait
- [ ] 4.3 Needs fixing, all scenarios of: Rows wait in the Needs fixing list; Fix a row; Fix a group at once; Discard a row; Export the list
- [ ] 4.4 Never lose or silently change a value: all scenarios

Try it: import a file with "n/a" ratings, a blank name and "Pune"; open Needs
fixing; fix one row by hand, "Round all", "Add Pune as an option"; export
what's left.

## 5. Into an existing table
- [ ] 5.1 Map the columns of an existing table: all scenarios
- [ ] 5.2 Add or update rows: all scenarios
- [ ] 5.3 Preview the import: Updates can't be undone
- [ ] 5.4 Import the rows: A large update

Try it: import a price list into Products; see "Update matching rows" on
Code; check that only prices changed and the blank Discount kept its value.

## 6. History and undo
- [ ] 6.1 See past imports: all scenarios
- [ ] 6.2 Undo an import: all scenarios

Try it: undo an import that created a table and restore it from the trash;
remove a table and find its imports on the app's Imports page.

## 7. People, rules and size
- [ ] 7.1 Who can import: all scenarios; Needs fixing: Assign and discuss; Who can fix
- [ ] 7.2 Preview the import: A table with automations; Import the rows: The table changed after the preview; Automations run; An admin turns automations off
- [ ] 7.3 Import the rows: A large file; Closing the browser; An interrupted import

Try it: sign in as Sam with view-only access and see Products missing from
the destinations; import 50,000 rows and watch the count; stop the server
mid-import and see "Interrupted".
