# Research brief: "Tables from Excel or on screen" (CRUD generator UX)

2026-09-29. Input to change 07 (D67). Audience: the coordinator writing the
spec and prototypes.

**Sources.** Section 1 was read from the Featherbase code, specs and GitHub
issues on 2026-09-29, and file paths are given. Section 2 was checked the
same day against primary product docs using WebFetch, and the URLs are
given. Items marked *(unverified)* could not be confirmed there.

---

## 1. Featherbase today: what to keep, improve or drop

### How it works

- **Table metadata.** A `table_def` row holds name, label, `module`,
  `kind` (table / sub_table / settings), `id_pattern`, `title_column`, the
  default sort, `track_changes` and `is_submittable`. It owns ordered
  `column_def` rows (`apps/server/src/meta.ts`). A user table's physical
  Postgres table lives in schema `physical_schema`, which is set to
  `owner_app` (`table-engine.ts:520`). **`module` is only a label for
  grouping; it is not a schema.** Change 07's "module = schema" is new.
- **Column options.** `column_name`, `label`, `column_type`, `reqd`,
  `unique`, `default_value`, `read_only`, `hidden`, `in_list_view`, `tier`
  (basic/restricted, which drives column-level permission),
  `reference_table`, `choices` (one per line) and `row_table` (for
  sub-tables).
- **17 column types** (`COLUMN_TYPE_VALUES`, `table-engine.ts` `PG_TYPES`):

  | Type | Postgres type |
  |---|---|
  | Data | varchar(140) |
  | Int | bigint |
  | Float | double |
  | Currency | numeric(21,9) |
  | Check | boolean |
  | Choice | text + a zod enum |
  | Date | date |
  | Datetime | timestamptz |
  | Text | text |
  | Long Text | text |
  | Reference | varchar(140) |
  | Attach | text |
  | Attach Image | text |
  | JSON | jsonb |
  | Sub-table | no column |
  | Section Break | no column (layout only) |
  | Column Break | no column (layout only) |

  There is no Email, Phone, URL, Percent, Rating, Multi-choice, Duration,
  User, Formula, Lookup or Rollup.
- **Validation.** One zod schema is generated per table
  (`packages/shared/src/schema.ts`) and used by both server and form.
- **List view** (`ListView.tsx`, spec `list-view`):
  - pagination with a total count;
  - click a header to sort;
  - stacked filters plus quick filters;
  - hidden columns and sort remembered per user;
  - bulk "set field X to Y" and bulk delete;
  - sub-table rows expand in place;
  - Kanban, Calendar and Gantt modes;
  - saved views that are private or shared.

  There is **no inline cell editing**. Grouping and CSV export exist only in
  the separate Report view.
- **Form view** (`FormView.tsx`):
  - native controls: `<select>` for Choice, `type=date`,
    `datetime-local`, `number`, textarea, and a picker for Reference;
  - required and invalid fields flagged inline;
  - optimistic-lock conflict ("a save that arrives too late is refused");
  - live updates when someone else changes the row;
  - attachments;
  - Peek to preview a linked row;
  - comments with @mentions and a single ordered history timeline;
  - assignments and tags.
- **Row ids** (`naming-and-numbering`): one of a series with a prefix (with
  a preview such as EMP-001), a random id, an id typed by the user, or an id
  taken from a column. Series numbers are never reused.
- **Import** (`spreadsheet-import`, `ImportWizard.tsx`, about 2,600
  lines). This is the strongest part:
  - sheets are picked explicitly, and hidden sheets are named as hidden;
  - sheets of the same shape can be merged into one table;
  - columns are auto-paired to the target table;
  - the destination table is suggested by name;
  - upsert on a remembered matching column;
  - blank cells keep the existing value by default;
  - large updates need the row count typed back;
  - bad rows do not stop the others, and they are reported by the row
    number the user sees in their own spreadsheet;
  - a dry run ("check before committing");
  - the session survives a reload;
  - import history with undo (`import-history-and-undo`).
- **On-screen builder** (`TableBuilder.tsx`, `ColumnEditor.tsx`,
  `PasteColumns.tsx`): add columns one by one, or paste a header line and
  sample rows to infer types, or drop a file to create the table and import
  it in one step.
- **Type inference** (`inferColumnType` in `shared/src/import.ts`): Check,
  Int, Float, Date, Datetime, Text or Data. Codes with leading zeros and
  unsafe long integers are kept as text (fixes #111 and #112). It **never
  infers Choice, Currency, Email or Reference.**

### Known weaknesses (open issues)

- **#259:** grid and datasheet inline editing was prototyped (#187) and
  thrown away because it lost data:
  - it re-fetched the row before saving, which defeated optimistic locking;
  - it lost the edit when a cell editor unmounted;
  - it had save-ordering races;
  - it ignored which rows are editable;
  - it used a text input for every type;
  - it had no keyboard or accessibility contract.

  Six owner decisions are still open.
- **#253:** a column's type cannot be changed (the server answers 417). An
  inferred type that is wrong is therefore permanent unless the table is
  rebuilt.
- **#250 and #251:** a rename sent through the generic PUT is treated as
  drop + add and orphans the data. A partial payload silently deletes the
  columns it leaves out.
- **#254 and #255:** a table cannot be renamed, and a table cannot be moved
  to another module from the UI.
- **#249:** the lifecycle map. The server is ahead of the UI; reorder and
  drop column had no UI until #209.
- **#332 and #327:** bulk edit stops at the first failing row and leaves a
  partial change, and bulk delete has no confirmation.
- **#172:** foreign keys are not inferred on import.
- **#280:** there is no composite unique constraint.
- **#342 and #341:** comments are readable without access to the row, and
  restricted columns are not hidden on sub-table rows.
- The UI uses the `.fc-*` classes and native inputs. There is no component
  library, so the look is dense, Frappe-style and admin-flavoured, not
  something a business user would find inviting.

### Keep, improve or drop

| | Items |
|---|---|
| **Keep the idea** | Metadata-derived table, API, form and permissions. Every write goes through one server lifecycle with an optimistic-lock revision. The import guarantees: explicit sheet choice, dry run, error rows reported by their spreadsheet row number, upsert with a remembered key, a typed-back count for large updates, import undo. Id series with a live preview. Comments + @mentions + one merged history timeline. Peek for a linked row. Saved views. Column-level restriction. Leading-zero inference fix. |
| **Improve** | Inline grid editing, designed from the #259 lessons. Type change with a rehearsal (safe widenings go through directly; narrowing reports the rows that would fail). Rename as an explicit operation (label vs machine name). Richer inference: Choice from low cardinality, Currency, Email/URL/Phone, Reference by value overlap. Filter, sort and group all in the grid. Export from the grid. Bulk actions that are atomic and confirmed. Type-specific editors instead of native inputs. Module move and table rename in the UI. |
| **Drop** | Frappe vocabulary in the UI (Data, Check, Int, Float, "Section Break"). Name types by what the user means: Text, Number, Yes/No. A full-replacement table PUT, replaced by explicit add, rename, retype and drop operations. A separate "Report view" just to group or export. Layout pseudo-columns in the column list (form layout becomes its own concern). Sub-tables in v1. |

---

## 2. Best-in-class patterns

### Excel import

- **Airtable** (CSV Import extension,
  https://support.airtable.com/docs/csv-import-extension).
  - **Preview:** a live sample of the resulting records sits beside the
    mapping panel.
  - **Header row:** detected automatically, with an override.
  - **Mapping:** columns whose names match are mapped automatically, and a
    dropdown sets the rest.
  - **Upsert:** optional, on one match field.
  - **Before import:** a summary of new, updated and unchanged counts.
  - **Limits:** 25,000 rows and 5 MB.
  - **Pitfall:** a value the field can't accept is **blanked silently**, and
    nothing lists what was lost.
- **NocoDB** (https://nocodb.com/docs/product-docs/tables/create-table-via-import).
  - Upload a CSV, Excel or JSON file up to 5 MB.
  - A "use first record as header" toggle.
  - Rename or exclude columns and sheets.
  - **Pitfall:** there is no type inference. Every field is created as
    single-line text and fixed afterwards.
  - Import into an existing table auto-maps by name, and an unmatched column
    can become a new text field. Merge uses one match field.
- **Baserow** (https://baserow.io/user-docs/import-data-into-an-existing-table).
  - Sources: CSV, JSON or XML, or **cells pasted** from a spreadsheet.
  - A new table from a file is all text.
  - An import into an existing table respects the field types and matches
    select options.
  - Modes: append or update by a unique field.
  - Limit: 5,000 rows.
  - Bad cells are blanked.
  - **Standout:** a 5-second Undo button after the import finishes.
- **Frappe Data Import** (https://docs.frappe.io/erpnext/data-import).
  - Insert or update by ID.
  - A downloadable template with required fields starred, and an export of
    5 sample records to show the expected format.
  - A "map columns" step.
  - **Warnings listed by row and column before import.** In v13, one failing
    row blocks the whole import.
  - An import log. Child rows can be imported in the same file.
  - The template and dotted field names intimidate business users.
- **Take:**
  - Airtable's side-by-side mapping with live preview.
  - Frappe's row and column errors shown before commit, but never
    all-or-nothing.
  - Baserow's undo and paste-as-import.
  - **Beat all four on two points:**
    - Real type inference with an override.
    - Never blank a bad value silently. Keep the value, flag it, and offer
      the failed rows as a download.

### On-screen designer

- **Airtable** has about 28 field types
  (https://support.airtable.com/articles/4808831313).
  - "Required" applies only on forms.
  - Changing a type converts values as best it can, and some changes wipe
    data (https://support.airtable.com/docs/field-type-overview).
- **NocoDB** fields (https://nocodb.com/docs/product-docs/fields):
  - text, email, phone, URL, number, decimal, percent, currency, date, time,
    datetime, duration, single and multi select, links, lookup, rollup,
    attachment, JSON, checkbox, rating, formula and more;
  - dynamic defaults ("now", "current user");
  - a description shown as a tooltip;
  - Unique only on paid plans, and only when the existing data is already
    unique.
- **Baserow** (https://baserow.io/user-docs/field-customization,
  .../field-value-constraints).
  - A type change keeps compatible data and drops the rest. The docs advise
    pressing Ctrl+Z immediately afterwards.
  - Enabling "unique" on a column with duplicates fails and **lists the
    duplicates**.
  - A required constraint is "under development".
- **Frappe Customize Form**
  (https://docs.frappe.io/framework/user/en/basics/doctypes/customize).
  - Changes are stored as override records (Property Setter, Custom Field).
  - It is a long table of field rows with many settings per row: powerful,
    but the anti-pattern for business users.
  - Its rules for changing a type or reordering by drag are *(unverified)*.
- **The common pattern** (Airtable, Baserow, NocoDB):
  - The table starts as a grid.
  - "+" at the right edge opens a searchable field picker with icons.
  - Name, type and options sit in one popover.
  - Headers are dragged to reorder.
  - The header menu has edit, duplicate, insert, sort, filter, hide and
    delete.
- **Beat them:**
  - Preview a type change ("N values won't convert"), with an undo.
  - Enforce required and unique on the server, not only on forms.

### Grid editing

**Airtable's keyboard model**
(https://support.airtable.com/docs/airtable-keyboard-shortcuts):

| Keys | Action |
|---|---|
| Arrows | Move |
| Shift+arrows | Select a range |
| Cmd+arrow | Jump to the edge |
| Enter / F2 | Edit, keeping the value |
| Typing | Overwrite the cell |
| Tab | Move to the next cell |
| Esc | Cancel |
| **Space** | Open the record |
| Shift+Enter | Insert a row below |
| Cmd+C / X / V | Copy / cut / paste |
| Cmd+D | Fill down |
| Cmd+Z | Undo |
| Cmd+/ | List all shortcuts |

- Pasting past the last row asks **"Expand the table?"** before it adds
  rows.
- Pasting into a link field matches each value by the primary field, or
  creates the record.
- Editors per type (the common pattern):
  - text: inline;
  - long text: an overlay textarea;
  - date: a calendar popover that also accepts a typed date;
  - select: a searchable pill dropdown with "create option";
  - checkbox: toggled with Space;
  - link: a record picker;
  - attachment: a drop zone.

### Views, filters and activity

- **Airtable views** (https://support.airtable.com/articles/5189551686,
  .../9290731839, .../7361540623):
  - Views are collaborative, personal, or locked.
  - Filters are condition groups (AND/OR) with operators that depend on the
    type.
  - Groups nest and collapse.
  - Sorts, groups and filters can be copied between views.
- **Airtable record activity** (https://support.airtable.com/articles/3516802427):
  the expanded record has an activity panel with a dropdown for All,
  Comments and Revision history. Featherbase already merges comments and
  history into one timeline. Keep that.

### React grid libraries

| Library | Licence | Fit |
|---|---|---|
| **Glide Data Grid** (https://docs.grid.glideapps.com/api/dataeditor/editing) | MIT, canvas, React 16–19 | **Most Excel-like for free.** It has range selection and copy/paste (`onPaste` splits tabs and newlines, and `coercePasteValue` converts values), a fill handle (`onFillPattern`), `validateCell` to reject or coerce, a trailing add-row line (`onRowAppended`), and scales to millions of rows. **You build yourself:** undo (none found), paste that adds rows, filter/sort/group UI, and theming (a theme object, not Tailwind classes). Accessibility on canvas needs care. |
| **AG Grid** (https://www.ag-grid.com/react-data-grid/community-vs-enterprise/) | Community MIT, Enterprise paid | Community has editing, the text and select editors, undo/redo, and CSV export. **Range selection, clipboard, fill handle, row grouping, set filter, rich select and Excel export are all Enterprise.** Undo is cleared by any sort or filter. It has its own theming. **Not enough without Enterprise.** |
| **RevoGrid** (https://rv-grid.com/pro/) | MIT core, paid Pro | A web component with a React wrapper. Range selection, editing, filtering and virtualisation are free. Undo/redo, advanced validation and xlsx are Pro. The free/Pro split is *(unverified against the pricing page)*. |
| **TanStack Table** (https://tanstack.com/table) | MIT | Headless state for sort, filter, group, ordering, visibility and sizing. Perfect with shadcn (its DataTable is built on it). **Every** editor, the keyboard model, range selection, clipboard, undo and virtualisation is yours to build, and the #187 bugs lived exactly there. |

**Suggestion.** Use Glide Data Grid for the grid body. Use shadcn/ui for all
the chrome and for the overlay editors, and TanStack Table's state logic for
filter, sort and hide where it helps. Build a one-day prototype of Glide
against TanStack + custom editors before committing.

## 3. Recommendation

### v1 in scope

1. **Create a table** in one of three ways: an empty grid, a pasted header
   line with sample rows, or an Excel/CSV upload. Every path goes through
   **one review screen**, the "table designer":
   - rename columns;
   - change type;
   - set required, unique and default;
   - reorder columns;
   - choose a module;
   - choose the row id.
2. **A module maps to a Postgres schema.** Pick an existing module or create
   one inline.
3. **Real tables through explicit operations.** Tables are real Postgres
   tables. Changes are explicit operations: add, rename, retype (with a
   rehearsal) and drop a column, each with a confirmation that names what
   will be lost.
4. **Grid view.**
   - Inline editing, the keyboard model above, and range copy/paste to and
     from Excel.
   - Undo of the user's own last edits during the session (Glide has no
     undo, so build a small command stack).
   - Invalid cells are flagged, never silently dropped.
   - Per-cell autosave through the server lifecycle, carrying the revision
     the user loaded.
   - A conflict is shown on the cell.
   - An add-row line at the bottom.
   - Row expand to a form (Space/Enter on the row number).
5. **Arranging the grid.**
   - A toolbar with Filter (AND, operators by type), Sort (multiple levels),
     Hide fields, a search box and row count.
   - Column resize and reorder.
   - These settings persist per user per table.
6. **Forms.** A create/edit side panel with a type-appropriate control for
   every field, inline errors, and a comments + history pane.
7. **Import into an existing table.**
   - Map file columns to fields, add new ones, or skip.
   - Choose Add vs Update-matching.
   - Dry run.
   - Download the failed rows as .xlsx.
   - A short undo window after the import.
8. **Export** the current view to .xlsx/CSV.

### Later

- Grouping.
- OR / nested filter groups.
- Saved named and shared views.
- Kanban, calendar and gallery views.
- Fill handle.
- Formula, lookup and rollup fields.
- Sub-tables and multi-link fields.
- Attachments in the grid.
- Multi-sheet merge.
- Import undo.
- Foreign-key inference.
- Conditional form fields.
- Public forms.
- Composite unique constraints.
- Realtime co-editing indicators.

### v1 field types

| Type (user label) | Postgres | Grid editor | Form control |
|---|---|---|---|
| Text | text (+ length check) | Inline input; typing replaces | Input |
| Long text | text | Expanding textarea overlay; Shift+Enter for a new line | Auto-growing textarea |
| Number | numeric | Right-aligned input; paste strips thousands separators | Number input with locale formatting |
| Whole number | bigint | Same as Number, integers only | Same |
| Currency | numeric(18,2) + currency setting | Input; shows the symbol; formatted like 1,23,456.00 | Input with prefix symbol |
| Percent | numeric | Input; the value 12 is shown as 12% | Input with % suffix |
| Yes/No | boolean | Checkbox; Space toggles; paste accepts yes/no/true/1 | Switch |
| Date | date | Calendar popover plus typed date (locale order, DD/MM on an Indian locale) | Date picker + typed input |
| Date & time | timestamptz | Popover with date + time | Date + time picker |
| Single choice | text + check constraint / enum in metadata | Searchable dropdown of coloured pills; "Create option X" for builders | Combobox (or radio group when there are 5 or fewer options) |
| Multiple choice | text[] | Multi-select pill dropdown | Multi-select combobox |
| Email | text + format check | Input; shows a mailto link | Email input |
| Phone | text | Input | Tel input |
| URL | text + format check | Input; shows a link | URL input |
| Link to table | fk (row_id) | Record-picker popover: search by title column, recent rows | Same combobox with a "Peek" button |
| Attachment (form only in v1) | files table | Count/thumbnail, opens the form | Drop zone |

The system columns are the id (per the naming choice), created and modified
(when, and by whom). They are shown read-only.

### Import flow

1. **Drop the file.** Accept xlsx, xls and csv. Sniff CSV encoding and
   delimiter.
2. **Choose the sheet** (only when there are several). Nothing is
   preselected, and hidden sheets are labelled.
3. **Choose the header row.** Auto-detect it by skipping title and blank
   rows, show the first 10 rows, and let the user click a different row to
   make it the header.
4. **Choose the destination.** A new table (name it from the file, choose a
   module) or an existing one (a close match is suggested by name).
5. **Review the columns.** This is the table designer for a new table, or
   the mapping for an existing one. Each column shows:
   - the inferred type as a chip;
   - 3 sample values;
   - "N of M values don't fit this type".

   Choice is suggested when a column has few distinct values. Leading-zero
   codes stay as text. Link-to-table is suggested when the values overlap an
   existing table's titles.
6. **Choose the mode.** For an existing table: add new rows, or update rows
   that match on a column. A blank cell keeps the existing value.
7. **Dry run.** Show counts to add, update, skip and fail. List the failed
   rows by their spreadsheet row number with the reason, and allow fixing a
   failing cell inline in the preview.
8. **Import.** Show progress. Any number of bad rows does not stop the good
   ones. The finish screen has "Open table" and "Download failed rows".
   Updating a large number of rows needs the count typed back.

### UX principles

1. **Spreadsheet muscle memory is the contract.** Keys, paste, undo and
   selection behave like Excel. Where the grid behaves differently, it is a
   defect.
2. **Never lose or silently change a value.** An invalid paste stays visible
   and flagged. A conflict is shown, never overwritten. Every conversion is
   rehearsed before it runs.
3. **One designer, three entry points.** An empty grid, a pasted header and a
   file all land on the same review screen.
4. **Show the consequence before the commit.** Counts, samples and a dry run.
   Destructive steps name what they destroy.
5. **Every decision can be undone later.** Change a type, rename, reorder,
   move to another module. Inference is a suggestion, not a trap.
6. **Words of the business, not the database.** "Whole number", "Single
   choice", "Link to another table"; never varchar, Int or Reference.
7. **The right control per type**, in both the grid and the form, from one
   type registry. That registry holds the Postgres type, the zod validator,
   the grid editor, the form control, the filter operators, the parser for
   import/paste and the Excel export format.
8. **Utilities come free and in one place.** Comments, history,
   attachments, row id and audit columns appear on every table with zero
   configuration.

### What a shadcn/ui + Tailwind stack can reuse

- **Form controls:** Input, Textarea, Checkbox, Switch, Select, Command
  (the combobox for choice and link pickers), Popover + Calendar (date),
  Badge (choice pills).
- **Form layout and validation:** Form + zod.
- **Panels:** Sheet (the record side panel), Dialog, AlertDialog (for
  destructive confirmations), Tabs.
- **Menus:** DropdownMenu and ContextMenu (column header and row menus).
- **Import and feedback:** Table (the import preview), Tooltip (cell
  errors), Sonner (toast for save status), Progress (import), Skeleton.
- **Grid chrome:** shadcn DataTable (TanStack Table) for the
  filter/sort/hide popovers.
- **Parsing:** SheetJS or ExcelJS on the client. Papaparse for CSV.

The grid body itself needs Glide Data Grid (or equivalent). Its overlay
editors can reuse the shadcn controls above, so the grid and the form share
one editor per type.
