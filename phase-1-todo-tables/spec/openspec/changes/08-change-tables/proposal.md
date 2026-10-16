# Change a table after it exists

## Why

A table is never right the first time. Once people have filled it, every
change — a new required column, a rename, a different type, a column no longer
needed — must keep their data, say what will happen before it happens, and
never break what already works. Change 07 promised the basics; this change
makes each kind of change a clear, safe, explicit step (the way Django and
Rails migrations ask how existing rows get a value).

## What Changes

- Add a column with a default for new rows, choosing whether existing rows get
  it; a required column asks how existing rows get a value: one value for all,
  copied from another column, or "required from now on".
- Change a default, make a column required, optional or unique, each showing
  its effect on existing rows first.
- Rename changes the label; everything in the app keeps working. The database
  and API name changes only through its own action, which warns what it breaks.
- Change a type: safe widenings apply at once; conversions are rehearsed,
  ask what they need (e.g. day/month order), keep non-fitting values flagged,
  and can keep the original column hidden as a safety net.
- Remove a column or table to a trash (restore, or delete permanently);
  what depends on it is listed first.
- Rename, merge and remove choice options; rename a table, move it to another
  module, choose its display column and its key column.
- Someone working in the table while its design changes loses nothing.

## Data

- **Column:** gains a **label** (shown everywhere, free to change) and a
  **database name** (the database and API name; set at creation, changed only
  by "Rename in database and API"). Also: removed (date, by whom) for the
  trash; "required from now on" with the count of rows still blank.
- **Default:** none, a fixed value, today / now, or the current user.
- **Fill choice** for a required column on a table with rows: one value for
  every existing row; copy from another column (converted to the new type);
  required from now on.
- **Type change:** from type, to type, conversion settings (date order;
  rounding or refuse decimals; words meaning Yes and No; options from distinct
  values; link matching by title), keep original column (yes/no).
- **Trash:** removed columns and tables, restorable for 30 days, then cleared;
  "Delete permanently" at any time.
- **Table:** gains a label and database name (same rules as columns) and can
  move between modules.
- **Key column** (optional, one per table): the value people use to identify
  a record (a code, an invoice number). Always required and unique; the
  default match for imports and what links match when a value is pasted or
  typed. Separate from the **display column**, which is what a record shows
  as and need not be unique; the hidden id stays the real key underneath.

## Rules at a glance

- No change loses or silently alters a value; what can't convert stays,
  flagged.
- Every change shows its effect on existing rows — with counts — before it's
  applied, and applies completely or not at all.
- Renaming never breaks a view, filter, link or import mapping.
- Nothing is destroyed without a second, explicit step that names what goes.
- The display column can only be removed after another is chosen.

Later (not in this change): split or merge columns, formulas, per-row
computed backfills, batched changes on very large tables.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `tables`: Changing columns and tables after creation.
- `technical`: Design changes apply whole; the database and API follow.

## Impact

Depends on `07-tables`. Deepens its "Change a table without losing data".
Options and reasoning: research/schema-changes.md in the evaluation
(decisions D71–D76). The clickable prototype: `prototype.html` in this folder.
Change 09 records every change made here.
