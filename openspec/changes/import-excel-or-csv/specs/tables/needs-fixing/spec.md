# Needs fixing

## Purpose

Keep every row that couldn't join a table in one list per table, for as long as it takes to fix, so nothing is lost and the app always knows what is still open. Rows arrive here from imports (`tables/import`).

## ADDED Requirements

### Requirement: Rows wait in the Needs fixing list
Each table MUST have a Needs fixing list showing every row waiting to join it, with its original values, its problem cells highlighted with their reasons, the import it came from, and its status: open, added or discarded.

#### Scenario: A row waits with its problems
- **WHEN** row 17 of "suppliers.xlsx" had "n/a" in Rating
- **THEN** the Needs fixing list of "Suppliers" shows it as open, with Rating highlighted and "Rating: “n/a” isn't a whole number"

#### Scenario: The count on the table
- **WHEN** "Suppliers" has 23 open rows waiting
- **THEN** the table shows a "Needs fixing (23)" tab

#### Scenario: Filter by import
- **WHEN** I filter by the import of "suppliers.xlsx"
- **THEN** only rows from that import are shown

#### Scenario: Filter by problem
- **WHEN** I filter by the problem "isn't a whole number"
- **THEN** only rows with that problem are shown

#### Scenario: Filter by person
- **WHEN** I filter by rows assigned to Asha
- **THEN** only rows assigned to Asha are shown

#### Scenario: Each import's share
- **WHEN** an import sent 18 rows here and 14 have since been added or discarded
- **THEN** that import's history line says "4 of 18 left to fix"

### Requirement: Fix a row
The app MUST let me edit a waiting row's cells, check it again after each edit, and add it to the table through a normal save as soon as it fits.

#### Scenario: A fixed row joins the table
- **WHEN** I change row 17's Rating from "n/a" to 3
- **THEN** the row is added to "Suppliers" and marked added in the list

#### Scenario: Still doesn't fit
- **WHEN** I change row 17's Rating to "three"
- **THEN** the row stays open with "Rating: “three” isn't a whole number"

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
The app MUST let me assign waiting rows only to people who can fix them, and let anyone who can view the table comment on a waiting row.

#### Scenario: Assign rows
- **WHEN** I assign the 4 rows from "suppliers.xlsx" to Asha, who can edit "Suppliers"
- **THEN** Asha sees them under "Assigned to me"

#### Scenario: Only people who can fix
- **WHEN** I open the assignee list and Sam can only view "Suppliers"
- **THEN** Sam isn't in the list

#### Scenario: Comment on a row
- **WHEN** Sam, who can only view "Suppliers", comments "The right code is SUP-019" on row 17
- **THEN** the comment shows on the row with his name and the time, and Sam can't edit the row

### Requirement: Discard a row
The app MUST let me discard a waiting row with a reason; it stays in the list under Discarded and never joins the table.

#### Scenario: Discard a row
- **WHEN** I discard row 9 with the reason "duplicate of row 3"
- **THEN** row 9 shows under Discarded with that reason, and the import's count of rows left drops by one

### Requirement: Export the list
The app MUST export the rows I see in the list as an .xlsx, with Row and Reason columns first and then each row's cells exactly as they were in the file, in the file's column order.

#### Scenario: Export open rows
- **WHEN** I export the open rows from "suppliers.xlsx"
- **THEN** I get an .xlsx with the columns Row, Reason, then the file's own columns in order, one line per row, with several reasons separated by "; "

### Requirement: Who can fix
The app MUST let only people who can add or edit records in the table fix, discard or be assigned its waiting rows.

#### Scenario: A viewer can't fix
- **WHEN** Sam can only view "Suppliers"
- **THEN** Sam sees the Needs fixing list and can comment, but can't fix, discard or be assigned a row
