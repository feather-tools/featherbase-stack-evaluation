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

## Q4. Restoring a table whose name has been taken (2026-10-13, phase 1)

**Question.** Table names are unique per module. If "Suppliers" is in the
trash and someone creates a new "Suppliers" in the same module, what
happens on restore?

**Answer.** Names are unique among tables that aren't in the trash, so the
new table can be created (otherwise undoing an import and importing the
file again would be refused, which would surprise). Restoring the old one
is then refused with "Purchasing already has a table called Suppliers."
until one of them is renamed.

## Q5. How rights are granted (2026-10-13, phase 1)

**Question.** The foundation needs per-table rights (V1), but no screen for
granting them is in scope.

**Answer.** Whoever creates a table gets the Owner preset on it. Other
rights are set by `manage.py grant <user> <preset or rights> <table or
module>`, and the seed data sets up Sam, Asha and Ravi for every "Try it".
A sharing screen is left for the table designer.

## Q6. What "<n> of <total> imported" counts (2026-10-13, phase 1)

**Answer.** `<total>` is the number of filled rows being imported, and
`<n>` the rows dealt with so far, whether added, updated, unchanged or sent
to Rows to fix, so it reaches the total.

## Q7. No country to read phone numbers with (2026-10-13, phase 1)

**Question.** Phones without a country code are read using my country, from
my profile or my browser. What if neither gives one?

**Answer.** The browser's locale region is used (en-IN → India). If there
is no region either, numbers without a code don't fit ("isn't a phone
number"), and the review's phone note reads "Phones without a code: choose
a country" with "Change", so choosing one fixes them all.

## Q8. Undoing an import that created a table that later imports added to (2026-10-13, phase 1)

**Answer.** As the spec says, undoing the import that created the table
sends the whole table to the trash, with every row in it, including rows
later imports added. The warning counts them all ("This removes Suppliers
and its 52 rows."), and the later imports' lines are marked "table
removed".

## Q9. How a link value is compared (2026-10-13, phase 1)

**Question.** Links match "ignoring letter case"; keys are compared
"ignoring letter case and all spaces". Which applies to a link's match on
the key column?

**Answer.** On the key column, the key rule (letter case and all spaces
ignored), so a link finds the same record an update would. On the display
column, letter case and spaces around the value are ignored, but not
spaces inside it.
