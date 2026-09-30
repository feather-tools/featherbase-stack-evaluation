# Import from Excel or CSV

## Why

Business data already lives in spreadsheets. A person should be able to turn
a supplier list, a price list or an order book into a real table, or bring it
into one they already have, without retyping and without any value quietly
going missing or changing on the way in.

## What changes

- Upload an .xlsx, .xls or .csv file; choose the sheet and the header row.
- Import into a new table, whose columns and types are suggested from the file
  and can be changed, or into an existing table, adding rows, updating rows
  that match on the key column, or both.
- Rehearse before anything is written: counts, and every failing row by its
  spreadsheet row number with the reason.
- Import the good rows even when others fail; download the failed ones.
- Undo an import.
- One set of rules for reading values (numbers, dates, percentages, choices,
  links), shared later by paste, the form and export.

Leaves out, for later: pasting cells as an import, JSON or XML files, Google
Sheets links, scheduled or repeated imports, several sheets in one import,
child rows in the same file, attachments.

## Rules at a glance

- A value reaches the table exactly as it is in the file, or its row fails
  with the reason. Nothing is blanked, rounded or read another way.
- Nothing is written until I confirm the rehearsal.
- A suggested type is only a suggestion; I can change every one.
- Good rows are never held back by bad ones.
- Every import can be undone.

## Capabilities

### New capabilities
- `tables/import`: bringing rows from a file into a new or existing table.
- `tables/values`: how each column type reads a value from a file.

## Depends on

The table designer: modules, tables, columns, the column types, required,
unique and the key column. Import creates a new table through the same
choices.

## Files

- `research.md`: how Airtable, NocoDB, Baserow and Frappe import, what
  Featherbase does today, and the traps found when this was built.
- `data-model.md`: imports, their column choices, row changes and failed rows.
- `prototype.html`: the import steps, clickable.
