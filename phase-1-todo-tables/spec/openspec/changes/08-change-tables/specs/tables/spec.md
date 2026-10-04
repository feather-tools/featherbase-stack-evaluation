# Tables

## Purpose

Create a real table from Excel or on screen and work with it like a spreadsheet.

## ADDED Requirements

### Requirement: Add a column with a default
When I add an optional column the app MUST let me choose its default for new rows (none, a value, today or now, or the current user) and whether existing rows get that default or stay blank.

#### Scenario: New column filled for existing rows
- **WHEN** I add "Country" (Text) to Suppliers with default "India" and choose to fill existing rows
- **THEN** all 120 suppliers show "India", and a new supplier starts with "India"

#### Scenario: New column left blank for existing rows
- **WHEN** I add "Region" with default "South" and choose to leave existing rows blank
- **THEN** the 120 suppliers show blank Region, and a new supplier starts with "South"

### Requirement: Existing rows get a value for a required column
When I add a required column to a table that has rows, or make an existing column required while some rows are blank, the app MUST ask how those rows get a value — one value for every row, a copy from another column, or required from now on — and show how many rows are affected before applying.

#### Scenario: One value for every row
- **WHEN** I add required "Payment terms" (Single choice) to 120 suppliers and choose "30 days" for existing rows
- **THEN** all 120 suppliers have "30 days", and a new supplier can't be saved without a value

#### Scenario: Copy from another column
- **WHEN** I add required "Order date" (Date) to Orders and choose to copy from "Created on"
- **THEN** each order's Order date is the day it was created

#### Scenario: Required from now on
- **WHEN** I make "Phone" required while 12 suppliers have none and choose "required from now on"
- **THEN** the table shows "12 rows still need a Phone", I can't save a new or edited supplier without one, and when the last is filled the notice goes away

### Requirement: Change a default
Changing a column's default MUST apply only to new rows, and the app MUST offer to fill the column's currently blank rows with the new default, saying how many there are.

#### Scenario: Fill blanks with the new default
- **WHEN** I change Region's default to "North" and accept "Also fill the 37 blank rows"
- **THEN** those 37 show "North", and rows that already had a region are unchanged

### Requirement: Make a column unique
Making a column unique MUST first show any duplicate values grouped, with a way to see them in the grid, and apply only once there are none.

#### Scenario: Duplicates block uniqueness
- **WHEN** I make "GSTIN" unique and two suppliers share a GSTIN
- **THEN** I'm shown that pair and can open them in the grid; after I fix one, GSTIN becomes unique

### Requirement: Rename keeps everything working
Renaming a column or table MUST change its label everywhere in the app while every view, filter, sort, link and import mapping that uses it keeps working; its database and API name MUST change only through a separate "Rename in database and API" action that warns that outside users of the old name will break.

#### Scenario: Rename a filtered column
- **WHEN** my saved view filters on "Rating" and I rename it "Score"
- **THEN** the view still filters the same rows, now showing "Score", and the API still uses the old name

#### Scenario: Rename in database and API
- **WHEN** I choose "Rename in database and API" for Score and confirm the warning
- **THEN** the API and the database use the new name, and every value is still there

### Requirement: Change a type safely
Changing a column's type MUST apply safe widenings at once, and for any other change first rehearse it — how many values convert, which don't and why — ask the settings the conversion needs, keep values that don't convert, flagged, and offer to keep the original column hidden until I remove it.

#### Scenario: Widen without asking
- **WHEN** I change "Quantity" from Whole number to Number
- **THEN** it changes straight away and every value is the same

#### Scenario: Convert text to dates
- **WHEN** I change "Since" from Text to Date, choose day/month order, and 3 of 120 values aren't dates
- **THEN** before applying I see "117 convert, 3 don't" with those 3 listed; after applying, 117 are dates and the 3 remain, flagged

#### Scenario: Keep the original column
- **WHEN** I convert "Since" with "Keep the original column" ticked
- **THEN** a hidden "Since (original)" keeps the old text, which I can show, compare and remove later

### Requirement: Remove to a trash
Removing a column or table MUST first list what depends on it, put it in the table's trash rather than deleting it — hidden from grid, form and API, with its data kept and restorable — and offer "Delete permanently" there, naming how many values will be lost; the trash MUST clear items after 30 days.

#### Scenario: Remove and restore a column
- **WHEN** I remove "Fax", which a saved view sorts by, and later restore it from the trash
- **THEN** I was told about the view before removing; after restoring, Fax is back with every value

#### Scenario: Delete permanently
- **WHEN** I choose "Delete permanently" on Fax in the trash
- **THEN** I'm told "214 values will be deleted" and it's gone only after I confirm

#### Scenario: The display column
- **WHEN** I try to remove "Name", the display column
- **THEN** I'm asked to choose another display column first

### Requirement: Change choice options
The app MUST let me rename a choice option (every row using it follows), merge two options, and remove an option, asking what rows using it become — another option, blank, or kept and flagged — with their count.

#### Scenario: Merge two options
- **WHEN** I merge "Chennai " into "Chennai" in City
- **THEN** every row that had either shows "Chennai", and the option list has one Chennai

### Requirement: Rename, move and delete a table
The app MUST let me rename a table, move it to another module, and choose its display column; deleting a table MUST list the tables that link to it and put it in the trash.

#### Scenario: Move a table to another module
- **WHEN** I move "Suppliers" from "Purchasing" to "Vendors"
- **THEN** it appears under Vendors in the sidebar with all its rows, and links to it still work

### Requirement: Choose a key column
The app MUST let me choose one column as the table's key column — the value people use to identify a record, such as a code or an invoice number — which then MUST be required and unique, is offered first when matching an import to existing rows, and is used when I paste or type a value into a link to this table; choosing it first shows any blank or duplicate values to fix, as making a column required and unique does.

#### Scenario: Choose a key column
- **WHEN** I choose "Code" as the key column of Products and two products share a code
- **THEN** I'm shown the pair to fix first; once fixed, Code is the key column, and importing a price list into Products matches on Code without my choosing it

#### Scenario: Link by key
- **WHEN** I paste "P-104" into an order's Product cell
- **THEN** it links to the product whose Code is P-104

### Requirement: Design changes while I'm working
If a table's design changes while I have it open, a save that no longer fits the design MUST be refused with an explanation, the grid MUST pick up the new design, and my typed value MUST NOT be lost.

#### Scenario: Column retyped under me
- **WHEN** Sam changes "Rating" to Whole number while I'm typing "four" in a Rating cell and I press Enter
- **THEN** I'm told the table's design changed, the grid shows the new design, and "four" is kept in the cell, flagged
