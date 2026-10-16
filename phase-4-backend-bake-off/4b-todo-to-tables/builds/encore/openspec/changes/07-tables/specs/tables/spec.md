# Tables

## Purpose

Create a real table from Excel or on screen and work with it like a spreadsheet.

## ADDED Requirements

### Requirement: One designer, three ways in
The app MUST let me start a new table from an empty grid, from a pasted header row, or from an Excel or CSV file, and review it on one screen: name it, choose or create its module, and set each column's name, type, required, unique and default, and order.

#### Scenario: Design a table on screen
- **WHEN** I create "Suppliers" in module "Purchasing" with columns Name (Text, required), Rating (Whole number) and Active (Yes/No)
- **THEN** "Suppliers" appears under "Purchasing" in the sidebar with those columns, ready for rows

### Requirement: Import from Excel
The app MUST let me upload an .xlsx, .xls or .csv file, choose the sheet and the header row, see each column's suggested type with sample values and how many values don't fit, change any suggestion, run a dry run, and then import. Good rows are imported even when others fail; failed rows are listed by spreadsheet row number with the reason and can be downloaded.

#### Scenario: Import a supplier list
- **WHEN** I upload a sheet whose third column holds "Yes"/"No" and whose fifth has a few non-numbers
- **THEN** the third is suggested as Yes/No, the fifth as Number with "3 of 120 values don't fit", and after import the 117 good rows are in the table and I can download the 3 failed ones

### Requirement: Import into an existing table
The app MUST let me import a file into an existing table, mapping file columns to its columns (or adding or skipping them), choosing to add rows or update rows that match on a column; blank cells leave existing values alone.

#### Scenario: Update prices
- **WHEN** I import a price list into "Products", matching on "Code"
- **THEN** matching products get the new prices, other columns are unchanged, and unmatched rows are reported

### Requirement: Change a table without losing data
The app MUST let me add, rename, reorder, retype and remove columns. Renaming keeps the data. Retyping first shows how many values will convert and which won't, and never discards a value without my confirmation. Removing a column names what will be lost.

#### Scenario: Change a column's type
- **WHEN** I change "Rating" from Text to Whole number and 2 values are "n/a"
- **THEN** I'm shown that 2 values won't convert, which they are, and I can cancel or keep them flagged

### Requirement: Edit like a spreadsheet
The grid MUST let me edit cells in place with the right editor for each type, move with arrow keys, Tab and Enter, start typing to replace, Escape to cancel, copy and paste ranges to and from Excel, undo my own recent edits, and add rows at the bottom. A pasted or typed value that doesn't fit the column stays visible and flagged, never dropped.

#### Scenario: Paste from Excel
- **WHEN** I copy a 3×4 range from Excel and paste it at a cell
- **THEN** the values fill those cells, a value that doesn't fit is flagged in place, and if the paste runs past the last row I'm asked whether to add rows

#### Scenario: Undo
- **WHEN** I change a cell and press undo
- **THEN** the old value is back and saved

### Requirement: Saves never overwrite someone else's change
Each cell edit MUST be saved as I go; if someone else changed that record since I loaded it, my save is refused and the conflict is shown on the cell with both values.

#### Scenario: Two people edit one record
- **WHEN** Sam changes a supplier's rating and then I change the same record's rating from the old value
- **THEN** I see Sam's value next to mine and choose which to keep

### Requirement: Filter, sort, hide and search
The grid MUST let me filter (conditions suited to each type, all of which must match), sort by several columns, hide and reorder columns, resize them, and search; it shows the row count, and remembers my arrangement for that table.

#### Scenario: Arrange a table
- **WHEN** I filter "Active is Yes", sort by Rating then Name, and hide "Phone"
- **THEN** the grid shows only active suppliers in that order without Phone, and it's the same when I come back

### Requirement: A form for every record
Opening a row MUST show a side-panel form with the right control for every column, inline errors, and the record's comments and history; the same form creates new records.

#### Scenario: Comment on a record
- **WHEN** I open a supplier and add the comment "Called about delays"
- **THEN** it shows with my name and the time, next to the record's history

### Requirement: Export
The app MUST export the current view — with its filters, sort and visible columns — to .xlsx or .csv.

#### Scenario: Export active suppliers
- **WHEN** I export the filtered view
- **THEN** the file holds exactly the rows and columns I see, values formatted by type
