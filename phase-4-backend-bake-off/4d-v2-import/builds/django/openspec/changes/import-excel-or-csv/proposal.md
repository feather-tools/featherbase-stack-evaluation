# Import from Excel or CSV

## Why

Business data already lives in spreadsheets. A person should be able to turn
a supplier list, a price list or an order book into a real table, or bring it
into one they already have, without retyping and without any value quietly
going missing or changing on the way in. When some rows are wrong, fixing
them can take days and other people; they must wait safely until then.

## What changes

- Upload an .xlsx or .csv file (old-format .xls where the library reads it well); the sheet, header row, destination,
  column types and match column are chosen for me, shown, and changeable.
- Import into a new table or an existing one: add rows, update rows that
  match on the key column, or both.
- Preview the counts before anything is saved.
- Rows that don't fit wait in the table's Rows to fix, where people fix
  them one at a time or in groups, and fixed rows join the table.
- Every import stays in the history, with its original file, even after its
  table is removed. Imports can be undone.
- One set of rules for reading values, by type.

## Leaves out, for later

- **Link tables on import:** suggesting that a column links to another table,
  and importing several sheets that refer to each other. When a workbook holds
  master sheets (products, customers) and a sheet that refers to them (sales),
  recommend importing the masters first, whatever the sheet order, or at least
  say so.
- Keeping or showing a formula's text, not only its value.
- Formatted Long text (Markdown or rich text), as an option on Long text.
- CSV-specific handling (encodings, separators), until a real file needs it.
- Pasting cells as an import, JSON or XML, Google Sheets links, scheduled
  imports, attachments.

## Capabilities

### New capabilities
- `tables/spreadsheet-import`: bringing rows from a file into a new or existing table.
- `tables/reading-cell-values`: how each column type reads a cell from a file.
- `tables/rows-to-fix`: rows waiting to join a table until they are fixed.

## Depends on

- The table designer: modules, tables, columns, types, required, unique, the
  key column and the display column. This change adds decimal places to
  Number, Percent and Currency columns.
- The table's owner and each column's default.
- The trash, for undoing an import that created a table.
- Record versions and comments, as the grid uses them. Until the grid exists,
  a read-only record panel shows a record's values, history and comments.
- Permissions: per-table rights to view, add records, edit records, change
  columns and own; a per-module right to create tables; an app admin. Viewer,
  Editor, Owner and Admin are presets of these rights.
- Profile settings: time zone, date order and country, falling back to the
  browser's.
- Automations, when they exist: imported rows run them like typed rows.
