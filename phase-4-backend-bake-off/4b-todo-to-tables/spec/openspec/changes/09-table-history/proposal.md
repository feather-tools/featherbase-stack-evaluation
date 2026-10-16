# Table history

## Why

Once tables can be created, imported into and reshaped by anyone, people need
to see how a table came to be the way it is — who added that column, when
Rating became a number, why some values are flagged — and to take back a
change made by mistake. Records already have their own history (change 07);
this is the same for the design of tables.

## What Changes

- Every design change from changes 07 and 08 is recorded as it happens: who,
  when, what changed from and to, how many rows it affected, and what the
  rehearsal showed when it was confirmed.
- A "Changes" view per table, plus one per module and one across all tables,
  filterable by table, person and kind of change.
- A record's history shows the design changes that altered its values (a
  backfill filled it; a conversion flagged it).
- Reversible changes can be undone from the history; the undo is recorded too.

## Data

- **Design change:** table, module, who, when, kind (create table, import
  that created or added columns, add, rename label, rename in database and
  API, change default, required, optional, unique, change type, choice
  options, reorder, remove, restore, delete permanently, rename, move or
  delete table, display column), before, after, rows affected, rehearsal
  summary as confirmed, undone by (another change).
- **Reversible kinds:** rename (label or database), reorder, change default,
  required ↔ optional, unique off, choice option rename, remove (restore
  from trash), type change made with "keep the original column", move table.

## Rules at a glance

- Every design change appears in the history; no change happens without its
  entry.
- History entries are never edited or deleted; an undo is a new entry.
- Undo is offered only when it can put things back exactly; otherwise the
  entry says why not.
- Plain words: "Siraj changed Rating from Text to Whole number — 118
  converted, 2 kept flagged".

## Capabilities

### New Capabilities
- `table-history`: The history of every table's design.

### Modified Capabilities
None.

## Impact

Depends on `08-change-tables`. The clickable prototype's "History" screen is in
`../08-change-tables/prototype.html`.
