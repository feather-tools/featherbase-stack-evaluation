# Reading cell values (value parsing)

## Purpose

How each column type reads a cell from a file: by the value the cell holds, rounded only the way Excel rounds (15 significant digits for numbers, milliseconds for times). The cell's format sets only how the value is shown, except that a number going into a Text column stores the text Excel shows. A CSV value is text and follows the same rules. A value fits when its column can hold it; one that doesn't fit is handled by `tables/spreadsheet-import`. Every choice made for me here is shown on the review for each column and can be overridden there, for that column.

## ADDED Requirements

### Requirement: Text
A Text or Long text column MUST store the cell's text as it is. The one exception: spaces around a Text value are trimmed, and the review says so for that column.

| Column | The cell holds | Stored |
|---|---|---|
| Text | 00042 | "00042" |
| Text | "  Acme Traders " | "Acme Traders" |
| Text | a number cell 42 formatted as 00042 | "00042" |
| Text | 300 characters | doesn't fit |
| Text | a value holding a null character | doesn't fit |
| Long text | "  Main road " | "  Main road " |
| Long text | two lines, "Main road" and "Chennai" | the two lines |

#### Scenario: Each Text case
- **WHEN** a case above is read into its column
- **THEN** the cell is stored as that case says, or doesn't fit when it says so

#### Scenario: I'm told about trimmed spaces
- **WHEN** 12 values in Supplier name had spaces around them
- **THEN** the review shows on Supplier name "12 values had spaces around them; trimmed" with "Keep them"

#### Scenario: I keep the spaces
- **WHEN** I choose "Keep them" on Supplier name
- **THEN** those 12 values are stored with their spaces, and other columns are still trimmed

### Requirement: Numbers and currency
A Whole number, Number or Currency column MUST store the number the cell holds, or the number a text cell spells. A new column takes its decimal places, and for Currency its currency, from the format most of its cells have, shown and changeable; an existing column keeps its own. When most cells are in Excel's General format, the column has no fixed decimal places and shows values as General does: up to 15 significant digits, in scientific notation when very small or very large. A column I change to Currency whose cells have no currency format gets my country's currency with its usual decimal places. The currencies recognised are ₹ and Rs (Indian rupee), $ (US dollar), € (euro), £ (pound) and ¥ (yen); messages use the symbol. Numbers, currency and percentages are shown with thousands separators. Once I change a format, its note no longer says "as most cells show".

| Column | The cell holds | Its format shows | Stored | Shown |
|---|---|---|---|---|
| Whole number | 4 | 4 | 4 | 4 |
| Whole number | 3.5 | 4 | doesn't fit | — |
| Whole number | the text "42" | 42 | 42 | 42 |
| Number | the text "twelve" | twelve | doesn't fit | — |
| Number | 12.345 | 12.35 | 12.345 | 12.35 |
| Number | 0.30000000000000004 (from =0.1+0.2) | 0.3 | 0.3 | 0.3 |
| Number | 1.23E-16 | 1.23E-16 | 1.23E-16 | 1.23E-16 |
| Currency | 1234.5 | ₹1,234.50 | 1234.50 | ₹1,234.50 |
| Currency (₹, 2 decimals) | 12.345 | ₹12.35 | doesn't fit | — |
| Currency (₹) | 50 | $50.00 | doesn't fit | — |

#### Scenario: Each number and currency case
- **WHEN** a case above is read into its column
- **THEN** it is stored and shown as that case says, or doesn't fit when it says so

#### Scenario: The most common format
- **WHEN** a new Number column has 30 cells showing 2 decimals and 10 showing none
- **THEN** the column gets 2 decimal places, and the review says "2 decimal places, as most cells show"

#### Scenario: The most common currency
- **WHEN** a new Currency column has 30 cells in ₹ and 2 in $
- **THEN** the review says "₹, as most cells show", and the 2 don't fit with "is in $, not ₹"

#### Scenario: I change the currency
- **WHEN** I change that column's currency to $
- **THEN** the 2 $ values fit, and the 30 ₹ values don't fit with "is in ₹, not $"

#### Scenario: I change the decimal places
- **WHEN** I change the new Number column's decimal places from 2 to 3
- **THEN** 12.345 is shown as 12.345, and the note reads "3 decimal places"

#### Scenario: Cells in General format
- **WHEN** a new Number column's cells are mostly in Excel's General format
- **THEN** the column has no fixed decimal places, and 12.5 is shown as 12.5 and 1.23E-16 as 1.23E-16

#### Scenario: A column changed to Currency
- **WHEN** my country is India and I change a column of plain numbers to Currency
- **THEN** it gets ₹ with 2 decimal places, and I can change both

#### Scenario: Rs means rupees
- **WHEN** a Currency (₹) cell holds the text "Rs 1,200"
- **THEN** 1200.00 is stored, shown as ₹1,200.00

### Requirement: Percent
A Percent column MUST store the cell's value as a percentage (an Excel percent cell holding 0.125 is stored as 12.5); a plain number or a text number is read as the percentage itself (12.5 is 12.5%), shown on the review and changeable to "Read as fractions". A new column takes its decimal places from the format most of its cells have.

| The cell holds | Its format shows | Stored | Shown |
|---|---|---|---|
| 0.125 | 12.5% | 12.5 | 12.5% |
| 0.125 | 12.50% | 12.5 | 12.50% |
| 0.125 | 13% | 12.5 | 13% |
| a plain number 12.5 | 12.5 | 12.5 | 12.5% |
| the text "12.5%" | 12.5% | 12.5 | 12.5% |
| the text "n/a" | n/a | doesn't fit | — |

#### Scenario: Each Percent case
- **WHEN** a case above is read into a Percent column
- **THEN** it is stored and shown as that case says, or doesn't fit when it says so

#### Scenario: I see how plain numbers were read
- **WHEN** Discount holds plain numbers such as 12.5
- **THEN** the review shows on Discount "Plain numbers read as percentages (12.5 = 12.5%)" with "Read as fractions"

#### Scenario: I read them as fractions
- **WHEN** I choose "Read as fractions" on Discount and a cell holds 0.125
- **THEN** 12.5 is stored, shown as 12.5%

### Requirement: Dates and times
A Date or Date & time column MUST store the date and time the cell holds, taking only its display from the cell's format; a date and time with no time zone is read in my time zone. A date with a time fits a Date column only when the time is midnight. A new Date & time column shows times to the minute, second or millisecond, as most of its cells do, shown and changeable; seconds and milliseconds are always kept.

| Column | The cell holds | Its format shows | Stored | Shown |
|---|---|---|---|---|
| Date | 14 June 2024 | 14/06/2024 | 14 June 2024 | 14/06/2024 |
| Date & time | 14 June 2024 09:45:07.250 | 14/06/2024 09:45 | 14 June 2024 09:45:07.250 | 14/06/2024 09:45 |
| Date & time | 1 March 2026 09:14:59.9999 | 01/03/2026 09:15 | 1 March 2026 09:15:00.000 | 01/03/2026 09:15 |
| Date | 14 June 2024 09:45 | 14/06/2024 09:45 | doesn't fit | — |
| Date | 14 June 2024 00:00 | 14/06/2024 00:00 | 14 June 2024 | 14/06/2024 |

My time zone, date order and country are my profile settings, or my browser's when I have none.

#### Scenario: Each date and time case
- **WHEN** a case above is read into its column
- **THEN** it is stored and shown as that case says, or doesn't fit when it says so

#### Scenario: How precisely times are shown
- **WHEN** most cells of a new Date & time column show minutes
- **THEN** the review says "Shown to the minute, as most cells show" with "Change"

#### Scenario: I show seconds
- **WHEN** I change that column to show seconds
- **THEN** 14 June 2024 09:45:07.250 is shown as 14/06/2024 09:45:07

#### Scenario: I see my time zone
- **WHEN** my time zone is India Standard Time and I import a Date & time column
- **THEN** the review shows on that column "Times read as India Standard Time" with "Change"

#### Scenario: I change the time zone
- **WHEN** I change it to UTC and a cell holds 01/03/2026 09:15
- **THEN** it is stored as 09:15 UTC

### Requirement: Dates written as text
A column of dates written as text MUST be read in one order for the whole column, worked out from its values and shown to me, and a value that doesn't fit that order doesn't fit.

| The column's text dates | Order used | "11/02/2021" is stored as |
|---|---|---|
| "11/02/2021", "25/12/2020" | day/month | 11 February 2021 |
| "11/02/2021", "12/25/2020" | month/day | 2 November 2021 |
| "11/02/2021", "03/04/2021" (every one could be either) | my own date order | 11 February 2021 when mine is day/month |
| "11/02/2021", "25/12/2020", "26/12/2020", "12/25/2020" | the order most values fit: day/month | 11 February 2021, and "12/25/2020" doesn't fit |

#### Scenario: Each text-date case
- **WHEN** a column holds a case's text dates
- **THEN** that case's order is used and "11/02/2021" is stored as that case says

#### Scenario: I see the order
- **WHEN** a column's dates are read in day/month order
- **THEN** the review shows "day/month" for that column

#### Scenario: I change the order
- **WHEN** I change that column to month/day
- **THEN** "11/02/2021" is stored as 2 November 2021, and "25/12/2020" doesn't fit

### Requirement: Yes/No
A Yes/No column MUST read these values in any letter case, and anything else doesn't fit.

| The cell holds | Stored |
|---|---|
| an Excel TRUE cell, Yes, Y, 1, true | yes |
| an Excel FALSE cell, No, N, 0, false | no |
| maybe | doesn't fit |

#### Scenario: Each Yes/No case
- **WHEN** a case above is read into a Yes/No column
- **THEN** it is stored as that case says, or doesn't fit when it says so

### Requirement: Choices
A Single or Multiple choice column MUST match a value to its option ignoring letter case, storing the option's spelling; a Multiple choice cell lists options separated by commas. For a new table, spellings that differ only in letter case become one option, with the most common spelling.

| Column | The cell holds | Stored |
|---|---|---|
| Single choice | Chennai | Chennai |
| Single choice | chennai | Chennai |
| Multiple choice | Red, Blue | Red and Blue |
| Single choice | Pune, not an option | doesn't fit |

#### Scenario: Each choice case
- **WHEN** a case above is read into its column
- **THEN** it is stored as that case says, or doesn't fit when it says so

#### Scenario: I'm told about merged spellings
- **WHEN** a new table's City holds "Chennai" 9 times and "chennai" twice
- **THEN** the review says "chennai and Chennai merged as Chennai" with "Keep them apart", and City has one option, Chennai

#### Scenario: I keep spellings apart
- **WHEN** I choose "Keep them apart"
- **THEN** "Chennai" and "chennai" are two options

### Requirement: Email, URL and Phone
An Email, URL or Phone column MUST store the cell's text. A web address missing https:// gets it, a phone number is rewritten in international form using my country when it has no country code, and the review counts both. A number that is valid for the country takes that country's international layout; one that isn't is written as "+<code> " and its digits as grouped in the file, with one leading 0 dropped and dashes, dots and brackets turned into single spaces. A number starting with + is kept as written.

| Column | The cell holds | Stored |
|---|---|---|
| Email | a@acme.in | a@acme.in |
| Email | kovai@ | doesn't fit |
| URL | https://acme.in | https://acme.in |
| URL | acme.in | https://acme.in |
| Phone | +91 98000 40001 | +91 98000 40001 |
| Phone | 044-2345 6789 | +91 44 2345 6789, when my country is India |
| Phone | 9800040001 | +91 98000 40001, when my country is India |
| Phone | 12 | doesn't fit |

#### Scenario: Each email, URL and phone case
- **WHEN** a case above is read into its column
- **THEN** it is stored as that case says, or doesn't fit when it says so

#### Scenario: I'm told what was completed
- **WHEN** 14 web addresses had no https:// and 6 phone numbers were rewritten
- **THEN** the review says "https:// added to 14 links" with "Keep as written", and "6 phone numbers tidied" with "Keep as written"

#### Scenario: I keep links as written
- **WHEN** I choose "Keep as written" for the links
- **THEN** "acme.in" is stored as "acme.in"

#### Scenario: I see the phone country
- **WHEN** my country is India and Phone holds numbers without a country code
- **THEN** the review shows on Phone "Phones without a code read as India (+91)" with "Change"

#### Scenario: I change the country
- **WHEN** I change the country to Sri Lanka
- **THEN** "044-2345 6789" is stored as +94 44 2345 6789

#### Scenario: I keep phone numbers as written
- **WHEN** I choose "Keep as written" for the phone numbers
- **THEN** "044-2345 6789" is stored as written

### Requirement: Links
A Link column MUST match a value to a record of its linked table by the key column, then by the display column, ignoring letter case; it never matches the record's internal number. This applies to a column that is already a Link, or that I set to "Link to…" on the review.

| The cell holds | The linked table has | Stored |
|---|---|---|
| P-104 | key column Code with P-104 | a link to P-104 |
| p-104 | key column Code with P-104 | a link to P-104 |
| Widget | key column Code with no "Widget"; display column Name with Widget | a link to Widget |
| Acme | no key column; two records whose Name is Acme | doesn't fit |
| P-104 | one record with Code P-104 and another whose Name is P-104 | a link to the record with Code P-104 (the key wins) |
| 12 | a record whose internal number is 12, and no Code or Name "12" | doesn't fit |

#### Scenario: Each link case
- **WHEN** a case above is read into a Link column
- **THEN** it is stored as that case says, or doesn't fit when it says so

### Requirement: Formulas
A formula cell MUST be read as the value it shows; a formula saved with no value, or an Excel error, doesn't fit.

| The cell holds | Stored |
|---|---|
| =B2*2, showing 240 | 240 |
| =B2*2, saved without a value | doesn't fit |
| an Excel error, such as #N/A | doesn't fit |

#### Scenario: Each formula case
- **WHEN** a case above is read
- **THEN** it is stored as that case says, or doesn't fit when it says so

### Requirement: Reasons a value doesn't fit
A value that doesn't fit MUST be reported as "<column>: “<value>” <reason>", or "<column>: <reason>" when the cell is blank, and grouped in the preview as "<column>: <reason> (<count>)". A row's value problems come before its table-rule problems (the last four cases below), each in column order, and the preview's groups follow the same order. The reasons are:

| Case | Reason |
|---|---|
| Text too long | is longer than 255 characters |
| Whole number with decimals | has decimals |
| Whole number, not a number | isn't a whole number |
| Number | isn't a number |
| Currency with too many decimals | has more decimals than <currency> allows |
| Percent | isn't a percentage |
| Date, Date & time | isn't a date |
| A date written as text in the other order | isn't a date in <order> order |
| Yes/No | isn't yes or no |
| Choices | isn't one of the options |
| Email | isn't an email address |
| URL | isn't a web address |
| Phone | isn't a phone number |
| Link, no match | matches no row in <table> |
| Link, two matches | matches more than one row in <table> |
| Formula | has no saved value |
| Excel error | is an Excel error |
| Currency in another currency | is in <currency>, not <currency> |
| A character that can't be stored, such as a null character | has a character that can't be stored |
| Required, blank | is blank |
| Key or unique, repeated in the file | is also in row <n> |
| Key or unique, already in the table | already exists |
| Key, no match when updating | matches no row in <table> |

#### Scenario: Each reason
- **WHEN** a value that doesn't fit, for a case in the list, is read
- **THEN** that case's reason is shown in this format

#### Scenario: A row with two bad cells
- **WHEN** row 17 has "n/a" in Rating and a blank Supplier name, which is required
- **THEN** it counts once as a row going to Rows to fix, with "Rating: “n/a” isn't a whole number; Supplier name: is blank"
