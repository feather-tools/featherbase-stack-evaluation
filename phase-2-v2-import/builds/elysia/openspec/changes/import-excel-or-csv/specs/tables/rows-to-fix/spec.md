# Rows to fix

## Purpose

Keep every row that couldn't join a table in that table's Rows to fix, for as long as it takes to fix, so nothing is lost and the app always knows what is still open. Rows arrive here from imports (`tables/spreadsheet-import`), each remembering what it was going to do: be added, or update a matched record.

## ADDED Requirements

### Requirement: Rows wait until they are fixed
Each table MUST have its own Rows to fix, showing every waiting row in the table's columns with its current values, its problem cells highlighted with their reasons, the import it came from, what it will do when fixed, and its status: open, added, updated or discarded.

#### Scenario: A row waits with its problems
- **WHEN** row 17 of "suppliers.xlsx" had "n/a" in Rating
- **THEN** Rows to fix of "Suppliers" shows it as open, to be added, with Rating highlighted and "Rating: “n/a” isn't a whole number"

#### Scenario: The count on the table
- **WHEN** "Suppliers" has 23 open rows waiting
- **THEN** the table shows a "Rows to fix (23)" tab

#### Scenario: See the original value
- **WHEN** I have changed row 17's Rating from "n/a" to "three"
- **THEN** the row shows "three", and hovering the cell shows the file's original "n/a"

#### Scenario: Filter by import
- **WHEN** I filter by the import of "suppliers.xlsx"
- **THEN** only rows from that import are shown

#### Scenario: Filter by problem
- **WHEN** I filter by the problem "isn't a whole number"
- **THEN** only rows with that problem are shown

### Requirement: Fix a row
The app MUST let me edit a waiting row's cells, check it again after each edit, and, as soon as it fits, save it through a normal save as the action it remembers: add it, or update its matched record. Text I type is read with the choices the import made for that column (date order, time zone, percent reading, phone country, kept as written), or with my own settings for a column the import didn't fill. Waiting rows are also checked again after any save into the table that involves the same key, unique or linked value, and after a group fix changes a column; a row that starts to fit this way shows "Fits now" with "Save" and is never saved by itself. When someone else saved the row while I was editing it, my save is refused and the row is shown as it is now.

#### Scenario: A fixed row joins the table
- **WHEN** I change row 17's Rating from "n/a" to 3
- **THEN** the row is added to "Suppliers" and marked added

#### Scenario: A fixed row updates its record
- **WHEN** a row from an "Update matching rows" import matched P-104 but had "abc" in Price, and I change Price to 120
- **THEN** P-104's Price becomes 120 and the row is marked updated

#### Scenario: A corrected key is matched again
- **WHEN** a row from an "Update matching rows" import failed with "Code: “P-900” matches no row in Products", and I change its Code to P-104
- **THEN** it matches P-104 on the import's match column, P-104 is updated, and the row is marked updated

#### Scenario: A repeated key is checked against the table
- **WHEN** row 9 of an "Add every row" import failed with "Code: “P-101” is also in row 3", and row 3 has since been added
- **THEN** row 9 now shows "Code: “P-101” already exists"

#### Scenario: A row that starts to fit
- **WHEN** a waiting row failed with "Code: “P-900” matches no row in Products", and someone then adds P-900
- **THEN** the row shows "Fits now" with "Save", and is not saved until someone chooses Save

#### Scenario: Typed text is read as the import read it
- **WHEN** the import read Since in day/month order, and I type "11/02/2021" into a waiting row's Since
- **THEN** it is read as 11 February 2021

#### Scenario: Someone else changed the row
- **WHEN** Asha saves row 17 while I am editing it, and then I save
- **THEN** I see "Asha changed this row while you were editing it. Your change wasn't saved." with the row as it is now

#### Scenario: Still doesn't fit
- **WHEN** I change row 17's Rating to "three"
- **THEN** the row stays open with "Rating: “three” isn't a whole number"

#### Scenario: Fixing while an import runs
- **WHEN** an import into "Suppliers" is running and I fix row 17
- **THEN** the fix is saved as soon as the import lets it, or, if that takes more than a few seconds, I see "An import into Suppliers is running; try again in a moment." and my edit is kept

### Requirement: Fix a group at once
The app MUST offer a fix for each kind of problem that has one, applied to all the rows with that problem or only to the rows I select; a fix that changes a column is offered only to people who can change the table's columns.

| Problem | Fix offered |
|---|---|
| has decimals; has more decimals than <currency> allows | "Round all <n>" |
| isn't one of the options | "Add <value> as an option" (changes the column) |
| is blank, in a required column | "Fill all with…" the column's default or a value I type |
| is longer than 255 characters | "Make <column> Long text" (changes the column) |

#### Scenario: Round all
- **WHEN** 3 rows have 3.5, 2.5 and 4.25 in the Whole number column Quantity and I choose "Round all 3"
- **THEN** they are added with 4, 3 and 4, and each record's history says it was rounded

#### Scenario: Add as an option
- **WHEN** 2 rows have "Pune" in City and I choose "Add Pune as an option"
- **THEN** City gains the option Pune and the 2 rows are added

#### Scenario: Fill all with a value
- **WHEN** 5 rows have no Supplier name and I choose "Fill all with…" and type "Unknown"
- **THEN** the 5 rows are added with Supplier name "Unknown"

#### Scenario: Fill only the selected rows
- **WHEN** I select 2 of those 5 rows and fill them with "Unknown"
- **THEN** only those 2 are added, and the other 3 stay open

#### Scenario: Make the column Long text
- **WHEN** a row has 300 characters in the Text column Notes and I choose "Make Notes Long text"
- **THEN** Notes becomes Long text and the row is added

#### Scenario: A fixer who can't change the table
- **WHEN** Asha can edit records in "Suppliers" but not change its columns
- **THEN** "Add Pune as an option" and "Make Notes Long text" aren't offered to her

### Requirement: Assign and discuss
The app MUST let me assign waiting rows only to people who can fix them, show each person the rows assigned to them, and let anyone who can view the table comment on a waiting row.

#### Scenario: Assign rows
- **WHEN** I assign the 4 rows from "suppliers.xlsx" to Asha, who can edit "Suppliers"
- **THEN** Asha sees them under "Assigned to me"

#### Scenario: Filter by person
- **WHEN** I filter by rows assigned to Asha
- **THEN** only rows assigned to Asha are shown

#### Scenario: Only people who can fix
- **WHEN** I open the assignee list and Sam can only view "Suppliers"
- **THEN** Sam isn't in the list

#### Scenario: Comment on a row
- **WHEN** Sam, who can only view "Suppliers", comments "The right code is SUP-019" on row 17
- **THEN** the comment shows on the row with his name and the time, and Sam can't edit the row

### Requirement: Discard a row
The app MUST let me discard a waiting row with a reason; it stays visible under Discarded and never joins the table.

#### Scenario: Discard a row
- **WHEN** I discard row 9 with the reason "duplicate of row 3"
- **THEN** row 9 shows under Discarded with that reason

### Requirement: Each import's share
The app MUST show on each import's history line how many of the rows it sent here are still open.

#### Scenario: Rows left from one import
- **WHEN** an import sent 18 rows here and 14 have since been added, updated or discarded
- **THEN** that import's history line says "4 of 18 left to fix"

### Requirement: Export the list
The app MUST export the rows I see as an .xlsx with each row's current values: from one import, as Row, Reason, then every column of that file in order, with the file's original values for columns the import skipped; from several imports, as Row, File, Reason, then the table's columns in table order.

#### Scenario: Export rows from one import
- **WHEN** I export the open rows from "suppliers.xlsx"
- **THEN** I get an .xlsx with the columns Row, Reason, then the file's own columns in order, one line per row with its current values, and several reasons separated by "; "

#### Scenario: Export rows from several imports
- **WHEN** I export open rows that came from "suppliers.xlsx" and "vendors.csv"
- **THEN** the columns are Row, File, Reason, then the table's columns in table order

#### Scenario: Skipped columns in the export
- **WHEN** the import of "suppliers.xlsx" skipped the file's column Notes, and I export its open rows
- **THEN** the export includes Notes, with the file's original values

### Requirement: Who can fix
The app MUST let only people who can add or edit records in the table fix, discard or be assigned its waiting rows. Saving a fixed row also needs the right for its action, adding for a row to be added and editing for an update, so rows can be assigned only to people holding every right those rows need.

#### Scenario: A viewer can't fix
- **WHEN** Sam can only view "Suppliers"
- **THEN** Sam sees Rows to fix and can comment, but can't fix, discard or be assigned a row

#### Scenario: Editing isn't enough to add
- **WHEN** Asha can edit records in "Suppliers" but not add them, and changes a cell of row 17, which is to be added
- **THEN** the change is kept and she can discard the row, but "Save" isn't offered to her and the row stays open
