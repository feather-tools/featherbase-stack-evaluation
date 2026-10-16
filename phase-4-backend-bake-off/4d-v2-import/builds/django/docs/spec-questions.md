# Spec questions

Questions the spec leaves open for this build, each with the answer this
build goes ahead with. Decided under D85; the owner or coordinator can
overrule any of them. Newest at the bottom.

## Q1. CSV encodings and separators (2026-10-13, phase 1)

**Question.** The proposal leaves "CSV-specific handling (encodings,
separators)" for later, but this build's brief asks for detection of UTF-8
with or without a BOM, UTF-16 and Windows-1252, and of comma, semicolon or
tab. Build it or not?

**Answer.** Build it, with no screen and no message: the file is read the
right way, or, when nothing else fits, as comma-separated Windows-1252. It
changes no scenario. Its tests are marked as technical and the trace script
lists them separately, so the verifier sees them as built beyond the
scenarios.

**Review (2026-10-13): accepted.** The five bytes `cp1252` leaves undefined are read as Latin-1, never replaced.

## Q2. .xls is read, with one gap (2026-10-13, phase 1)

**Question.** V9 (revised) accepts .xls when the library reads it as
reliably as .xlsx, number formats included. Does xlrd qualify?

**Answer.** Yes. xlrd 2.0 with `formatting_info=True` reads every cell's
number format (percent, ₹ and $ currency, `00000`, General, date formats),
booleans, error cells, hidden sheets and the raw date serials, which this
build converts with millisecond rounding as for .xlsx. So .xls is accepted,
and "Not a spreadsheet" says ".xlsx, .xls or .csv". The gap: xlrd doesn't
read formula records, so a formula saved *without* a value can't be told
from an empty text cell in .xls. Excel always saves a formula's value in
.xls, so this only arises from files written by other tools; such a cell is
read as blank. The scenario "Each formula case" is tested on .xlsx.

**Decided, V17 (2026-10-13): .xls is refused** with the V9 sentence, because a formula without a saved value read as blank is a silent loss. xlrd and the .xls adapter are dropped, and "Not a spreadsheet" says ".xlsx or .csv". This build tests the scenario "An .xls file, where .xls isn't read" and leaves "An .xls file, where .xls is read" untested, as Loco does.

## Q3. Which date displays a column can have (2026-10-13, phase 1)

**Question.** V8 says a date's display, including its order, comes from the
cell's format. Excel formats vary endlessly; what does a column keep?

**Answer.** A new Date or Date & time column keeps a date pattern taken
from the most common format among its cells: the order (day/month,
month/day or year first), the separator (`/`, `-`, `.` or a space), the month
as digits or a short name, and a 2- or 4-digit year; Date & time adds the
time, shown to the minute, second or millisecond. Text dates and CSV dates
are shown in the order they were read, as `dd/mm/yyyy` or `mm/dd/yyyy`, or
`yyyy-mm-dd` when they were written that way. A cell with a time format
only (no date part) isn't a date.

**Review (2026-10-13): accepted.**

## Q4. Restoring a table whose name has been taken (2026-10-13, phase 1)

**Question.** Table names are unique per module. If "Suppliers" is in the
trash and someone creates a new "Suppliers" in the same module, what
happens on restore?

**Answer.** Names are unique among tables that aren't in the trash, so the
new table can be created (otherwise undoing an import and importing the
file again would be refused, which would surprise). Restoring the old one
is then refused with "Purchasing already has a table called Suppliers."
until one of them is renamed.

**Decided, V17 (2026-10-13): restored as "Suppliers (2)"**, with the note "Restored as “Suppliers (2)”: Purchasing already has a table called Suppliers." This replaces the answer above.

## Q5. How rights are granted (2026-10-13, phase 1)

**Question.** The foundation needs per-table rights (V1), but no screen for
granting them is in scope.

**Answer.** Whoever creates a table gets the Owner preset on it. Other
rights are set by `manage.py grant <user> <preset or rights> <table or
module>`, and the seed data sets up Sam, Asha and Ravi for every "Try it".
A sharing screen is left for the table designer.

**Review (2026-10-13): accepted.**

## Q6. What "<n> of <total> imported" counts (2026-10-13, phase 1)

**Answer.** `<total>` is the number of filled rows being imported, and
`<n>` the rows dealt with so far, whether added, updated, unchanged or sent
to Rows to fix, so it reaches the total.

**Review (2026-10-13): accepted.**

## Q7. No country to read phone numbers with (2026-10-13, phase 1)

**Question.** Phones without a country code are read using my country, from
my profile or my browser. What if neither gives one?

**Answer.** The browser's locale region is used (en-IN → India). If there
is no region either, numbers without a code don't fit ("isn't a phone
number"), and the review's phone note reads "Phones without a code: choose
a country" with "Change", so choosing one fixes them all.

**Decided, V17 (2026-10-13): kept as written.** With no country, phones without a code are stored as written, and the review says "Phones without a code kept as written; choose a country to tidy them" with Change. They are not sent to Rows to fix. This replaces the answer above.

## Q8. Undoing an import that created a table that later imports added to (2026-10-13, phase 1)

**Answer.** As the spec says, undoing the import that created the table
sends the whole table to the trash, with every row in it, including rows
later imports added. The warning counts them all ("This removes Suppliers
and its 52 rows."), and the later imports' lines are marked "table
removed".

**Decided, V17 (2026-10-13): accepted**, and the undo warning counts rows that later imports or other people added as changes by others ("Asha changed 12 rows since.").

## Q9. How a link value is compared (2026-10-13, phase 1)

**Question.** Links match "ignoring letter case"; keys are compared
"ignoring letter case and all spaces". Which applies to a link's match on
the key column?

**Answer.** On the key column, the key rule (letter case and all spaces
ignored), so a link finds the same record an update would. On the display
column, letter case and spaces around the value are ignored, but not
spaces inside it.

**Review (2026-10-13): accepted**, using the one key rule of design §2.2.

## Q10. One key rule, stored, instead of a SQL copy (2026-10-13, design review)

**Question.** Review item 10 asks for one `normalise_key` in Python plus an
SQL `fb_key()` with an agreement test, so the unique index and the lookups
agree.

**Answer.** This build keeps a single implementation instead: the key is
normalised in Python and stored in a `k_<id>` column beside each key or
unique column, and the unique index and every lookup use that column (design
§2.2). Postgres `lower()` depends on the collation provider for characters
such as İ and ß, so an SQL copy could only ever agree by testing; a stored
key can't disagree. The review's test is kept in the form that still
applies: the index refuses two values `normalise_key` calls equal, for every
listed whitespace character and for İ, ß and Σ. The cost is one extra
column per key or unique column, written on every save. If the coordinator
prefers the SQL function, it is a contained change in `tables/keys.py` and
`_runtime_sql.py`.

## Q11. Wording the spec doesn't give (2026-10-13, slice 1)

**Question.** Some review notes and refusals have no wording in the spec.

**Answer.** This build uses:
- an empty file: "suppliers.xlsx is empty. Upload an .xlsx or .csv file with rows in it.";
- a column in General format: "General format, as most cells show" (and "General format" once changed);
- spaces kept after "Keep them": "Spaces around values kept", with "Trim them" to undo it;
- a currency from my country: "₹, your country's currency";
- a changed setting drops ", as most cells show" ("3 decimal places", "$", "Shown to the second"), as the spec says for formats.

## Q12. When General shows scientific notation (2026-10-13, slice 1)

**Question.** "In scientific notation when very small or very large" gives no thresholds.

**Answer.** At or above 1E15, or below 1E-9 (but not zero), as in 1.23E-16 and 1.5E+20; between them the plain number with up to 15 significant digits. Pinned by tests.

## Q13. Times that don't exist, or exist twice, in my time zone (2026-10-13, Codex review of slice 1)

**Question.** A date and time with no time zone is read in my time zone. In
zones with daylight saving, some local times don't exist (02:30 on the day
clocks go forward) and some exist twice (01:30 on the day they go back).

**Answer.** A time that doesn't exist doesn't fit ("isn't a date"), so it
waits in Rows to fix instead of silently moving an hour. A time that exists
twice is read as its first occurrence. India has no daylight saving, so
neither arises for the demo data.

## Q14. Limits the spec doesn't word (2026-10-13, Codex review of slice 1)

**Question.** A small compressed workbook can expand into millions of cells,
and the spec names only the 50 MB and 50,000-row limits; it also words the
100-character limit only for column names.

**Answer.** A sheet holding more than 5,000,000 cells is refused on upload
with "The sheet <name> has more than 5,000,000 cells; the limit is 5,000,000
per import." (50,000 rows of 100 columns fit). A new table's name follows the
column-name rule: "The table name “<name>” is longer than 100 characters.
Rename it.", and a name made from a long file name is cut to 100 characters.

## Q15. Two more cases without wording (2026-10-13, Codex review of slice 1)

**Answer.**
- A sheet keeps at most 51,000 filled rows in memory while it is read. If the
  header is so far down that its data rows weren't all kept, Import is
  refused with "This sheet has <n> rows above its header; with them, it is too
  long to import. Delete the rows above the header in Excel and upload it
  again." rather than importing fewer rows.
- Excel's 29 February 1900 (serial 60), a day that never existed, doesn't
  fit any column ("isn't a date"), so it waits in Rows to fix showing
  "1900-02-29".

## Q16. A damaged or oversized workbook (2026-10-13, Codex review of slice 1)

**Answer.** A workbook whose parts can't be read (malformed XML, XML
entities, a missing part) is refused with "This workbook is damaged. Open it
in Excel, save it again, and upload that.", or, when a sheet it lists is
missing, "This workbook is damaged: a sheet is missing. Open it in Excel, save
it again, and upload that." A workbook over 1,000 MB once uncompressed is
refused with "This file is too large to read once it is uncompressed."
A workbook holding more than 200,000,000 characters of text, counted per
cell, is refused: "This workbook holds more than 200,000,000 characters of
text; the limit is 200,000,000 per file." A workbook with more than
10,000,000 cells in all its sheets is refused:
"This workbook has more than 10,000,000 cells; the limit is 10,000,000 per
file." A new table can have at most 1,000 columns (Postgres holds 1,600, counting
the app's own columns and room for later changes): "This sheet has <n>
columns to import; the limit is 1,000. Skip the columns you don't need."

## Q17. More wording the spec doesn't give (2026-10-14, checkpoint 1 fixes and slice 2)

**Answer.** As Q11, the builder's, recorded here:
- until Rows to fix exists (slice 4): "<n> rows don't fit yet; fix them in the file first." ("1 row doesn't fit yet; fix it in the file first."), as the coordinator asked (VERIFY-1 D1);
- a file with no filled rows, CSV or not: "<file> is empty. Upload an .xlsx or .csv file with rows in it.";
- the overrides undone: "Plain numbers read as fractions (0.125 = 12.5%)" with "Read as percentages"; "Spellings kept apart" with "Merge them"; "Links kept as written" with "Add https://"; "Phone numbers kept as written" with "Tidy them";
- the text-date order: "Text dates read as day/month" with "Change" (the spec's "I see the order" asks only that "day/month" is shown);
- several merged groups in one column: one note, groups joined by "; ", each "<others> and <option> merged as <option>".

## Q18. An existing table chosen before slice 5 (resolved by slice 5) (2026-10-14, task 3.3)

**Question.** Task 3.3 chooses, ranks and searches existing tables, but importing into one (mapping, modes) is slice 5. What happens between?

**Answer.** The destination step shows and chooses existing tables as the spec says, and "Import into Suppliers" switches to one. Until slice 5 the review then says "Importing into an existing table isn't available yet; choose A new table." and Import can't be pressed. The sentence and the block go when slice 5 is built.

## Q19. A Link column with no table chosen (2026-10-14, task 3.5)

**Answer.** Choosing the type Link asks which table; until one is chosen, Import is blocked with "Choose the table <column> links to.", and its values show "isn't linked to a table yet". Tables offered are those I can view; another table's id is answered as not found.


## Q20. Wording for imports into an existing table (2026-10-14, slice 5)

**Answer.** Builder's wording, where the spec gives none:
- a large update: "Type 1200 to import these rows." (the count, without separators, as the spec writes it);
- two file columns mapped to one table column: "Two file columns go into <column>; skip one.";
- a column added under a name the table has: "<table> already has a column called <name>; map to it instead.";
- updating with no match column chosen: "Choose the column to match on.";
- rights, as the grid's: "You can't add records to <table>.", "You can't edit records of <table>.", "You can't change the columns of <table>.";
- a table removed between Import and the job: "<table> has been removed; start a new import.".

## Q21. History, undo and trash details the spec leaves open (2026-10-14, slice 6)

**Answer.** The builder's, recorded here:
- the undo warning names the people who changed the rows since, leaving out the person undoing (they know their own edits); changes by later imports count as others' (V17 Q8);
- refusals: "This import has already been undone.", "Only a finished import can be undone.", "<table> is in the trash.", "Someone is saving rows of <table>; try again in a moment." (a record lock held past 3 s), and while undo holds an import's row, a fix of its rows: "This import is being undone; try again in a moment.";
- the trash lists tables I could restore (owner or admin); a removed table's original files stay downloadable by whoever can restore it;
- restore onto a taken name: "Restored as “Suppliers (2)”: Purchasing already has a table called Suppliers."

## Q22. Screens the spec assumes but doesn't describe (2026-10-14, slice 7)

**Answer.** Built only as far as the import scenarios need:
- rights: no screen; `manage.py grant <user> <table> <preset or rights>` sets them (README, browser tests);
- adding a column by hand: a minimal "Add column" (text) on the table page for people who can change columns, there to show the refusal while an import runs; removing a column has no screen (`tables.schema.remove_column`, used by the tests);
- assigning: to the selected rows, or with an import filter to all of that import's rows, or else to the rows on the page; "No one" unassigns.

## Q23. Automations during an import (2026-10-14, task 7.3)

**Question.** Task 7.3 waits until automations exist. **Answer.** Not built, as the task says; its three scenarios are the only ones without a test.

