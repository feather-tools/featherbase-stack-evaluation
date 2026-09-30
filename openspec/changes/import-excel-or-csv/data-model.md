# Data model: import

Uses the table designer's **modules, tables and columns** (with each column's
type, required, unique, default, and the table's key and display columns).
Adds four things.

## Import

One upload brought into one table. Kept after it finishes, for the import
history and for undo.

| Field | Type | Notes |
|---|---|---|
| id | integer | |
| table | links to Tables | The destination; for a new table, the table it created |
| created table | boolean | True when this import made the table |
| file name | text | As uploaded |
| file format | xlsx, xls or csv | |
| sheet | text | Blank for CSV |
| header row | integer | The spreadsheet row number; blank when the file has no header |
| mode | add, update, or update and add | |
| match column | links to Columns | The key column or another unique column; blank in add mode |
| added, updated, unchanged, failed | integer | Counts from the finished import |
| status | rehearsed, importing, done, interrupted or undone | |
| created by, created at | links to Users; timestamp with time zone | |
| undone by, undone at | links to Users; timestamp with time zone | Blank until undone |

## Import column

What happened to one file column.

| Field | Type | Notes |
|---|---|---|
| import | links to Import | |
| position | integer | 1 for the file's first column |
| header | text | As read from the header row, or "Column 3" |
| column | links to Columns | Where the values went; blank when skipped |
| added by this import | boolean | True when the import created the column |
| date order | day/month or month/day | Only for Date and Date & time columns |

## Row change

One record the import added or updated, so the import can be undone.

| Field | Type | Notes |
|---|---|---|
| import | links to Import | |
| record | the record's id in the table | |
| action | added or updated | |
| values before | the changed columns and their previous values | Only for updated records |
| record version | integer | The record's version right after the import; a later version means someone changed it since |

## Failed row

A file row that was not imported.

| Field | Type | Notes |
|---|---|---|
| import | links to Import | |
| row number | integer | The spreadsheet row number |
| cells | the row's cells, as text exactly as in the file | Used for the failed-rows download |
| reason | text | For example: Rating, "n/a" isn't a whole number |

## Limits

- 50,000 data rows per import.
- Updating more than 1,000 rows needs the number typed to confirm.
