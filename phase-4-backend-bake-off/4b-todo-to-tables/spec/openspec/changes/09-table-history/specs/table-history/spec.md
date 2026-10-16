# Table history

## Purpose

See how every table's design changed, and undo a change made by mistake.

## ADDED Requirements

### Requirement: Every design change is recorded
Every design change to a table — creating it, an import that creates or adds columns, and every change from change 08 — MUST be recorded with who made it, when, what changed from and to, how many rows it affected, and what its rehearsal showed when it was confirmed.

#### Scenario: See a type change in the table's history
- **WHEN** I change Rating from Text to Whole number, 118 values convert and 2 are kept flagged
- **THEN** the table's Changes view shows my name, the time, "Rating: Text → Whole number", "118 converted, 2 kept flagged" at the top

#### Scenario: A table's whole story
- **WHEN** I open Changes for a table created from an import and then given two new columns
- **THEN** I see the import with its columns, then each added column, oldest to newest or newest first as I choose

### Requirement: History across tables
The app MUST show design changes for a module and for all tables, filterable by table, person and kind of change.

#### Scenario: What did Sam change this week
- **WHEN** I open the history for all tables and filter by Sam
- **THEN** I see only Sam's design changes, across every table, newest first

### Requirement: A record shows design changes that touched it
A record's history MUST include each design change that altered that record's values, such as a backfill that filled it or a conversion that flagged it.

#### Scenario: Why is this value flagged
- **WHEN** I open a supplier whose Rating "n/a" is flagged
- **THEN** its history shows "Rating changed Text → Whole number; 'n/a' kept flagged" with who and when

### Requirement: Undo a reversible change
The history MUST offer Undo on changes that can be put back exactly — renames, reorders, defaults, required or unique being switched on or off, option renames, removals still in the trash, table moves, and type changes made with "keep the original column" — record the undo as a new entry, and for other changes say why undo isn't possible.

#### Scenario: Undo a rename
- **WHEN** I undo "Rating renamed Score"
- **THEN** the column is called Rating again, and the history shows both the rename and its undo

#### Scenario: A change that can't be undone
- **WHEN** I look at "Fax deleted permanently" in the history
- **THEN** it has no Undo and says the values were deleted
