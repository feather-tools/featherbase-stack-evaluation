# Tables from Excel or on screen

## Why

Every new kind of record so far meant hand-written tables, endpoints, forms
and lists. Let a business user create a real table — by uploading an Excel
file or designing it on screen — and immediately get a spreadsheet-like grid,
proper forms, filtering, sorting and comments, with no code. This is the
engine the product will be rebuilt on (change 10).

## What Changes

- Create a table three ways — empty grid, pasted header row, or Excel/CSV
  upload — all through one review screen (the table designer).
- Tables live in modules; each module is its own database schema, and each
  table is a real database table.
- Change a table later: add, rename, change type (rehearsed first) and remove
  columns, never losing data silently.
- An Excel-like grid: edit in place, keyboard, copy and paste ranges, undo,
  flagged bad values, conflicts shown.
- Filter, sort, hide columns and search, remembered per person.
- A side-panel form per record with the right control for each field, plus
  comments and history.
- Import into an existing table (add, or update matching rows) with a dry run
  and a download of failed rows; export any view to Excel.

## Data

- **Module:** name (unique). Each module is a database schema.
- **Table:** name (unique within its module), module, display column, columns
  in order. Every table also gets an id, created at/by and modified at/by
  (read-only).
- **Column:** name (unique within its table), type, required, unique,
  default, description, and type settings (choice options and colours;
  currency; link target table).
- **Types (v1):** Text, Long text, Number, Whole number, Currency, Percent,
  Yes/No, Date, Date & time, Single choice, Multiple choice, Email, Phone,
  URL, Link to another table, Attachment (form only).
- **Comment:** record, author, text, time. **History:** record, who, when,
  which values changed.
- **View settings:** per person per table — filters, sorts, hidden and
  ordered columns, column widths.

## Rules at a glance

- Never lose or silently change a value: bad cells stay visible and flagged;
  bad import rows are reported by spreadsheet row number and downloadable.
- Show the consequence before committing: type changes and imports are
  rehearsed with counts; anything destructive names what it destroys.
- Type inference is a suggestion the user can change, before and after.
- Types use business words ("Whole number", "Single choice"), never database
  words.
- Every table gets comments, history, id and audit columns without setup.

Later (not in this change): grouping, OR filters, saved shared views, kanban
and calendar views, fill handle, formulas, lookups, sub-tables, attachments in
the grid, realtime co-editing.

## Capabilities

### New Capabilities
- `tables`: Creating, importing, changing and working with tables.

### Modified Capabilities
- `technical`: Real tables per module, generated API, stale saves refused.

## Impact

Depends on `06-app-layout`. Tables appear in the app shell's sidebar under
their module. Nothing existing changes; change 10 moves the product onto it.
Research behind this change: `research.md` in this folder (ideas, not final
design). The clickable prototype the owner approved: `prototype.html`.
