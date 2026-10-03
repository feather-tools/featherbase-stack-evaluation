# Spec questions (Elysia build)

Each question has a proposed answer. The coordinator decides spec questions (D85).
A **Decided** line records the answer, which is final. New questions are built on
their proposal until the coordinator confirms or corrects them. The "Blocks" line
says which slice first needs the answer.

## Status

| Question | Status |
|---|---|
| Q1 | **Decided (2026-10-02):** per-table rights view, add, edit, change columns and own; a per-module create-tables right; an app admin. Viewer, Editor, Owner and Admin are presets |
| Q2 | **Decided:** follows the spec. Downloading needs edit rights; add-only doesn't count |
| Q8 | **Decided:** the same module is a tie-break, not the main sort: more matching columns first, then the closer name, then the starting module, then the table name |
| Q14 | **Decided:** the loser is Interrupted with "Purchasing already has a table called Suppliers." and offers "Import into Suppliers" |
| Q3–Q7, Q9–Q13, Q15–Q24 | **Decided:** as proposed |
| Q25–Q29 | **Decided (2026-10-02):** as proposed. Q25 refined in slice 7 (a changed design no longer refuses the start; see Q25), for confirmation |
| Q30–Q32 | **Decided (2026-10-02):** as proposed |
| Q33 | **Decided (2026-10-02, coordinator, D85):** see Q33 |

## Q1. Rights: roles versus "add but not edit"
The brief lists the roles viewer, editor (add and edit records), column-changer and
owner. But "Who can import" has the scenarios "Edit but not add" and "No right to
edit" (add but not edit), which none of those roles can express.
**Proposed:** a grant holds a set of rights: view, add records, edit records, change
columns, own. The four named roles are presets of that set. The seed and the Access
tab also offer "can add records" and "can edit records" on their own.
Blocks: slice 7 (seed data earlier).

## Q2. Who can download an original file
"Only people who can edit the table can download its original files". Does someone
who can add records but not edit them count?
**Proposed:** anyone with add or edit rights, that is, anyone who could have run an
import into it.
Blocks: slice 6.

## Q3. Fixing a row whose action you lack the right for
"Who can fix" says people who can add *or* edit records may fix rows. Can a person who
can only edit records fix a waiting row whose action is "add"?
**Proposed:** no. Saving applies the row's action, so it needs that action's right,
the same rule as import ("only what I could do by hand"). Such a person can still
edit the row's cells and discard it. The assignee list for a set of rows lists only
people holding every needed right.
Blocks: slice 7.

## Q4. What counts towards the 50,000-row limit
"50,001 rows below its header": do empty rows count?
**Proposed:** only non-empty rows count. Empty rows are skipped and reported anyway,
and Excel often leaves formatted empty rows at the end of a sheet.
Blocks: slice 3.

## Q5. Which suggestion Long text replaces
"A column with any value longer than 255 characters, or any line break, is suggested
as Long text instead": instead of what?
**Proposed:** instead of Text, Single choice or Multiple choice. A column that is 90%
numbers or dates keeps that type, and its long value doesn't fit.
Blocks: slice 2.

## Q6. The leading-zero rule and written phone numbers
"A value with a leading zero, such as 00042, is never a number or a phone." But
"044-2345 6789" is read as a phone in the values table.
**Proposed:** the rule applies to values made only of digits, such as 00042 or
0442345678. A value with phone punctuation (+, space, dash, bracket) is judged by the
phone rule, so "044-2345 6789" counts towards Phone.
Blocks: slice 2.

## Q7. Tidying a phone number that isn't valid in the chosen country
"044-2345 6789" with Sri Lanka is to be stored as "+94 44 2345 6789". libphonenumber
says this isn't a valid Sri Lankan number (Sri Lankan numbers have 9 national digits)
and formats it as "+94 4423456789".
**Proposed:** use libphonenumber's international layout when the number is valid for
the country (India gives "+91 44 2345 6789"). Otherwise, store "+<code> " plus the
digits as written, with the leading trunk 0 dropped, and dashes, dots and brackets
turned into single spaces. That gives "+94 44 2345 6789". Whether a value fits stays
the spec's rule (7 to 15 digits), not libphonenumber's validity.
Blocks: slice 2.

## Q8. Is "the same module first" the main sort, or a tie-break?
The requirement says "ranked by how many match and how close its name is…, tables in
the module I started from first". The only scenario is a tie.
**Proposed:** the main sort, as written. Tables in the starting module come before all
others. Within each group, more matching columns rank first, then the closer name
(Levenshtein). Ties are broken by table name.
Blocks: slice 3.

## Q9. The Import button's number, and the button when nothing fits an existing table
"Import 40 rows" is given for an all-fit new table.
**Proposed:** the number is the rows that will be added plus those that will be
updated (unchanged and to-fix rows aren't counted). For "No row fits an existing
table", the button reads "Send 10 rows to Rows to fix".
Blocks: slice 4.

## Q10. The table changed after the preview, the other way round
The summary says "<n> more rows went to Rows to fix…" when more rows fail.
**Proposed:** the summary always shows the actual counts. The sentence appears only
when more rows went to Rows to fix than the preview said. Nothing extra is said when
fewer went, or when adds became updates because someone added those keys in between.
Blocks: slice 7.

## Q11. A waiting row that starts to fit because of someone else's save
For example, an update row with "matches no row in Products" when someone then adds
P-900.
**Proposed:** it is re-checked and its problems cleared, but it isn't saved
automatically. It shows "Fits now" with Save. Saving one row never cascades into
saving others.
Blocks: slice 4.

## Q12. When waiting rows are re-checked, other than by editing them
This is needed for "A repeated key is checked against the table".
**Proposed:** after any save into a table (an import, or a fix in Rows to fix), the
waiting rows of that table that hold the same key, unique or linked value are
re-checked in the same transaction. After a group fix changes a column (an added
option, or Long text), the rows with that column's problems are re-checked.
Blocks: slice 4.

## Q13. Two people editing the same waiting row
No wording is given for a conflict.
**Proposed:** the later save is refused and the latest row is shown, with the message
"Asha changed this row while you were editing it. Your change wasn't saved." Nothing
is overwritten silently.
Blocks: slice 7.

## Q14. Two imports creating the same new table at the same time
Both previews pass "The name is taken" and both press Import.
**Proposed:** the first one to apply creates the table. The second is marked
"Interrupted" with "Purchasing already has a table called Suppliers." on its history
line. Run again repeats the same choices and fails the same way while that table
exists, so the person starts a new import into it.
Blocks: slice 7.

## Q15. How a Date & time column remembers its display
"Taking only its display from the cell's format": 09:45:07.250 is shown "09:45". The
data model only adds decimal places.
**Proposed:** add "time shown to" (minutes, seconds or milliseconds) to Date & time
columns. A new column takes it from the format most of its cells have, like decimal
places, and shows and lets you change it on the review. The date order shown is the
viewer's own setting.
Blocks: slice 1.

## Q16. Decimal places when the format fixes none
1.23E-16 is shown "1.23E-16", and a plain 12.5 is shown "12.5%". Both have Excel's
General format.
**Proposed:** blank decimal places means "as stored". Values are then shown like
Excel's General format: up to 15 significant digits, in scientific notation when very
small or very large. A new column whose cells are mostly General gets blank decimal
places.
Blocks: slice 1.

## Q17. How the review's three samples are shown
**Proposed:** as they will be stored and shown, as in the prototype ("+91 44 2345
6789"). A sample that doesn't fit is shown as written in the file.
Blocks: slice 1.

## Q18. "Ignoring letter case and spaces"
**Proposed:** compare in lower case with all whitespace removed (not just trimmed).
This applies to column names ("SupplierName" maps to "Supplier name") and to match
values ("p 101 " matches "P101"; "P-101" and "P101" stay different). The same
normalisation backs the unique indexes.
Blocks: slice 1 (column names), slice 5 (matching).

## Q19. Undo warnings when several people made changes
"Sam changed 3 rows since." is given for one person.
**Proposed:** "Sam and Asha changed 5 rows since." For three or more people:
"Sam, Asha and 1 other changed 7 rows since." The count is of rows, not of edits.
Blocks: slice 6.

## Q20. The date format in history lines
"Undone by Siraj, 1 Oct 10:42."
**Proposed:** day, short month and 24-hour time, in the viewer's time zone. The year
is added ("1 Oct 2025 10:42") when it isn't the current year.
Blocks: slice 6.

## Q21. Upload size
No limit is specified apart from the row limit.
**Proposed:** 50 MB, with "This file is larger than 50 MB." (Around 50,000 rows by
20 columns is about 10 MB as .xlsx.)
Blocks: slice 1.

## Q22. Run again after the table has changed
Run again uses "the same choices", but a mapped column may have been removed since, or
the name may be taken.
**Proposed:** Run again re-plans from the stored choices against the table as it is
now. A mapped column that no longer exists makes Run again stop before starting, with
"Notes no longer exists in Products; start a new import." Every row is re-checked as
usual.
Blocks: slice 7.

## Q23. Seeing a record's history and comments
"Each record's history says it was rounded" needs somewhere to see it, but grid
editing is out of scope.
**Proposed:** a read-only record panel, opened from the table view, showing the
record's values, its history (who, when, what changed, notes such as "rounded from
3.5") and its comments.
Blocks: slice 4.

## Q24. Currency for a new column with no currency formats
If I retype a plain-number column to Currency, which currency does it get?
**Proposed:** my country's currency (₹ for India), with its usual decimal places,
shown and changeable on the review.
Blocks: slice 2.

## Q25. Refusing a start whose preview is out of date
If the table's design changed between the preview and pressing Import, or a mapped
column or the destination is gone, the server refuses to start (design.md §2.6).
**Proposed:** "The table changed since your preview; check the preview again." The
wizard then re-plans and shows the new preview.
Blocks: slice 7.
**Refined while building slice 7 (for the coordinator to confirm):** the scenario "The
table changed after the preview" expects the import to go ahead, with the extra rows in
Rows to fix and the line saying "<n> more rows went to Rows to fix because the table
changed after the preview". So a changed design no longer refuses the start. Start refuses
only what can't be carried out: "That column isn't in <table> any more.", a removed
table (not found), or rights that were taken away. The job re-plans under the table's
lock if the design changed again before it ran. The sentence proposed above is not used.

## Q26. An import waiting for another one into the same table
**Proposed:** its history line and progress show "Queued" until its job starts, then
"<n> of <total> imported".
Blocks: slice 7.
Built as proposed. **Run again** uses the same path: its line goes back to "Queued", with
progress reset to 0, until its job starts.

## Q27. Wording when a request waits on a running import, or an undo would break links
These come from the design review, as provisional wording.
**Proposed:**
- "An import into <table> is running; try again in a moment."
- "<n> rows of <table> link to rows this import added." The undo is refused.
Blocks: slice 6 (links), slice 7 (busy).

## Q28. A date-and-time cell going into a Date column
An Excel cell holding 14 June 2024 09:45 is read into a column of type Date. Storing
only the date would drop the time.
**Proposed:** it doesn't fit, with "isn't a date". A cell whose time is exactly midnight
fits as its date. The column can be changed to Date & time on the review.
Built: slice 1 (cells/readers.ts).

## Q29. "Several sheets": a one-column notes sheet first
"Read me" holds 2 lines of notes in one column. By the header rule (the first filled row,
when the sheet has one column) it has a header and one row of data under it, so it would
be "the first visible sheet with data under a header". Yet the scenario expects
"Suppliers" to be chosen.
**Proposed:** when choosing a sheet, it qualifies only if its header row has at least two
filled cells and at least one data row below it. A one-column sheet is chosen only when no
sheet qualifies. It can always be chosen by hand.
Blocks: slice 3.

## Q30. The default display column of a new table
The spec says links match "by the key column, then by the display column", and records
"show as" their display column, but the import never says which column a new table's
display column is.
**Proposed:** the first Text column that isn't the key column, else the key column, else
the first column. (With Code as the key and a Name column, records show as their Name.)
Built: slice 3 (designs.createTable).

## Q31. The order of a row's problems
"A row with two bad cells" gives "Rating: “n/a” isn't a whole number; Supplier name: is
blank", with Rating first, although Supplier name is the earlier column.
**Proposed:** value problems first (what's wrong with what was written), then the
table's rules (blank in a required column, repeated or missing keys), each in column
order. The preview's grouped reasons follow the same order.
Built: slice 4 (records.check).

## Q32. "Add <value> as an option" for a new table
A new table's choice column takes its options from the file's own values, so a value
there is always an option, and this fix can't arise in a new-table import. It appears
when the column already exists with fixed options.
**Proposed:** no change: it's offered whenever the problem exists. Its browser check
comes with slice 5 (imports into an existing table); the API test covers it now.

## Q33. The match column's spelling in an update (final checkpoint, F25)
Matching ignores letter case and spaces, so `p-101` in the file matches `P-101` in the
table. Should the update then store the file's spelling?
**Decided (coordinator, D85):** no. An update never rewrites the match column when it
differs only in letter case or spaces; the stored spelling stays. A row whose only
difference is that spelling counts as unchanged. In Update matching rows, a row that
matches nothing says "matches no row in <table>", never "to be added".
Built: records.check (d6a7f1c).

## V8. A date's display order (coordinator decision, 2026-10-03)
**Decided:** a date is shown in the order its cell's format shows it (owner decision 1f),
not in the viewer's own date order. Dates written as text show in the order they were
read in. A column with no order of its own (none of its cells said one) uses the viewer's.
Built: cells.settle (`dateShownAs`) and shared/display.
