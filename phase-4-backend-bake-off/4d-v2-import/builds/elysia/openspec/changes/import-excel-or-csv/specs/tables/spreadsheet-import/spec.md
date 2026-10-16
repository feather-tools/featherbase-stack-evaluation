# Spreadsheet import

## Purpose

Bring rows from an Excel or CSV file into a new or existing table, seeing what will happen to every row before anything is saved. A value fits a column when the column can hold it, as `tables/reading-cell-values` describes. A row that doesn't fit goes to the table's Rows to fix (`tables/rows-to-fix`) instead of the table.

## ADDED Requirements

### Requirement: Choose a file
The app MUST accept an .xlsx or .csv file of up to 50 MB. Old-format .xls is optional: accepted when the app's spreadsheet library reads it as reliably as .xlsx, otherwise refused with a way forward and, when a workbook has several sheets, choose the first visible sheet whose header row has at least two filled cells and at least one row below it (failing that, the first visible sheet with any data), show it, and let me choose another. Only rows that hold something count towards the limit of 50,000 rows per import.

#### Scenario: A workbook with one sheet
- **WHEN** I upload "suppliers.xlsx", which has one sheet
- **THEN** I go straight to choosing the header row

#### Scenario: An .xls file, where .xls is read
- **WHEN** I upload the same supplier list as "suppliers.xls"
- **THEN** I go straight to choosing the header row, with the same columns and values as the .xlsx

#### Scenario: An .xls file, where .xls isn't read
- **WHEN** I upload "suppliers.xls"
- **THEN** I see "suppliers.xls is in the old Excel format. Open it in Excel, save it as .xlsx, and upload that."

#### Scenario: A .csv file
- **WHEN** I upload the same supplier list as "suppliers.csv"
- **THEN** I go straight to choosing the header row with the same columns, every value is read as text, and "00042" stays "00042"

#### Scenario: Several sheets
- **WHEN** I upload a workbook with the sheets "Read me" (2 lines of notes), "Suppliers" and a hidden sheet "Archive"
- **THEN** "Suppliers" is chosen, and "Archive" is listed as "hidden"

#### Scenario: Only a one-column sheet
- **WHEN** a workbook's only visible sheet with data is "Notes", which has one column
- **THEN** "Notes" is chosen

#### Scenario: I choose another sheet
- **WHEN** I choose "Archive" instead
- **THEN** the rows of "Archive" are read

#### Scenario: Not a spreadsheet
- **WHEN** I upload "photo.jpg"
- **THEN** I see "This file isn't a spreadsheet. Upload an <accepted types> file." (".xlsx, .xls or .csv", or ".xlsx or .csv")

#### Scenario: A password-protected workbook
- **WHEN** I upload a workbook protected by a password
- **THEN** I see "This workbook is password-protected. Remove the password in Excel and upload it again."

#### Scenario: A sheet over the limit
- **WHEN** the chosen sheet has 50,001 rows below its header
- **THEN** I see "This sheet has 50,001 rows; the limit is 50,000 per import." and can't continue

#### Scenario: Empty rows don't count towards the limit
- **WHEN** the chosen sheet has 50,000 filled rows and 200 empty formatted rows below its header
- **THEN** I can continue, and the 200 empty rows are not imported

#### Scenario: A file over 50 MB
- **WHEN** I upload a 60 MB file
- **THEN** I see "This file is larger than 50 MB." and can't continue

### Requirement: Find the header row
The app MUST take the first row with at least two filled cells as the header (the first filled row, when the sheet has one column), show the first 10 rows, and let me choose another row or say the file has no header.

#### Scenario: Header on row 1
- **WHEN** row 1 holds the cells Supplier name, Code and City
- **THEN** row 1 is the header and the rows below it are the data

#### Scenario: A title above the header
- **WHEN** row 1 holds only "Supplier list 2026", row 2 is empty and row 3 holds the cells Supplier name, Code and City
- **THEN** row 3 is the header

#### Scenario: I pick another row
- **WHEN** I click row 4 in the first 10 rows
- **THEN** row 4 becomes the header, and rows 1 to 3 are not imported

#### Scenario: No header row
- **WHEN** I say the file has no header row
- **THEN** the columns are named "Column 1", "Column 2" and so on, and row 1 is imported as data

#### Scenario: Blank or repeated headers
- **WHEN** the header row holds the cells Name, an empty cell, and Name
- **THEN** the columns are named "Name", "Column 2" and "Name (2)"

### Requirement: Choose where the rows go
The app MUST choose a destination, show it, and let me change it: an existing table when at least half of the file's columns match its column names, ranked by how many columns match, then by how close its name is to the file's, then tables in the module I started from, then by name; otherwise a new table in that module, named from the file without its extension, with dashes and underscores as spaces, trailing years and numbers dropped, and a capital first letter.

#### Scenario: Into a new table
- **WHEN** I start an import from the module "Purchasing" with "suppliers-2026.xlsx" and no table matches half its columns
- **THEN** a new table "Suppliers" in "Purchasing" is chosen

#### Scenario: I rename the new table
- **WHEN** I change the name to "Vendors"
- **THEN** the new table will be called "Vendors"

#### Scenario: I choose another module
- **WHEN** I choose the module "Sales" instead
- **THEN** the new table will be in "Sales"

#### Scenario: An existing table is chosen
- **WHEN** the file's columns are Code, Name and Price, and the table "Products" has the columns Code, Name and Price
- **THEN** "Products" is chosen

#### Scenario: I choose a new table instead
- **WHEN** I choose "A new table" instead of "Products"
- **THEN** a new table named from the file is chosen

#### Scenario: The same module ranks first
- **WHEN** "Purchasing" and "Sales" each have a table matching the file equally well, and I started from "Purchasing"
- **THEN** the table in "Purchasing" is chosen, and the one in "Sales" is listed next

#### Scenario: I search for a table
- **WHEN** I search "spare"
- **THEN** every table whose name contains "spare" and that I can add records to or edit is listed, from every module

#### Scenario: The name is taken
- **WHEN** I name the new table "Suppliers" and "Purchasing" already has a table "Suppliers"
- **THEN** I see "Purchasing already has a table called Suppliers.", I can't continue with that name, and "Import into Suppliers" is offered

### Requirement: How a type is suggested
For each column of a new table, the app MUST suggest the first type in this list that at least 90% of the column's non-blank values fit:

| Order | Type | A value fits when it is | Example column | Reason shown |
|---|---|---|---|---|
| 1 | Yes/No | Yes, No, Y, N, 1, 0, true, false, or an Excel TRUE/FALSE cell | Yes, No, Yes | Only yes and no values |
| 2 | Percent | an Excel percent cell | 12.5%, 8%, 10% | Percent cells |
| 3 | Currency | an Excel currency cell | ₹1,200.00, ₹850.00 | Currency cells |
| 4 | Phone | 7 to 15 digits with a +, space, dash or bracket, or 10 to 15 digits alone | +91 98000 40001, 9800040002 | Phone numbers |
| 5 | Whole number | a whole number | 4, 5, 3 | Whole numbers |
| 6 | Number | a number | 2.5, 3.75 | Numbers |
| 7 | Date & time | a date with a time | 01/03/2026 09:15 | Dates with times |
| 8 | Date | a date | 14/06/2024 | Dates |
| 9 | Email | an email address | a@acme.in | Email addresses |
| 10 | URL | a web address | acme.in, https://kovai.in | Web addresses |
| 11 | Multiple choice | text split by commas, where the column has fewer distinct parts than a quarter of its non-blank rows and at least one cell has two or more parts | "Red, Blue", "Blue" and "Red, Green", each 5 times | <n> different values |
| 12 | Single choice | text, where the column has fewer distinct values than a quarter of its non-blank rows | Chennai, Mumbai and Pune, each 5 times | <n> different values |
| 13 | Text | anything else | Acme Traders | Text |

A value made only of digits with a leading zero, such as 00042, is never a number or a phone; one written with a +, space, dash or bracket, such as 044-2345 6789, is judged as a phone. When no type above Multiple choice reaches 90% but more than half of the values are numbers, Whole number is suggested ("Mostly whole numbers") when at least 90% of those numbers are whole, else Number ("Mostly numbers"), and the other values don't fit. Formulas with no saved value and Excel errors don't count towards a choice; a column holding only those is Text ("No saved values"). A column with any value longer than 255 characters, or any line break, is suggested as Long text ("Long or multi-line values") instead of Text, Single choice or Multiple choice; a column that is mostly numbers or dates keeps that type, and its long value doesn't fit. The review shows the reason with each suggestion, and "Chosen by you" once I change the type.

#### Scenario: Each suggested type
- **WHEN** a column holds the example column of a type in the list
- **THEN** that type is suggested, with its reason shown

#### Scenario: A few values don't fit
- **WHEN** Rating holds 38 whole numbers and "n/a" twice
- **THEN** Whole number is suggested, with "2 of 40 don't fit"

#### Scenario: Mostly numbers
- **WHEN** Rating holds 17 whole numbers, "n/a" twice and "twelve" once
- **THEN** Whole number is suggested with "Mostly whole numbers", and "3 of 20 don't fit"

#### Scenario: Only formulas without values
- **WHEN** Total holds only formulas saved without a value
- **THEN** Text is suggested with "No saved values"

#### Scenario: Codes with leading zeros
- **WHEN** Code holds only "00042", "00105" and "00731"
- **THEN** Text is suggested

#### Scenario: Phone numbers as plain digits
- **WHEN** Mobile holds 9800040001, 9800040002 and 9800040003
- **THEN** Phone is suggested

#### Scenario: One long value
- **WHEN** Notes holds 39 short notes and one of 300 characters
- **THEN** Long text is suggested

#### Scenario: Why a type was suggested
- **WHEN** City holds 6 different cities across 40 rows
- **THEN** Single choice is suggested, with "6 different values"

#### Scenario: A type I chose
- **WHEN** I change City from Single choice to Text
- **THEN** its reason reads "Chosen by you"

### Requirement: Review the columns of a new table
For a new table, the app MUST show each column's suggested type with the reason, its first three non-blank values (or all of them when there are fewer) as they will be stored and shown (a value that doesn't fit, as written in the file), how many values don't fit, and what was done to the values (as `tables/reading-cell-values` describes), and let me rename, retype or skip any column, make it required, unique or the key column, set its decimal places, or make it a link to another table. The display column, which records show as, is the first Text column that isn't the key (else the key, else the first column), shown and changeable. A name another column already has, ignoring letter case and leaving out skipped columns, gets " (2)", as repeated headers do; a name longer than 100 characters must be changed before I can continue.

#### Scenario: Samples and counts
- **WHEN** I review a 40-row supplier sheet
- **THEN** each column shows its suggested type, its first three non-blank values, and "all 40 fit" or "<n> of 40 don't fit"

#### Scenario: Samples as they will be stored
- **WHEN** my country is India and Phone holds only "044-2345 6789" and "12"
- **THEN** its samples show "+91 44 2345 6789" and "12"

#### Scenario: See which values don't fit
- **WHEN** I click "2 of 40 don't fit" on Rating
- **THEN** I see "Row 17: n/a" and "Row 31: n/a"

#### Scenario: I rename a column
- **WHEN** I rename "Supplier name" to "Name"
- **THEN** the new table's column is called "Name"

#### Scenario: Two columns with one name
- **WHEN** I rename "Supplier name" to "Code" and another column is already called Code
- **THEN** it is saved as "Code (2)", and the column shows "Saved as “Code (2)”: another column is called Code."

#### Scenario: A column name that is too long
- **WHEN** a column's name is longer than 100 characters
- **THEN** I see "The column name “<name>” is longer than 100 characters. Rename it." and can't continue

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

#### Scenario: I make a column a link
- **WHEN** I set Supplier to "Link to Suppliers"
- **THEN** its values are matched to Suppliers as `tables/reading-cell-values` describes, and the count of values that don't fit updates

#### Scenario: The display column is chosen
- **WHEN** Code is the key and Name is the first other Text column
- **THEN** the review shows Name as the display column, and records of the new table show as their Name

#### Scenario: I choose another display column
- **WHEN** I make City the display column
- **THEN** records of the new table show as their City

### Requirement: Map the columns of an existing table
For an existing table, the app MUST map each file column to the table column with the same name, ignoring letter case and all spaces, and let me change a mapping, skip a file column, or add it as a new column.

#### Scenario: Columns map by name
- **WHEN** the file has the column "supplier name" and the table has "Supplier Name"
- **THEN** they are mapped, with the first three non-blank values and how many don't fit

#### Scenario: A name written without spaces
- **WHEN** the file has the column "SupplierName" and the table has "Supplier name"
- **THEN** they are mapped

#### Scenario: I change a mapping
- **WHEN** I map the file's "Vendor" to the table's "Supplier Name"
- **THEN** the values of "Vendor" go into "Supplier Name"

#### Scenario: A file column with no match
- **WHEN** the file has a column "Notes" and the table doesn't
- **THEN** Notes is set to "Skip"

#### Scenario: I add a column
- **WHEN** I choose "Add as a new column" for Notes
- **THEN** a type is suggested for it, and the table gains a Notes column when I import

#### Scenario: A table column missing from the file
- **WHEN** the table has an optional City column and the file doesn't
- **THEN** added rows have no City, and updated rows keep theirs

### Requirement: Add or update rows
For an existing table, the app MUST offer "Add every row", "Update matching rows" and "Update matching rows and add the rest". Rows match on the key column, or on a unique column I choose when there is no key. Key and unique values are compared ignoring letter case and all spaces, within the file and against the table ("p 101 " matches "P101"; "P-101" and "P101" differ). An update never rewrites the stored spelling of the match column, and a row that differs only in that spelling is unchanged. In an update, a blank cell keeps the stored value. The key column is always required, so a blank key sends its row to Rows to fix in every mode.

#### Scenario: Add every row
- **WHEN** I import 10 new suppliers with "Add every row"
- **THEN** 10 records are added and the existing ones are untouched

#### Scenario: Update matching rows is chosen for me
- **WHEN** I import a price list into "Products", whose key column is Code
- **THEN** "Update matching rows" on Code is chosen

#### Scenario: I change the mode
- **WHEN** I choose "Add every row" instead
- **THEN** every row of the file will be added

#### Scenario: Update matching rows
- **WHEN** I choose "Update matching rows" and 10 rows match
- **THEN** those 10 products get the file's prices and keep their other values

#### Scenario: Letter case and spaces in a key
- **WHEN** I choose "Update matching rows" and a row's Code is "p-104 "
- **THEN** it updates P-104

#### Scenario: The stored spelling of the key stays
- **WHEN** a row matches P-104 as "p-104 " and its other values equal P-104's
- **THEN** P-104's Code stays "P-104", and the row counts as unchanged

#### Scenario: Update matching rows and add the rest
- **WHEN** the file has 8 codes that exist and 2 that don't, and I choose "Update matching rows and add the rest"
- **THEN** 8 products are updated and 2 are added

#### Scenario: I match on another unique column
- **WHEN** "Products" also has a unique column Barcode and I choose to match on it
- **THEN** rows match on Barcode instead of Code

#### Scenario: A table with no key column
- **WHEN** "Vendors" has no key column and its Email column is unique
- **THEN** "Add every row" is chosen

#### Scenario: I choose a unique column to match on
- **WHEN** I choose "Update matching rows" for "Vendors"
- **THEN** I'm asked which unique column to match on, and I choose Email

#### Scenario: Nothing to match on
- **WHEN** "Visits" has no key and no unique column
- **THEN** only "Add every row" is offered

#### Scenario: A blank cell keeps the value
- **WHEN** a row updating "P-104" has a blank Discount
- **THEN** P-104 keeps its Discount

#### Scenario: A blank stays blank
- **WHEN** a row being added has no City, and City is optional
- **THEN** it is added with City blank, and nothing is flagged

#### Scenario: Unchanged rows
- **WHEN** 3 of 10 matching rows already hold the file's values
- **THEN** the preview shows "7 will be updated · 3 unchanged"

#### Scenario: A key that matches nothing
- **WHEN** I choose "Update matching rows" and a row's Code is "P-900", which no product has
- **THEN** that row goes to Rows to fix with "Code: “P-900” matches no row in Products"

#### Scenario: A blank key
- **WHEN** I choose "Update matching rows" and a row's Code is blank
- **THEN** that row goes to Rows to fix with "Code: is blank"

#### Scenario: A blank key when adding
- **WHEN** I choose "Add every row" and a row's Code, the key column, is blank
- **THEN** that row goes to Rows to fix with "Code: is blank"

#### Scenario: The same key twice in the file
- **WHEN** "P-101" is in rows 3 and 9 of the file
- **THEN** row 9 goes to Rows to fix with "Code: “P-101” is also in row 3"

#### Scenario: An existing key when adding
- **WHEN** I choose "Add every row" and a row's Code is "P-101", which a product already has
- **THEN** that row goes to Rows to fix with "Code: “P-101” already exists"

#### Scenario: A repeated unique value
- **WHEN** Email is unique and a row being added has "a@acme.in", which a vendor already has
- **THEN** that row goes to Rows to fix with "Email: “a@acme.in” already exists"

### Requirement: Preview the import
Before anything is saved, the app MUST show how many rows will be added, updated, left unchanged and sent to Rows to fix, with the reasons grouped, which rows are left out, and what undo can't reverse. The counts are listed in that order, leaving out those that are zero, joined by " · ". The Import button counts the rows that will be added or updated.

| Rows left out | Wording |
|---|---|
| Row 1 above the header | "Row 1 above the header is not imported" |
| 3 empty rows | "3 empty rows are not imported" |
| 1 empty row | "1 empty row is not imported" |
| Rows 1–2 above the header and 1 empty row | "Rows 1–2 above the header and 1 empty row are not imported" |

#### Scenario: Everything fits
- **WHEN** I preview 40 suppliers that all fit
- **THEN** I see "40 will be added", and the button reads "Import 40 rows"

#### Scenario: Rows that will need fixing
- **WHEN** 2 rows have "n/a" in the Whole number column Rating and 1 has no Supplier name, which is required
- **THEN** I see "37 will be added · 3 will go to Rows to fix", "Rating: isn't a whole number (2)" and "Supplier name: is blank (1)"

#### Scenario: Rows left out
- **WHEN** a sheet has a title in row 1, an empty row 2 and 3 empty rows among its data
- **THEN** I see "Rows 1–2 above the header and 3 empty rows are not imported"

#### Scenario: Each left-out case
- **WHEN** a sheet leaves out the rows of a case above
- **THEN** I see that case's wording

#### Scenario: Several counts
- **WHEN** 2 rows will be added, 8 updated, 3 are unchanged and 1 doesn't fit
- **THEN** I see "2 will be added · 8 will be updated · 3 unchanged · 1 will go to Rows to fix", and the button reads "Import 10 rows"

#### Scenario: Updates can't be undone
- **WHEN** the preview includes 8 updates
- **THEN** I see "8 rows will be updated. Undo can't restore their old values."

#### Scenario: No row fits a new table
- **WHEN** none of the 40 rows of a new table's file fits
- **THEN** I see "No rows would be added; all 40 would go to Rows to fix.", and the button reads "Create the table and send 40 rows to Rows to fix"

#### Scenario: No row fits an existing table
- **WHEN** none of 10 rows fits "Products"
- **THEN** I see "No rows would be added or updated; all 10 would go to Rows to fix.", and the button reads "Send 10 rows to Rows to fix"

#### Scenario: I cancel
- **WHEN** I cancel at the preview
- **THEN** nothing has been created or changed, and the table's next new record gets the number it would have got without the preview

### Requirement: Import the rows
The app MUST save each row as a normal save, applying the table's own rules, after checking every row again, and finish with a summary of the actual counts linking to the table and its Rows to fix. A change to the table's rules since the preview doesn't stop the import: rows that no longer fit go to Rows to fix, and the summary says how many more went there than the preview showed, if any. Pressing Import is refused only for what can no longer be done: a mapped column that is gone, a removed table, or a right I no longer have. An import into a table where another import is running waits as Queued, and while an import runs, changing that table's columns or undoing an import into it is refused.

#### Scenario: The new table opens with every row
- **WHEN** I import 40 suppliers that all fit
- **THEN** the summary says "40 added", and "Open table" shows the 40 records

#### Scenario: Rows that don't fit wait
- **WHEN** 38 rows fit and 2 don't
- **THEN** 38 are added, and the summary says "2 sent to Rows to fix" with a link to them

#### Scenario: The table changed after the preview
- **WHEN** someone makes Email required after my preview, and 2 of my rows have no email
- **THEN** those 2 go to Rows to fix, and the summary says "2 more rows went to Rows to fix because the table changed after the preview"

#### Scenario: A mapped column is gone
- **WHEN** someone removes the column Notes from "Products" after my preview, and I press Import
- **THEN** it doesn't start, and I see "Notes no longer exists in Products; start a new import."

#### Scenario: Someone took the name first
- **WHEN** two people preview a new table "Suppliers" in "Purchasing", and the other person's import creates it first
- **THEN** my import's history line shows "Interrupted" with "Purchasing already has a table called Suppliers." and "Import into Suppliers"

#### Scenario: Waiting for another import
- **WHEN** I start an import into "Products" while another import into "Products" runs
- **THEN** mine shows "Queued" until the other finishes, then "<n> of <total> imported"

#### Scenario: Changing the table during an import
- **WHEN** Sam tries to add a column to "Products" while an import into it runs
- **THEN** Sam sees "An import into Products is running; try again in a moment."

#### Scenario: A large update needs typing
- **WHEN** the preview says 1,200 will be updated and I press Import
- **THEN** I must type 1200 before it starts

#### Scenario: A smaller update needs no typing
- **WHEN** the preview says 1,000 will be updated and I press Import
- **THEN** it starts without typing

#### Scenario: A large file
- **WHEN** I import 50,000 rows
- **THEN** I see "<n> of 50,000 imported" while it runs, and all 50,000 are imported

#### Scenario: Closing the browser
- **WHEN** I close the browser while an import runs
- **THEN** the import continues, and its summary is in the import history

#### Scenario: An interrupted import
- **WHEN** the server fails after row 5,000 of a 10,000-row import (a test forces the failure)
- **THEN** none of the 10,000 is in the table, no table, column or row to fix has been created, and the import history shows "Interrupted" with "Run again"

#### Scenario: Run again
- **WHEN** I choose "Run again" on an interrupted import
- **THEN** it runs again from the stored file with the same choices, its history line shows "Queued" until it starts, then "Importing", then "Done", and "Run again" is no longer offered

#### Scenario: Run again after a column is gone
- **WHEN** Notes has been removed from "Products" since the import was interrupted, and I choose "Run again"
- **THEN** it doesn't start, and I see "Notes no longer exists in Products; start a new import."

### Requirement: Automations during an import
When the table has automations, the app MUST run them for each imported row as for a typed one, say so in the preview, and let an admin turn them off for one import.

#### Scenario: The preview names the automations
- **WHEN** "Suppliers" sends an email for each new record and 40 will be added
- **THEN** the preview says "This table sends an email for each new record — 40 will be sent."

#### Scenario: Automations run
- **WHEN** I import those 40 suppliers
- **THEN** 40 emails are sent, as if the records were added by hand

#### Scenario: An admin turns automations off
- **WHEN** an admin turns off "Run automations" in the preview and imports the 40
- **THEN** no emails are sent, and the import's history line says "automations off"

### Requirement: See past imports
The app MUST keep every import's history line forever, with the original file, even after the table is removed: on the table's Imports tab, which anyone who can view the table sees, and on the app's Imports page, which admins see; only people who can edit the table can download its original files. Times on a line show the day, short month and 24-hour time in the viewer's time zone, with the year when it isn't the current one. A removed table is one in the trash: when it is restored, its lines are no longer marked "table removed" and its Rows to fix come back with it.

#### Scenario: A table's import history
- **WHEN** I open the Imports tab of "Products"
- **THEN** each import shows its file, who imported it, when, its counts and its status

#### Scenario: Download the original file
- **WHEN** I can edit "Products" and choose "Download file" on an import's line
- **THEN** I get the file exactly as it was uploaded

#### Scenario: A viewer can't download the file
- **WHEN** Sam can only view "Products" and opens its Imports tab
- **THEN** he sees the history lines but no "Download file"

#### Scenario: Adding isn't enough to download
- **WHEN** Sam can add records to "Products" but not edit them
- **THEN** he sees no "Download file"

#### Scenario: The app's Imports page is for admins
- **WHEN** Sam, who isn't an admin, looks for the app's Imports page
- **THEN** it isn't offered to him

#### Scenario: An undone import in the history
- **WHEN** an import has been undone
- **THEN** its line says "Undone by Siraj, 1 Oct 10:42"

#### Scenario: A line from an earlier year
- **WHEN** an import was undone at 10:42 on 1 October 2025 and I look at it in 2026
- **THEN** its line says "Undone by Siraj, 1 Oct 2025 10:42"

#### Scenario: A removed table's imports
- **WHEN** "Suppliers" has been removed and I open the app's Imports page
- **THEN** its imports are still listed under the name "Suppliers", marked "table removed"

#### Scenario: A restored table's imports
- **WHEN** "Suppliers" is restored from the trash
- **THEN** its import lines are no longer marked "table removed", and its Rows to fix are back

### Requirement: Undo an import
The app MUST let the person who ran an import, the table's owner or an admin undo it at any time: an import that created a table sends the table, with its Rows to fix, to the trash; an import into an existing table removes the rows it added, including rows later added from its Rows to fix rows, and discards its open waiting rows; rows it updated and columns it added stay. The warning names who changed the rows since. An undo that would leave other rows linking to rows it removes, or to rows of a table it sends to the trash, is refused, naming them.

#### Scenario: Undo a new table
- **WHEN** I undo the import that created "Suppliers"
- **THEN** I see "This removes Suppliers and its 40 rows.", and after I confirm, the table is in the trash

#### Scenario: Others have edited the new table
- **WHEN** Sam changed 3 rows of "Suppliers" after the import and I undo it
- **THEN** the warning says "Sam changed 3 rows since.", and I can still confirm

#### Scenario: Two people edited the rows
- **WHEN** Sam and Asha changed 5 rows of "Suppliers" since the import
- **THEN** the warning says "Sam and Asha changed 5 rows since."

#### Scenario: Three or more people edited the rows
- **WHEN** Sam, Asha and Ravi changed 7 rows of "Suppliers" since the import
- **THEN** the warning says "Sam, Asha and 1 other changed 7 rows since."

#### Scenario: Undo added rows
- **WHEN** I undo an import that added 2 products and updated 8
- **THEN** the 2 are removed, and I see "8 rows were updated; undo can't restore their old values"

#### Scenario: Others have edited added rows
- **WHEN** Sam changed 1 of those 2 added products since
- **THEN** the warning says "Sam changed 1 of the 2 added rows since.", and I can still confirm

#### Scenario: Other rows link to added rows
- **WHEN** 3 rows of "Orders" link to products the import added, and I undo it
- **THEN** I see "3 rows of Orders link to rows this import added.", and nothing is undone

#### Scenario: Other rows link to a table the import created
- **WHEN** an import created "Products", 3 rows of "Orders" now link to its rows, and I undo that import
- **THEN** I see "3 rows of Orders link to rows this import added.", and "Products" stays where it is

#### Scenario: Rows from Rows to fix
- **WHEN** 1 row of the import was fixed and added later, and 2 are still waiting
- **THEN** the fixed one is removed with the others, and the 2 waiting rows are discarded with the reason "import undone"

#### Scenario: Columns the import added stay
- **WHEN** the import added the column Notes to "Products"
- **THEN** Notes stays after the undo

#### Scenario: The table's owner undoes it
- **WHEN** the table's owner opens the history line of an import Sam ran
- **THEN** Undo is offered

#### Scenario: An admin undoes it
- **WHEN** an admin opens the history line of an import Sam ran
- **THEN** Undo is offered

#### Scenario: Someone who can't undo
- **WHEN** Sam, who didn't run the import, doesn't own the table and isn't an admin, opens its history line
- **THEN** there is no Undo

### Requirement: Who can import
The app MUST let me import only what I could do by hand: create a table where I can create tables, add rows where I can add records, and update rows where I can edit records; a table I can edit but not add to is offered with "Update matching rows" only; adding a column needs the right to change the table's columns, and a new table needs the right to create tables in that module. Whoever creates a table owns it.

#### Scenario: View only
- **WHEN** Sam can view "Products" but not add or edit its records
- **THEN** "Products" is not offered as a destination for Sam

#### Scenario: Can't change columns
- **WHEN** Sam can add records to "Products" but not change its columns, and the file has a column Notes that Products lacks
- **THEN** "Add as a new column" isn't offered to Sam, and Notes can only be skipped

#### Scenario: Can't create tables
- **WHEN** Sam can't create tables in "Purchasing"
- **THEN** "A new table" isn't offered in "Purchasing"

#### Scenario: Edit but not add
- **WHEN** Sam can edit records in "Products" but not add them
- **THEN** Sam is offered only "Update matching rows"

#### Scenario: No right to edit
- **WHEN** Sam can add records to "Products" but not edit them
- **THEN** Sam is offered only "Add every row"

#### Scenario: I own the table I create
- **WHEN** I import into a new table "Suppliers"
- **THEN** I am its owner

### Requirement: Never lose or silently change a value
A value from the file MUST reach the table with the meaning it has in the file, or its row goes to Rows to fix holding that value and the reason.

#### Scenario: A value is never blanked
- **WHEN** "twelve" is in the Whole number column Rating on row 17
- **THEN** row 17 goes to Rows to fix holding "twelve", rather than being added with Rating blank
