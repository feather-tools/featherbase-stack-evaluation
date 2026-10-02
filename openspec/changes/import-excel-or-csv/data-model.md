# Data model: import

Uses the table designer's modules, tables and columns, and adds **decimal
places** (integer) to Number, Percent and Currency columns. Adds four tables.

## Import

One upload brought into one table. Kept forever as the audit trail.

| Field | Type | Notes |
|---|---|---|
| id | integer | |
| table | links to Tables | Blank once the table is removed |
| destination | new table or existing table | |
| module | links to Modules | For a new table, where it is created |
| table name | text | The table's name at the time, or the intended name of a new table, so the line survives the table's removal |
| created table | boolean | True when this import made the table |
| original file | file | Exactly as uploaded |
| file name | text | |
| sheet | text | Blank for CSV |
| header row | integer | The spreadsheet row number; blank when the file has no header |
| mode | add every row, update matching rows, or update matching rows and add the rest | |
| match column | links to Columns | Blank when adding every row |
| automations off | boolean | True when an admin turned them off for this import |
| added, updated, unchanged, sent to fix | integer | |
| status | importing, done, interrupted or undone | |
| created by, created at | links to Users; timestamp with time zone | |
| undone by, undone at | links to Users; timestamp with time zone | Blank until undone |

Nothing is stored for a preview; an Import exists from the moment I press Import.

## Import column

What I chose for one file column, kept so "Run again" can repeat it.

| Field | Type | Notes |
|---|---|---|
| import | links to Import | |
| position | integer | 1 for the file's first column |
| header | text | As read, or "Column 3" |
| action | mapped, skipped or added | |
| column | links to Columns | The column it went into; blank when skipped, or until an added column exists |
| name, type | text | For an added or new-table column |
| required, unique, key | boolean | For an added or new-table column |
| link to | links to Tables | When the column is a link |
| decimal places, currency | integer; text | For Number, Percent and Currency |
| date order, time zone | day/month or month/day; text | For dates |
| phone country | text | For Phone |
| percent reading | percentages or fractions | For plain numbers into Percent |
| kept as written | spaces, spellings, links or phone numbers | The overrides I chose for this column |

## Added record

A record this import added, so undo can remove it. A row later added from
this import's Rows to fix is recorded here too.

| Field | Type |
|---|---|
| import | links to Import |
| record | the record's id in the table |

## Row to fix

A row waiting in a table's Rows to fix.

| Field | Type | Notes |
|---|---|---|
| table | links to Tables | |
| import | links to Import | |
| row number | integer | The spreadsheet row number |
| original cells | each file column's value, as in the file | Keyed by file column |
| current cells | the values after any edits | Keyed by table column; shown in the list and exported |
| action | add or update | What the row does once it fits |
| matched record | the record's id in the table | For an update; set again whenever the row is rechecked |
| problems | for each problem cell: the column and the reason | Rechecked after each edit |
| status | open, added, updated or discarded | |
| record | links to the record it added or updated | Once fixed |
| assigned to | links to Users | |
| discarded reason | text | "import undone" when its import was undone |
| comments | as on records | |
