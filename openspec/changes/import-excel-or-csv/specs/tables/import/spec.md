# Import

## Purpose

Bring rows from an Excel or CSV file into a new or existing table, seeing what will happen to every row before anything is written.

## ADDED Requirements

### Requirement: Choose a file
The app MUST accept an .xlsx, .xls or .csv file and, when a workbook has several sheets, let me choose which one to import.

#### Scenario: A workbook with one sheet
- **WHEN** I upload "suppliers.xlsx", which has one sheet
- **THEN** its first rows are shown and I'm not asked to choose a sheet

#### Scenario: A CSV file
- **WHEN** I upload "suppliers.csv", saved from Excel as UTF-8
- **THEN** its first rows are shown, with the same columns and values as the .xlsx version

#### Scenario: Several sheets
- **WHEN** I upload a workbook with the sheets "Read me", "Suppliers" and a hidden sheet "Archive"
- **THEN** I'm asked to choose a sheet, none is chosen for me, and "Archive" is labelled hidden

#### Scenario: A CSV with another encoding or separator
- **WHEN** I upload a CSV saved as Windows-1252 with semicolons between values, whose first supplier is "Café Noir"
- **THEN** the columns are split at the semicolons and the name reads "Café Noir"

#### Scenario: A file that can't be read
- **WHEN** I upload "photo.jpg" or a password-protected workbook
- **THEN** I'm told the file can't be read and why, and nothing else happens

#### Scenario: A file over the limit
- **WHEN** I upload a sheet with 60,000 rows
- **THEN** I'm told before any other step that the limit is 50,000 rows per import; no rows are ever dropped without saying so

### Requirement: Find the header row
The app MUST find the header row itself, skipping title and blank rows above it, show the first 10 rows, and let me choose another row or say the file has no header.

#### Scenario: Header on row 1
- **WHEN** row 1 of the sheet holds "Supplier name, Code, City"
- **THEN** row 1 is the header and the rows below it are the data

#### Scenario: A title above the header
- **WHEN** row 1 holds "Supplier list 2026", row 2 is blank and row 3 holds "Supplier name, Code, City"
- **THEN** row 3 is taken as the header, and rows 1 and 2 are not imported

#### Scenario: I pick another row
- **WHEN** I click row 4 in the preview
- **THEN** the columns are read again with row 4 as the header, and rows 1 to 3 are not imported

#### Scenario: No header row
- **WHEN** I say the file has no header row
- **THEN** the columns are named "Column 1", "Column 2" and so on, and row 1 is imported as data

#### Scenario: Blank or repeated headers
- **WHEN** the header row reads "Name", blank, "Name"
- **THEN** the columns are named "Name", "Column 2" and "Name (2)", and I can rename them

### Requirement: Choose where the rows go
The app MUST let me import into a new table, named after the file and placed in a module I choose or create, or into an existing table, suggesting one whose name is close to the file's name.

#### Scenario: Into a new table
- **WHEN** I import "suppliers.xlsx" as a new table in the module "Purchasing"
- **THEN** the new table is named "Suppliers", and I can change the name

#### Scenario: Into an existing table
- **WHEN** I upload "products-price-list.xlsx" and a table "Products" exists
- **THEN** "Products" is suggested as the destination, and I can pick another table or a new one

#### Scenario: The name is taken
- **WHEN** I import as a new table named "Suppliers" and "Purchasing" already has a table "Suppliers"
- **THEN** I'm asked for another name, or to import into the existing "Suppliers"

### Requirement: Review the columns of a new table
For a new table, the app MUST suggest a type for each column, show three sample values and how many values don't fit that type, and let me rename, retype or skip any column and make it required, unique or the key column.

#### Scenario: Suggested types with samples
- **WHEN** a sheet of 40 suppliers has the columns Supplier name, Active ("Yes"/"No") and Joined (dates)
- **THEN** they are suggested as Text, Yes/No and Date, each with three sample values and "all 40 fit"

#### Scenario: Values that don't fit are counted
- **WHEN** the Rating column holds 38 whole numbers and "n/a" twice
- **THEN** Rating is suggested as Whole number with "2 of 40 don't fit", and I can see which rows they are

#### Scenario: I change a type
- **WHEN** I change Rating to Text
- **THEN** it shows "all 40 fit"

#### Scenario: I skip a column
- **WHEN** I skip the column "Notes"
- **THEN** the new table has no Notes column and nothing from it is imported

#### Scenario: Codes with leading zeros
- **WHEN** the Code column holds "00042", "00105" and "SUP-007"
- **THEN** it is suggested as Text, never as a number

#### Scenario: Phone numbers
- **WHEN** a column holds "+91 98000 40001" and "044-2345 6789"
- **THEN** it is suggested as Phone, never as a number

#### Scenario: A column with few distinct values
- **WHEN** the City column holds 6 different cities across 40 rows
- **THEN** it is suggested as Single choice with those 6 options

#### Scenario: A column that names records of another table
- **WHEN** the Supplier column of "orders.csv" holds names found in the table "Suppliers"
- **THEN** it is suggested as a link to Suppliers, and names that match no supplier are counted as not fitting

#### Scenario: Day or month first
- **WHEN** the Since column holds "03/04/2021" and "25/12/2020"
- **THEN** it is suggested as Date in day/month order, the order is shown and I can change it

#### Scenario: A key column with duplicates
- **WHEN** I make Code the key column and two rows share "SUP-007"
- **THEN** the second of those rows is counted as not fitting, because the key must be unique

### Requirement: Match the columns of an existing table
For an existing table, the app MUST match file columns to table columns by name and let me change a match, skip a file column, or add it as a new column.

#### Scenario: Columns match by name
- **WHEN** I import a file with the columns Code and Price into "Products", which has Code and Price
- **THEN** each is matched, with three sample values and how many don't fit the table column's type

#### Scenario: A file column with no match
- **WHEN** the file has a column "Notes" and "Products" doesn't
- **THEN** it is skipped unless I add it as a new column, with a suggested type

#### Scenario: A table column missing from the file
- **WHEN** "Products" has a City column and the file doesn't
- **THEN** added rows get City's default, and updated rows keep their City

### Requirement: Add or update rows
For an existing table, the app MUST let me add every row, update the rows that match on the key column or another unique column, or update the matches and add the rest; when updating, a blank cell leaves the stored value alone.

#### Scenario: Add new rows
- **WHEN** I import 10 new suppliers into "Suppliers" in Add mode
- **THEN** 10 rows are added and the existing rows are untouched

#### Scenario: Update rows that match the key column
- **WHEN** I import a price list into "Products", whose key column is Code
- **THEN** updating on Code is chosen for me, matching products get the new prices, and their other columns are unchanged

#### Scenario: Update the matches and add the rest
- **WHEN** the price list has 8 codes that exist and 2 that don't, and I choose update and add
- **THEN** 8 products are updated and 2 are added

#### Scenario: A blank cell keeps the value
- **WHEN** a row updating "SUP-040" has a blank Discount
- **THEN** SUP-040 keeps its Discount

#### Scenario: Keys that don't match
- **WHEN** I update on Code and a row's Code is "P-900", which no product has
- **THEN** that row is reported as not matching and nothing is added for it

#### Scenario: The same key twice in the file
- **WHEN** "P-101" appears in rows 3 and 9 of the file
- **THEN** row 9 fails with "same Code as row 3"

#### Scenario: A large update
- **WHEN** an import would update more than 1,000 rows
- **THEN** I confirm by typing the number of rows to be updated

### Requirement: Rehearse the import
Before anything is written, the app MUST show how many rows will be added, updated, left unchanged and fail, list each failing row by its spreadsheet row number with the reason, and let me correct a failing cell there.

#### Scenario: Everything fits
- **WHEN** I rehearse importing 40 suppliers that all fit
- **THEN** I see "40 will be added, 0 will fail"

#### Scenario: Failing rows with reasons
- **WHEN** row 17 of the sheet has "n/a" in the Whole number column Rating
- **THEN** the rehearsal lists "Row 17: Rating, “n/a” isn't a whole number"

#### Scenario: I correct a failing cell
- **WHEN** I change row 17's Rating to 3 in the rehearsal
- **THEN** row 17 now counts as added, and the file itself is unchanged

#### Scenario: Every row fails
- **WHEN** every row of a new table's file fails
- **THEN** I'm told no rows would be imported, and no table is made unless I confirm an empty one

#### Scenario: I cancel
- **WHEN** I cancel after the rehearsal
- **THEN** no table, column, module or row has been created or changed, and no record ids have been used up

### Requirement: Import the rows
The app MUST import every good row even when others fail, show progress while it runs, and finish with a summary, a way to open the table, and a download of the failed rows.

#### Scenario: The new table opens with every row
- **WHEN** I import 40 suppliers that all fit
- **THEN** the summary says 40 added, and "Open table" shows the 40 rows in their columns

#### Scenario: Good rows import when others fail
- **WHEN** 38 rows fit and 2 fail
- **THEN** the 38 are imported and the summary says 2 failed

#### Scenario: Download the failed rows
- **WHEN** I download the failed rows of an .xlsx import
- **THEN** I get an .xlsx with the failed rows' cells exactly as they were in my file, plus a Row column with the spreadsheet row number and a Reason column

#### Scenario: A large file
- **WHEN** I import 50,000 rows
- **THEN** progress is shown while it runs and all 50,000 are imported

#### Scenario: An interrupted import
- **WHEN** the connection drops halfway through an import
- **THEN** either every good row is in the table or none is, and the table's import history says which

### Requirement: Undo an import
The app MUST let me undo an import from its summary or from the table's import history, returning the table to how it was before, except for rows changed since the import, which are kept and listed.

#### Scenario: Undo a new table
- **WHEN** I undo the import that created "Suppliers"
- **THEN** the table and its rows are gone

#### Scenario: Undo an update
- **WHEN** I undo an import that updated 8 products and added 2
- **THEN** the 8 get their previous prices back and the 2 are removed

#### Scenario: A row changed since the import
- **WHEN** Sam changed product P-104 after the import and I undo it
- **THEN** P-104 keeps Sam's change, and the undo lists it as not undone

### Requirement: Never lose or silently change a value
A value from the file MUST reach the table exactly as it is in the file, or its row MUST fail with the reason and appear in the failed-rows download; no value is blanked, rounded or read another way.

#### Scenario: A value the column can't hold is never blanked
- **WHEN** "twelve" is in the Whole number column Rating
- **THEN** its row fails with the reason, rather than being imported with Rating blank

#### Scenario: A value is never rounded to fit
- **WHEN** 3.5 is in the Whole number column Rating
- **THEN** its row fails with the reason, rather than being imported as 4

#### Scenario: A date is never read the other way
- **WHEN** "12/25/2020" is in a Date column in day/month order
- **THEN** its row fails with the reason, rather than being read as a date in month/day order
