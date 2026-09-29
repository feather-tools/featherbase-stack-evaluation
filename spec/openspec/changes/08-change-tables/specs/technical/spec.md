# Technical

## Purpose

Technical behaviour users feel but wouldn't think to ask for.

## ADDED Requirements

### Requirement: A design change applies whole or not at all
Each design change MUST change the data, the database constraints and the table's definition together, so that if any part fails nothing has changed (evidence: Featherbase #251, a partial table save silently deleted columns).

#### Scenario: A failed change leaves the table as it was
- **WHEN** a change to a required column fails partway, for example because a copied value doesn't fit
- **THEN** the table, its rows and its design are exactly as before, and I'm told why

### Requirement: The database and API follow the design
A rename in the database, a move to another module, a type change and a removal MUST happen to the real table itself — never as a new column or table beside the old data — and the published API document MUST show the change as soon as it's applied (evidence: Featherbase #250, a rename was treated as drop + add and orphaned the data).

#### Scenario: Look in the database after changes
- **WHEN** I rename Score in the database and API, and move Suppliers to "Vendors"
- **THEN** the database has the Vendors schema's suppliers table with a score column holding every value, and the API document lists it at once
