# Research: import from Excel or CSV

## How other products import

| Product | What it does well | Where it falls short |
|---|---|---|
| **Airtable** (CSV Import extension) | A live preview beside the column mapping. Header row detected, with an override. Matching names mapped automatically. Optional update on one field. New, updated and unchanged counts before import. | A value the field can't accept is blanked silently. Limits: 25,000 rows, 5 MB. |
| **NocoDB** | CSV, Excel or JSON. A "first record is the header" toggle. Rename or exclude columns. Import into an existing table maps by name. | No type inference: every field starts as text. |
| **Baserow** | Paste cells as an import. Import into an existing table respects types. A 5-second Undo after the import. | A new table from a file is all text. Bad cells are blanked. Limit: 5,000 rows. |
| **Frappe** (Data Import) | Insert or update. A template with 5 sample records. Warnings by row and column before import. An import log. | One failing row blocks the whole import. The template intimidates business users. |

Sources:
- https://support.airtable.com/docs/csv-import-extension
- https://nocodb.com/docs/product-docs/tables/create-table-via-import
- https://baserow.io/user-docs/import-data-into-an-existing-table
- https://docs.frappe.io/erpnext/data-import

We take Airtable's mapping with counts, Frappe's warnings before anything is
saved (without its all-or-nothing rule) and Baserow's undo. We go further on
two points: real type suggestions that can be changed, and no value ever
blanked.

## Rows that don't fit: holding them until fixed

Most products leave you with a file of failed rows: Salesforce `error.csv`,
NetSuite (kept 30 days), Frappe "Export Errored Rows", Dynamics 365 CE's
Failures tab, Zoho Creator (status kept 24 hours), Dromo and OneSchema
(in-session only). HubSpot imports soft errors with the field blank and skips
the rest. No no-code tool we checked keeps rejected rows in the product.

Products that do hold them:

| Product | How |
|---|---|
| **Flatfile** (Spaces) | A persistent shared sheet of the imported rows, filtered to the invalid ones; invited people fix them in place. https://flatfile.com/product/collaboration/ |
| **Informatica Data Quality** | Bad records go to an exception list assigned to named people, who accept, reprocess or reject each. https://onlinehelp.informatica.com/analyst/961/en/exception-management-guide/GUID-92B5539E-B12D-4FF0-8BA0-6283815630A7.1.06.html |
| **Oracle Fusion, Dynamics 365 F&O** | Rows wait in a staging area with their errors until fixed and resubmitted. https://learn.microsoft.com/en-us/training/modules/work-data-management-finance-operations/7-export-import-copy-data |

Designs weighed: a list per import; flagging bad rows inside the real table
(bad data becomes live, and duplicate keys can't be held at all); one Needs
fixing list per table; a staging copy of every table (heavy for business
users). Chosen: one Needs fixing list per table, with each import's rows as a
filter of it. Fixed rows join the table only through a normal save.

## Suggesting an existing table

Rank tables by how many of the file's column names match theirs, plus how
close the table's name is to the file's name, using a fixed edit-distance
score such as Levenshtein, so the same file always gives the same suggestion.
Tables in the module the import started from rank higher.

## Later: link tables on import

A workbook often holds master sheets (products, customers) and a sheet that
refers to them (sales). The masters must be imported first so the sales rows
can link to them. Recommend that order whatever the sheet order, or at least
tell the user. Suggesting that a column is a link means searching every
table's key and display columns and choosing between tables that both match;
that design belongs with this later change.

## Traps found when this was built

Two independent builds of an earlier version were checked by hand and by
probes. Each trap became a case in the specs.

| Trap | Where it is now covered |
|---|---|
| Phone numbers suggested as Whole number and rewritten | Phone numbers as plain digits; Email, URL and Phone |
| A real Excel percent cell (12.5%, held as 0.125) imported as 0.125 | Percent |
| Text dates read in different orders within one column | Dates written as text |
| Codes like 00042 turned into 42 | Codes with leading zeros; Text |
| A 60,000-row sheet silently cut to 50,000 | A sheet over the limit |
| Milliseconds dropped when the format hid them; 09:15 read as 09:14:59 | Dates and times |
| Whole number text like 3.5 rounded to 4 | Reasons a value doesn't fit; Round all |
| A number too small for the database became 0 | Numbers and currency (held value, 15 digits) |
| Long text lost its leading and trailing spaces | Text |
| When every row failed, an empty table was created without saying so | No row fits a new table |
| Link text that looked like a number was read as a record id | Links |
| A preview gave back record ids while someone else was adding records | I cancel |
