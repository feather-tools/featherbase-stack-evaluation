# Changing a table after it exists — options (draft for changes 08 and 09)

Owner request, 2026-09-29: design what happens after a table is created —
add a column (default, or backfill when required), rename, remove, change
type — "the way Django and Rails do it", and think through every change
strategy. Change 08 = these schema changes; change 09 = a history of every
schema change made in 07 and 08. The old 08 (rebuild project management on
tables) becomes 10.

Change 07 already promises the basics (add, rename, reorder, retype with a
rehearsal, remove naming what's lost). 08 deepens that requirement.

## How the reference tools do it

- **Django** (`makemigrations`): adding a non-null field to a table with rows
  stops and asks: "provide a one-off default now (set on all existing rows)"
  or "quit and add a default in the model". It also asks "Did you rename X to
  Y?" because otherwise a rename looks like drop + add — the exact bug
  Featherbase had (#250: rename through the generic PUT orphaned the data).
- **Rails**: `add_column … default:, null: false`; `change_column_default`
  (future rows only); `change_column_null(table, col, false, backfill)` fills
  NULLs then enforces. The `strong_migrations` gem flags risky changes
  (rename, type change, volatile default) and recommends *expand → migrate →
  contract*: add the new column, copy, switch over, then drop the old.
- **Airtable / Baserow**: a type change converts in place and clears what
  doesn't fit (Airtable warns first); deleted fields go to a trash and can be
  restored for a while. Renames are free because everything refers to a
  field id, not the name.
- **Postgres facts** that decide the cost:
  - adding a column with a constant default is instant (no rewrite), and
    every existing row gets that default;
  - a *changing* default (e.g. "now") rewrites the table;
  - rename column/table is instant and keeps the data; move to another
    module = `SET SCHEMA`, instant;
  - drop column is instant (space reclaimed later);
  - type change rewrites the table unless it's a pure widening;
  - `SET NOT NULL` scans the table; a `CHECK … NOT VALID` constraint can
    enforce "required" for new and edited rows only, and be validated later.

## Principles carried from 07

One explicit operation per change (never a "save whole definition" diff);
rehearse, show the consequence with counts, confirm, then apply the change
and its metadata in one transaction; never silently lose a value; business
words only.

## Operation catalog

### Add a column

| Case | Choices offered | Notes |
|---|---|---|
| Optional | **Default for new rows** (none / value / today / current user). **Existing rows:** leave blank, *or* fill with the default | Both instant in Postgres |
| Required, table empty | nothing extra | |
| Required, table has rows | (a) **one value for every existing row** (Django's one-off default; Rails' backfill); (b) **copy from another column** (e.g. Created on → Order date), converted by type; (c) **required from now on**: new and edited rows must fill it, existing blanks are listed until filled, then it becomes fully enforced | (c) = `CHECK NOT VALID`; the grid shows "12 rows still need a value" |
| Unique | a single backfill value is refused when >1 row; offer leave blank (blanks don't clash) or a numbered series | |
| Link | target table; existing rows blank or matched by a column value | matching is rehearsed like a retype |

### Change the default
Only affects new rows (Rails). Offer: "also fill the 37 blank rows with it?"

### Optional → required
Same three backfill choices as adding a required column, shown with the blank
count. Required → optional is instant.

### Make unique
Rehearse: show the duplicate groups. Can't apply until they're resolved; offer
"show duplicates in the grid" to fix them.

### Rename a column — does it just work?
In the database, yes: rename is instant and keeps every value. What breaks is
*everything that refers to the name*:
- saved views, filters, sorts, import mappings and links inside the app —
  safe if they refer to a stable column id (they must);
- API clients and external SQL (Metabase, psql) that use the old name.

Options:
1. **Label only**: the database/API name never changes after creation (Frappe
   fieldname model). Nothing ever breaks; the database drifts from the screen.
2. **Rename everywhere**: label, database column and API field all change
   together, with a warning naming the API. Database stays readable; external
   users break.
3. **Label now, database name on request**: rename changes the label; the
   column settings show the database name with its own "Rename in database
   and API" action and the warning.

### Reorder / hide
Screen-only; no database change.

### Change type
Three classes:
- **Widening, always safe** (Whole number → Number, Text → Long text, Single
  → Multiple choice, Email/URL/Phone → Text): applied directly.
- **Converting** (Text → Number/Date/Yes/No/Choice/Link, Number → Whole
  number, Multiple → Single): rehearse, show "N convert, M don't", list the
  failures. Ask the settings the conversion needs: date order (DD/MM vs
  MM/DD), rounding vs refuse decimals, which words mean Yes, create options
  from distinct values, match links by title.
- **Failures:** cancel · keep them flagged (value preserved, as 07) · clear
  them (named, confirmed) · fix in the grid first.

Strategy choice for any converting change:
- **In place**: one column, converted.
- **Side by side** (expand/contract): convert into a new column, keep the old
  one hidden until the user removes it — undo is trivial and nothing is lost.

### Remove a column
- **Trash** (Airtable/Baserow): hidden from grid, form and API; data kept;
  restorable; purged after N days or by "empty trash".
- **Delete now**: names the count of non-blank values; offers "export this
  column first".
- **Dependents** listed before either: views filtering/sorting on it, import
  mappings, the table's title column (can't remove), links, extensions
  (change 10).

### Choice options
Rename an option (all rows follow) · merge two options · remove an option
(rows using it → pick a replacement, blank, or keep flagged).

### Table-level
Rename table (same label/database question as columns) · move to another
module (instant `SET SCHEMA`) · change the title column · delete the table
(trash, dependents listed: links from other tables).

### Later
Split/merge columns, formulas, per-row computed backfill.

## Mechanics every change shares

- **One transaction**: data change + constraint change + metadata, all or
  nothing.
- **People with the grid open**: the table carries a schema version. A save
  against an old version is refused with "This table changed — reload", or the
  grid refreshes itself.
- **API**: the published document changes at once; a rename of the API name
  is called out.
- **Big tables**: v1 does one transaction (dev scale). Batched backfill and
  lock timeouts are production work (deferred, D64).
- **Recorded**: every change is written as an entry the history (09) reads.

## Change 09 — schema history

Every table/module change from 07 and 08 recorded as it happens: who, when,
operation, before → after, rows affected, and the rehearsal result the user
confirmed. Views:
- per table (a "Changes" tab next to the grid), per module, and all;
- filter by table, person, kind;
- record history shows a schema line where it touched that record ("Rating
  changed Text → Whole number; 'n/a' kept flagged").

Open options for 09:
- **Undo from history** for reversible entries (rename, reorder, default,
  required → optional, restore from trash; side-by-side retypes).
- **Replayable**: the history doubles as a migration log that can rebuild the
  schema elsewhere (dev → another environment), or export as a definition
  file (feeds change 10's "by definition file").
