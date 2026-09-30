# Research: import from Excel or CSV

## How other products import

| Product | What it does well | Where it falls short |
|---|---|---|
| **Airtable** (CSV Import extension) | A live preview of the resulting records beside the column mapping. Header row detected, with an override. Columns with matching names are mapped automatically. Optional update on one match field. A summary of new, updated and unchanged counts before import. | A value the field can't accept is blanked silently, and nothing lists what was lost. Limits: 25,000 rows, 5 MB. |
| **NocoDB** | CSV, Excel or JSON up to 5 MB. A "use first record as header" toggle. Rename or exclude columns and sheets. Import into an existing table maps by name; an unmatched column can become a new field. Merge on one field. | No type inference: every field is created as text and fixed afterwards. |
| **Baserow** | Cells pasted from a spreadsheet can be imported. Import into an existing table respects field types and matches choice options. Append, or update by a unique field. A 5-second Undo after the import. | A new table from a file is all text. Bad cells are blanked. Limit: 5,000 rows. |
| **Frappe** (Data Import) | Insert or update by id. A template with required fields starred, and 5 sample records showing the expected format. Warnings by row and column before import. An import log. | One failing row blocks the whole import (v13). The template and dotted field names intimidate business users. |

Sources:
- Airtable CSV Import extension: https://support.airtable.com/docs/csv-import-extension
- NocoDB, create a table via import: https://nocodb.com/docs/product-docs/tables/create-table-via-import
- Baserow, import into an existing table: https://baserow.io/user-docs/import-data-into-an-existing-table
- Frappe Data Import: https://docs.frappe.io/erpnext/data-import

**What we take:** Airtable's mapping with a live preview; Frappe's row and
column warnings before anything is written, without its all-or-nothing rule;
Baserow's undo.

**Where we go further than all four:** real type suggestions that can be
changed, and no value ever blanked. A value that doesn't fit fails its row,
with the reason, and the row can be downloaded.

## Featherbase today

Keep:
- The explicit sheet choice.
- The dry run.
- Errors reported by spreadsheet row number.
- Updating on a remembered key.
- A typed-back count for large updates.
- Undoing an import.
- Codes with leading zeros kept as text.

Missing today:
- No Choice, Currency, Email or link suggestions.
- Links between tables are not recognised on import (issue #172).

## The import steps

1. **Drop the file.** Accept xlsx, xls and csv. Detect a CSV's encoding and
   separator.
2. **Choose the sheet,** only when there are several. None is preselected;
   hidden sheets are labelled.
3. **Choose the header row.** Found by skipping title and blank rows; the
   first 10 rows are shown, and clicking another row makes it the header.
4. **Choose where the rows go:** a new table (named from the file, in a chosen
   module) or an existing one (a close name is suggested).
5. **Review the columns.** Each shows a type, 3 sample values and "N of M
   don't fit".
   - Few distinct values suggest a choice.
   - Codes with leading zeros stay text.
   - Values matching another table's records suggest a link.
6. **Choose the mode** for an existing table: add, update on a matching
   column, or both. A blank cell keeps the stored value.
7. **Rehearse.** Show counts to add, update, leave unchanged and fail. List
   the failing rows by row number with the reason, and allow correcting a
   cell there.
8. **Import.** Show progress. Bad rows don't stop good ones. The finish screen
   offers "Open table" and "Download failed rows". A large update needs its
   count typed back.

## Traps found when this was built

Two independent builds of an earlier version of this feature were checked by
hand and by probes. Each trap below became a scenario.

| Trap | Scenario that prevents it |
|---|---|
| Phone numbers suggested as Whole number and rewritten | Phone numbers; A phone number stays as written |
| A real Excel percent cell (12.5%, stored as 0.125) imported as 0.125 | A percent cell |
| Text dates read in different orders within one column (12/25 and 12/02) | Day or month first; A date that doesn't fit the order |
| Codes like 00042 turned into 42 | Codes with leading zeros; Leading zeros stay |
| A 60,000-row sheet silently cut to 50,000, and the rehearsal said "0 fail" | A file over the limit |
| Milliseconds dropped when the cell's format hid them; 09:15 read as 09:14:59 | Milliseconds are kept; A time shown to the minute |
| Whole number text like 3.5 rounded to 4 | A decimal in a Whole number column; A value is never rounded to fit |
| A number too small for the database became 0 | A number too small to hold |
| Long text lost its leading and trailing spaces | Spaces are kept |
| A CR in text broke the CSV export and slipped past the formula guard | Line breaks |
| A NUL character in a file caused a server error | An invisible control character |
| A choice option containing a comma didn't survive a round trip | An option with a comma |
| When every row failed, an empty table was still created | Every row fails |
| Link text that looked like a number was read as a record id | A number is not an id |
| A rehearsal handed back record ids while someone else was adding records, so ids were reused | I cancel (a rehearsal changes nothing, ids included) |
