# Data model: import

Uses the table designer's modules, tables and columns, and adds **decimal
places** (integer) to Number, Percent and Currency columns. Adds four tables.

## Import

One upload brought into one table. Kept forever as the audit trail.

| Field | Type | Notes |
|---|---|---|
| id | integer | |
| table | links to Tables | Blank once the table is removed |
| table name | text | The table's name at the time, so the line survives the table's removal |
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

What happened to one file column.

| Field | Type | Notes |
|---|---|---|
| import | links to Import | |
| position | integer | 1 for the file's first column |
| header | text | As read, or "Column 3" |
| column | links to Columns | Blank when skipped |
| added by this import | boolean | |
| date order | day/month or month/day | Only for dates written as text |
| kept as written | boolean | True when I chose to keep spaces, spellings or phone numbers as written |

## Added record

A record this import added, so undo can remove it. A row later added from
this import's Needs fixing list is recorded here too.

| Field | Type |
|---|---|
| import | links to Import |
| record | the record's id in the table |

## Row to fix

A row waiting in a table's Needs fixing list.

| Field | Type | Notes |
|---|---|---|
| table | links to Tables | |
| import | links to Import | |
| row number | integer | The spreadsheet row number |
| cells | each file column's value, as in the file | |
| problems | for each problem cell: the column and the reason | Rechecked after each edit |
| status | open, added or discarded | |
| record | links to the added record | Once added |
| assigned to | links to Users | |
| discarded reason | text | "import undone" when its import was undone |
| comments | as on records | |
