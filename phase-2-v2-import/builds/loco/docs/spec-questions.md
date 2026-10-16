# Spec questions (Loco build)

Questions met while designing or building, each with the answer this build
uses. Settled ones say by which decision.

## L1. Which preview does "N more rows went to Rows to fix" compare with? — settled (V10)
The import stores the set of row numbers the preview sent to Rows to fix
(sent by the SPA when I press Import, from the preview on screen). "N more"
counts rows now going to Rows to fix that aren't in that set.

## L2. What does a crashed import say? — settled (V10)
"Interrupted" with "The server stopped during the import. Nothing was saved."
and "Run again". A forced or other error shows its own reason.

## L3. Which time zone shows a Date & time value? — settled (V10)
The viewer's time zone (profile, else browser). Order and precision come from
the cell's format (V8).

## L4. How do people get accounts? — settled (V10)
Seeded users (Siraj as admin, Asha, Sam, Ravi) plus a `cargo loco task` to add
more. No add-users screen; Loco's public registration is removed.

## L5. .xls test files — superseded (V9 revised)
This build refuses .xls. The only .xls test is the refusal, using a CFB file
with no `EncryptedPackage` stream.

## L6. Fixing a row while an import into its table runs — settled (V10, spec 80c8cec)
Allowed; the save waits up to about 3 s, then answers "An import into <table>
is running; try again in a moment." and keeps the edit.

## L7. How does a link show? — decided (slices 3)
A link shows as the linked record shows: its display column, else its key
(review samples and the table view alike).

## L8. An existing table chosen before slice 5 — interim, removed
Until slice 5 an existing table couldn't be imported into; slice 5 removed
the interim message.

## L9. When does a fixed row save? — decided
"As soon as it fits": an edit that makes the row fit saves it at once (if I
hold the right for its action). A row that starts to fit because of someone
else's save shows "Fits now" with "Save" and waits (slice 5 scenario).

## L10. Round all — decided
Rounds half away from zero (as Excel's ROUND), to whole numbers or the
currency's places; the history note reads "rounded from <value>".

## L11. Problem filter wording — decided
The filter lists each problem's reason as the preview groups it; a repeated
key in the file is listed as "is also in an earlier row".

## L12. A CSV's sheet — decided
A CSV has one sheet with no name; the import line's sheet is blank.

## L13. A NUL in a value — decided (review item 17)
The value doesn't fit ("has a character that can't be stored"); the row
waits holding it (escaped in storage, shown and exported as it was).

## L14. Two file columns into one table column — decided (slice 5)
The review refuses it: "Vendor and Supplier both go into Supplier Name; skip
one." Nothing in the spec allows one column to take two.

## L15. A mapped column's type reason — decided (slice 5)
A file column mapped to an existing column shows the table's type with the
reason "<Table>'s column"; only reading choices (date order, time zone,
phone country, kept as written) stay mine. Number, currency and time-shown
notes aren't offered for it: they are the table's design.

## L16. "Add as a new column" — decided (slice 5)
The new column is optional and not unique (existing records have no value
for it), last in the table's order, named apart from the table's columns
with " (2)".

## L17. A key twice in an update file — superseded by V15
V15 (coordinator, VERIFY-3): the second row keeps "Code: “P-101” is also in
row 3" after the import; it can only be changed or discarded, never shown as
fitting. Changing its key cell lets it match again. In "Add every row" the
re-check still shows "already exists" (spec: "A repeated key is checked
against the table").

## L18. The update count to type — decided (slice 5, review item 22)
More than 1,000 updates need the count typed; the server compares the typed
number with the update count as it is when Import is pressed and refuses
otherwise with "Type 1200 to confirm updating 1,200 rows."

## L19. Undo's sentences — decided (slice 6)
Beyond the spec's wording: "This removes the 2 rows it added." for an import
into an existing table; who changed rows counts each person's distinct
records changed after the import (any change but the import's own adds),
most first; "1 row of Orders links to rows this import added." in the
singular. Undo is offered only on a finished import.

## L20. Changing columns — interim API (slice 7)
The spec needs columns to change during and after an import (make Email
required, remove Notes, add a column). This build has a minimal API for it
(`POST/PATCH/DELETE /api/tables/:id/columns`, Change columns right, refused
while an import runs) and no screen yet. Removing the key column is refused.

## L21. Where "Import a file…" shows — decided (slice 7)
In every module where I can create tables or add to or edit a table.

## L22. Who may Run again — decided (slice 7)
The person who ran the import, or an admin. "Import into Suppliers" (after
someone took the name) uploads the stored file again as mine and opens the
wizard with that table chosen.

## L23. Automations (task 7.3) — not built
Tables have no automations yet, so 7.3 is left open, as the task says.

## L24. A fix that changes nothing — superseded by V16
V16: waiting rows keep the four statuses (open, added, updated, discarded);
a fix whose record already holds its values is marked updated, but names no
changed record, so undo's "<n> rows were updated" counts only records whose
values changed.

## L25. Undo while an import runs — superseded by V16
Undo waits up to 3 s for an import into the table or linking to it, then
counts links. If one still runs: "An import into Products is running; try
again in a moment." for an import into the table (the spec's sentence), or
"An import linking to Products is running; try again in a moment." for one
that only links to it.
