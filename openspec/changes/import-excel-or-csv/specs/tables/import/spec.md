# Import

## Purpose

Bring rows from an Excel or CSV file into a new or existing table, seeing what will happen to every row before anything is saved. A value fits a column when the column can hold it, as `tables/values` describes. A row that doesn't fit goes to the table's Needs fixing list (`tables/needs-fixing`) instead of the table. Text in quotation marks in a THEN is the exact wording shown.

## ADDED Requirements

### Requirement: Choose a file
The app MUST accept an .xlsx, .xls or .csv file and, when a workbook has several sheets, let me choose which one to import.

#### Scenario: A workbook with one sheet
- **WHEN** I upload "suppliers.xlsx", which has one sheet
- **THEN** I go straight to choosing the header row

#### Scenario: An .xls or .csv file
- **WHEN** I upload the same supplier list as "suppliers.xls" or "suppliers.csv"
- **THEN** I go straight to choosing the header row, with the same columns and values as the .xlsx

#### Scenario: Several sheets
- **WHEN** I upload a workbook with the sheets "Read me", "Suppliers" and a hidden sheet "Archive"
- **THEN** I'm asked to choose a sheet, none is chosen for me, and "Archive" is labelled "hidden"

#### Scenario: Not a spreadsheet
- **WHEN** I upload "photo.jpg"
- **THEN** I see "This file isn't a spreadsheet. Upload an .xlsx, .xls or .csv file."

#### Scenario: A password-protected workbook
- **WHEN** I upload a workbook protected by a password
- **THEN** I see "This workbook is password-protected. Remove the password in Excel and upload it again."

#### Scenario: A sheet over the limit
- **WHEN** I choose a sheet with 50,001 rows below its header
- **THEN** I see "This sheet has 50,001 rows; the limit is 50,000 per import." and can't continue

### Requirement: Find the header row
The app MUST take the first row with at least two filled cells as the header, show the first 10 rows, and let me choose another row or say the file has no header.

#### Scenario: Header on row 1
- **WHEN** row 1 holds the cells Supplier name, Code and City
- **THEN** row 1 is the header and the rows below it are the data

#### Scenario: A title above the header
- **WHEN** row 1 holds only "Supplier list 2026", row 2 is empty and row 3 holds the cells Supplier name, Code and City
- **THEN** row 3 is the header, and rows 1 and 2 are not imported

#### Scenario: I pick another row
- **WHEN** I click row 4 in the first 10 rows
- **THEN** row 4 becomes the header, and rows 1 to 3 are not imported

#### Scenario: No header row
- **WHEN** I say the file has no header row
- **THEN** the columns are named "Column 1", "Column 2" and so on, and row 1 is imported as data

#### Scenario: Blank or repeated headers
- **WHEN** the header row holds the cells Name, an empty cell, and Name
- **THEN** the columns are named "Name", "Column 2" and "Name (2)", and I can rename them

### Requirement: Choose where the rows go
The app MUST suggest a destination and let me change it: a new table, named from the file and placed in the module I started from, or an existing table, ranked by how well its columns and name match the file.

#### Scenario: Into a new table
- **WHEN** I start an import from the module "Purchasing" with "suppliers-2026.xlsx" and no table matches it
- **THEN** a new table "Suppliers" in "Purchasing" is chosen, and I can change the name and the module

#### Scenario: An existing table is suggested
- **WHEN** the file's columns are Code, Name and Price, and the table "Products" has the columns Code, Name and Price
- **THEN** "Products" is suggested first, and I can choose a new table instead

#### Scenario: The same module ranks higher
- **WHEN** "Purchasing" and "Sales" each have a table matching the file equally well, and I started from "Purchasing"
- **THEN** the table in "Purchasing" is suggested first

#### Scenario: I search for a table
- **WHEN** I search "spare"
- **THEN** every table whose name contains "spare" is listed, from every module I can see

#### Scenario: The name is taken
- **WHEN** I name the new table "Suppliers" and "Purchasing" already has a table "Suppliers"
- **THEN** I see "Purchasing already has a table called Suppliers.", I can't continue with that name, and "Import into Suppliers" is offered

### Requirement: How a type is suggested
For each column of a new table, the app MUST suggest the first type in this list that at least 90% of the column's non-blank values fit:

| Order | Type | A value fits when it is | Example values |
|---|---|---|---|
| 1 | Yes/No | Yes, No, Y, N, 1, 0, true, false, or an Excel TRUE/FALSE cell | Yes, No, Yes |
| 2 | Whole number | a whole number | 4, 5, 3 |
| 3 | Number | a number | 2.5, 3.75 |
| 4 | Percent | an Excel percent cell | 12.5% |
| 5 | Currency | an Excel currency cell | ₹1,200.00 |
| 6 | Date & time | a date with a time | 01/03/2026 09:15 |
| 7 | Date | a date | 14/06/2024 |
| 8 | Email | an email address | a@acme.in |
| 9 | URL | a web address | acme.in |
| 10 | Phone | 7 to 15 digits, with optional +, spaces, dashes or brackets | +91 98000 40001 |
| 11 | Multiple choice | text split by commas, where the column has fewer distinct parts than a quarter of its rows and at least one cell has two or more parts | Red, Blue · Blue · Red, Green |
| 12 | Single choice | text, where the column has fewer distinct values than a quarter of its rows | Chennai, Mumbai, Pune |
| 13 | Long text | text with a line break, or longer than 255 characters | two lines of an address |
| 14 | Text | anything else | Acme Traders |

A value with a leading zero, such as 00042, is never a number. The review shows why each type was suggested.

#### Scenario: Each suggested type
- **WHEN** a column holds the example values of a row in the table
- **THEN** that row's type is suggested

#### Scenario: A few values don't fit
- **WHEN** Rating holds 38 whole numbers and "n/a" twice
- **THEN** Whole number is suggested, with "2 of 40 don't fit"

#### Scenario: Codes with leading zeros
- **WHEN** Code holds only "00042", "00105" and "00731"
- **THEN** Text is suggested

#### Scenario: Why a type was suggested
- **WHEN** City holds 6 different cities across 40 rows
- **THEN** Single choice is suggested, with "6 different values"

### Requirement: Review the columns of a new table
For a new table, the app MUST show each column's suggested type, its first three non-blank values and how many values don't fit, and let me rename, retype or skip any column and make it required, unique or the key column.

#### Scenario: Samples and counts
- **WHEN** I review a 40-row supplier sheet
- **THEN** each column shows its suggested type, its first three non-blank values, and "all 40 fit" or "N of 40 don't fit"

#### Scenario: See which values don't fit
- **WHEN** I click "2 of 40 don't fit" on Rating
- **THEN** I see "Row 17: n/a" and "Row 31: n/a"

#### Scenario: I change a type
- **WHEN** I change Rating to Text
- **THEN** it shows "all 40 fit"

#### Scenario: I skip a column
- **WHEN** I skip Notes
- **THEN** the new table has no Notes column and nothing from it is imported

#### Scenario: I make a column required
- **WHEN** I make Supplier name required and 2 rows have it blank
- **THEN** the review shows "2 blank in a required column"

#### Scenario: I make a column the key
- **WHEN** I make Code the key column and rows 8 and 20 both hold "SUP-007"
- **THEN** the review shows "1 repeated key"

### Requirement: Map the columns of an existing table
For an existing table, the app MUST map each file column to the table column with the same name, ignoring letter case and spaces, and let me change a mapping, skip a file column, or add it as a new column.

#### Scenario: Columns map by name
- **WHEN** the file has the column "supplier name" and the table has "Supplier Name"
- **THEN** they are mapped, with the first three non-blank values and how many don't fit

#### Scenario: A file column with no match
- **WHEN** the file has a column "Notes" and the table doesn't
- **THEN** Notes is set to "Skip", and choosing "Add as a new column" suggests a type for it

#### Scenario: A table column missing from the file
- **WHEN** the table has a City column and the file doesn't
- **THEN** added rows have no City, and updated rows keep theirs

### Requirement: Add or update rows
For an existing table, the app MUST offer "Add every row", "Update matching rows" and "Update matching rows and add the rest", matching on the key column, or on a unique column I choose when the table has no key; keys match ignoring letter case and spaces, and a blank cell in an update keeps the stored value.

#### Scenario: Add every row
- **WHEN** I import 10 new suppliers with "Add every row"
- **THEN** 10 records are added and the existing ones are untouched

#### Scenario: Update matching rows is chosen for me
- **WHEN** I import a price list into "Products", whose key column is Code
- **THEN** "Update matching rows" on Code is chosen, and I can change both

#### Scenario: Update matching rows
- **WHEN** I choose "Update matching rows" and 10 rows match
- **THEN** those 10 products get the file's prices and keep their other values

#### Scenario: Update matching rows and add the rest
- **WHEN** the file has 8 codes that exist and 2 that don't, and I choose "Update matching rows and add the rest"
- **THEN** 8 products are updated and 2 are added

#### Scenario: A table with no key column
- **WHEN** "Vendors" has no key column and its Email column is unique
- **THEN** I'm asked to choose a unique column to match on, and I choose Email

#### Scenario: A blank cell keeps the value
- **WHEN** a row updating "P-104" has a blank Discount
- **THEN** P-104 keeps its Discount

#### Scenario: Unchanged rows
- **WHEN** 3 of 10 matching rows already hold the file's values
- **THEN** the preview shows "7 will be updated, 3 unchanged"

#### Scenario: A key that matches nothing
- **WHEN** I choose "Update matching rows" and a row's Code is "P-900", which no product has
- **THEN** that row goes to Needs fixing with "Code: no product has “P-900”"

#### Scenario: The same key twice in the file
- **WHEN** "P-101" is in rows 3 and 9 of the file
- **THEN** row 9 goes to Needs fixing with "Code: “P-101” is also in row 3"

#### Scenario: An existing key when adding
- **WHEN** I choose "Add every row" and a row's Code is "P-101", which a product already has
- **THEN** that row goes to Needs fixing with "Code: “P-101” already exists"

### Requirement: Preview the import
Before anything is saved, the app MUST show how many rows will be added, updated, left unchanged and sent to Needs fixing, with the reasons grouped, and warn about what can't be undone and what will run.

#### Scenario: Everything fits
- **WHEN** I preview 40 suppliers that all fit
- **THEN** I see "40 will be added"

#### Scenario: Rows that will need fixing
- **WHEN** 2 rows have "n/a" in the Whole number column Rating
- **THEN** I see "38 will be added · 2 will go to Needs fixing" and "Rating: “n/a” isn't a whole number (2)"

#### Scenario: Updates can't be undone
- **WHEN** the preview includes 8 updates
- **THEN** I see "8 rows will be updated. Undo can't restore their old values."

#### Scenario: A table with automations
- **WHEN** "Suppliers" sends an email for each new record and 40 will be added
- **THEN** I see "This table sends an email for each new record — 40 will be sent."

#### Scenario: No row fits
- **WHEN** no row of a new table's file fits
- **THEN** I see "No rows would be added; all 40 would go to Needs fixing.", and the button reads "Create the table and send 40 rows to Needs fixing"

#### Scenario: I cancel
- **WHEN** I cancel at the preview
- **THEN** no table, column, module, record or import has been created, and the next supplier I add gets the next number

### Requirement: Import the rows
The app MUST save each row as a normal save, applying the table's own rules and automations, after checking every row again, and finish with a summary linking to the table and its Needs fixing list.

#### Scenario: The new table opens with every row
- **WHEN** I import 40 suppliers that all fit
- **THEN** the summary says "40 added", and "Open table" shows the 40 records

#### Scenario: Rows that don't fit wait
- **WHEN** 38 rows fit and 2 don't
- **THEN** 38 are added, and the summary says "2 sent to Needs fixing" with a link to them

#### Scenario: The table changed after the preview
- **WHEN** someone makes Email required after my preview, and 2 of my rows have no email
- **THEN** those 2 go to Needs fixing, and the summary says "2 more rows went to Needs fixing because the table changed after the preview"

#### Scenario: Automations run
- **WHEN** I import 40 suppliers into a table that sends an email for each new record
- **THEN** 40 emails are sent, as if the records were added by hand

#### Scenario: An admin turns automations off
- **WHEN** an admin turns off "Run automations" in the preview and imports 40 suppliers
- **THEN** no emails are sent, and the import's history line says "automations off"

#### Scenario: A large update
- **WHEN** the preview says 1,200 will be updated and I press Import
- **THEN** I must type 1200 before it starts; 1,000 or fewer needs no typing

#### Scenario: A large file
- **WHEN** I import 50,000 rows
- **THEN** I see how many rows are imported so far while it runs, and all 50,000 are imported

#### Scenario: Closing the browser
- **WHEN** I close the browser while an import runs
- **THEN** the import continues, and its summary is in the import history

#### Scenario: An interrupted import
- **WHEN** the server stops halfway through importing 10,000 rows
- **THEN** none of them is in the table, and the import history shows "Interrupted" with "Run again"

### Requirement: See past imports
The app MUST keep every import's history line forever, on the table's Imports tab and on the app's Imports page, with the original file, even after the table is removed.

#### Scenario: A table's import history
- **WHEN** I open the Imports tab of "Products"
- **THEN** each import shows its file, who imported it, when, its counts and its status

#### Scenario: Download the original file
- **WHEN** I choose "Download file" on an import's line
- **THEN** I get the file exactly as it was uploaded

#### Scenario: A removed table's imports
- **WHEN** "Suppliers" has been removed and I open the app's Imports page
- **THEN** its imports are still listed under the name "Suppliers", marked "table removed"

### Requirement: Undo an import
The app MUST let the person who ran an import, the table's owner or an admin undo it: an import that created a table sends the table to the trash, and an import into an existing table removes the rows it added; rows it updated keep their new values.

#### Scenario: Undo a new table
- **WHEN** I undo the import that created "Suppliers"
- **THEN** I see "This removes Suppliers and its 40 rows.", and after I confirm, the table is in the trash

#### Scenario: Others have edited it since
- **WHEN** Sam changed 3 rows of "Suppliers" after the import and I undo it
- **THEN** the warning says "Sam changed 3 rows since.", and I can still confirm

#### Scenario: Undo added rows
- **WHEN** I undo an import that added 2 products and updated 8
- **THEN** the 2 are removed, and I see "8 rows were updated; undo can't restore their old values"

#### Scenario: Someone who can't undo
- **WHEN** Sam, who didn't run the import, doesn't own the table and isn't an admin, opens its history line
- **THEN** there is no Undo

### Requirement: Who can import
The app MUST let me import only what I could do by hand: create a table where I can create tables, add rows where I can add records, and update rows where I can edit records.

#### Scenario: No right to add
- **WHEN** Sam can view "Products" but not add records to it
- **THEN** "Products" is not offered as a destination for Sam

#### Scenario: No right to edit
- **WHEN** Sam can add records to "Products" but not edit them
- **THEN** Sam is offered only "Add every row"

### Requirement: Never lose or silently change a value
A value from the file MUST reach the table with the meaning it has in the file, or its row goes to Needs fixing holding that value and the reason.

#### Scenario: A value is never blanked
- **WHEN** "twelve" is in the Whole number column Rating on row 17
- **THEN** row 17 goes to Needs fixing holding "twelve", rather than being added with Rating blank

#### Scenario: Rows left out are reported
- **WHEN** a sheet has a title in row 1, an empty row 2 and 3 empty rows in its data
- **THEN** the preview says "Rows 1–2 above the header and 3 empty rows are not imported"
