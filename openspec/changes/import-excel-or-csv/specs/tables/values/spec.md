# Values

## Purpose

How each column type reads a cell from a file: by the value the cell holds, never altered by how Excel formats it, rounded only the way Excel itself rounds (15 significant digits for numbers, milliseconds for times). A CSV value is text and follows the same rules. A value fits when its column can hold it; one that doesn't fit is handled by `tables/import`. Quoted text in a THEN is the exact wording shown.

## ADDED Requirements

### Requirement: Text
A Text or Long text column MUST store the cell's text as it is, except that spaces around a Text value are trimmed and I'm told:

| Column | The cell holds | Stored |
|---|---|---|
| Text | 00042 | "00042" |
| Text | "  Acme Traders " | "Acme Traders" |
| Long text | two lines, "Main road" and "Chennai" | the two lines |
| Text | a number cell 42 formatted as 00042 | "00042" (a number cell going into Text stores the text Excel shows) |
| Text | 300 characters | doesn't fit (Text holds up to 255) |

#### Scenario: Each Text case
- **WHEN** a cell from a row of the table is read into its column
- **THEN** that row's Stored value is stored

#### Scenario: I'm told about trimmed spaces
- **WHEN** 12 Text values had spaces around them
- **THEN** the review says "12 values had spaces around them; trimmed"

#### Scenario: I keep the spaces
- **WHEN** I choose "Keep them"
- **THEN** those 12 values are stored with their spaces

### Requirement: Numbers and currency
A Number or Currency column MUST store the number the cell holds, and take the decimal places, and for Currency the currency, from the cell's format:

| Column | The cell holds | Its format shows | Stored | Shown |
|---|---|---|---|---|
| Number | 12.345 | 12.35 | 12.345 | 12.35 |
| Number | 0.30000000000000004 (from =0.1+0.2) | 0.3 | 0.3 | 0.3 |
| Currency | 1234.5 | ₹1,234.50 | 1234.50 | ₹1,234.50 |

#### Scenario: Each number and currency case
- **WHEN** a cell from a row of the table is read into its column
- **THEN** that row's Stored and Shown values result

#### Scenario: I change the decimal places
- **WHEN** I change the new column's decimal places from 2 to 3
- **THEN** 12.345 is shown as 12.345

### Requirement: Percent
A Percent column MUST store the percentage the cell shows, and take its decimal places from the cell's format:

| The cell holds | Its format shows | Stored | Shown |
|---|---|---|---|
| 0.125 | 12.5% | 12.5 | 12.5% |
| 0.125 | 12.50% | 12.5 | 12.50% |

#### Scenario: Each Percent case
- **WHEN** a cell from a row of the table is read into a Percent column
- **THEN** that row's Stored and Shown values result

### Requirement: Dates and times
A Date or Date & time column MUST store the date and time the cell holds, taking only its display from the cell's format:

| Column | The cell holds | Its format shows | Stored | Shown |
|---|---|---|---|---|
| Date | 14 June 2024 | 14/06/2024 | 14 June 2024 | 14/06/2024 |
| Date & time | 14 June 2024 09:45:07.250 | 14/06/2024 09:45 | 14 June 2024 09:45:07.250 | 14/06/2024 09:45 |
| Date & time | 1 March 2026 09:14:59.9999 | 01/03/2026 09:15 | 1 March 2026 09:15:00.000 | 01/03/2026 09:15 |

#### Scenario: Each date and time case
- **WHEN** a cell from a row of the table is read into its column
- **THEN** that row's Stored and Shown values result

### Requirement: Dates written as text
A column of dates written as text MUST be read in one order for the whole column, worked out from its values and shown to me, and a value that doesn't fit that order doesn't fit:

| The column's text dates | Order used | "11/02/2021" is stored as |
|---|---|---|
| "11/02/2021", "25/12/2020" | day/month | 11 February 2021 |
| "11/02/2021", "12/25/2020" | month/day | 2 November 2021 |
| "11/02/2021", "03/04/2021" (every one could be either) | my own date order | 11 February 2021 when mine is day/month |
| "25/12/2020", "12/25/2020", "26/12/2020" | the order most values fit (day/month) | "12/25/2020" doesn't fit |

My own date order is my profile setting, or my browser's when I have none.

#### Scenario: Each text-date case
- **WHEN** a column holds a row's text dates
- **THEN** that row's order is used and "11/02/2021" is stored as shown

#### Scenario: I see the order
- **WHEN** a column's dates are read in day/month order
- **THEN** the review shows "day/month" for that column

#### Scenario: I change the order
- **WHEN** I change that column to month/day
- **THEN** "11/02/2021" is stored as 2 November 2021, and "25/12/2020" doesn't fit

### Requirement: Yes/No
A Yes/No column MUST read these values in any letter case, and anything else doesn't fit:

| The cell holds | Stored |
|---|---|
| an Excel TRUE cell, Yes, Y, 1, true | yes |
| an Excel FALSE cell, No, N, 0, false | no |
| maybe | doesn't fit |

#### Scenario: Each Yes/No case
- **WHEN** a cell from a row of the table is read into a Yes/No column
- **THEN** that row's Stored value is stored

### Requirement: Choices
A Single or Multiple choice column MUST match a value to its option ignoring letter case, with the option's spelling stored; a Multiple choice cell lists options separated by commas:

| Column | The cell holds | Stored |
|---|---|---|
| Single choice | Chennai | Chennai |
| Single choice | chennai | Chennai |
| Multiple choice | Red, Blue | Red and Blue |

For a new table, spellings that differ only in letter case become one option, with the most common spelling.

#### Scenario: Each choice case
- **WHEN** a cell from a row of the table is read into its column
- **THEN** that row's Stored value is stored

#### Scenario: I'm told about merged spellings
- **WHEN** a new table's City holds "Chennai" 9 times and "chennai" twice
- **THEN** the review says "chennai and Chennai merged as Chennai"

#### Scenario: I keep spellings apart
- **WHEN** I choose "Keep them apart"
- **THEN** "Chennai" and "chennai" are two options

### Requirement: Email, URL and Phone
An Email, URL or Phone column MUST store the cell's text, completing a URL and tidying a phone number into one international layout, and telling me:

| Column | The cell holds | Stored |
|---|---|---|
| Email | a@acme.in | a@acme.in |
| Email | kovai@ | doesn't fit |
| URL | https://acme.in | https://acme.in |
| URL | acme.in | https://acme.in |
| Phone | +91 98000 40001 | +91 98000 40001 |
| Phone | 044-2345 6789 | +91 44 2345 6789, using my country when the number has no country code |

My country is my profile setting, or my browser's when I have none.

#### Scenario: Each email, URL and phone case
- **WHEN** a cell from a row of the table is read into its column
- **THEN** that row's Stored value is stored

#### Scenario: I'm told what was completed
- **WHEN** 14 URLs had no https:// and 6 phone numbers were tidied
- **THEN** the review says "https:// added to 14 links" and "6 phone numbers tidied"

#### Scenario: I keep them as written
- **WHEN** I choose "Keep as written" for the phone numbers
- **THEN** "044-2345 6789" is stored as written

### Requirement: Links
A Link column MUST match a value to a record of its linked table by the key column, or by the display column when that table has no key, ignoring letter case; it never matches the hidden record id:

| The cell holds | The linked table has | Stored |
|---|---|---|
| P-104 | key column Code with P-104 | a link to P-104 |
| p-104 | key column Code with P-104 | a link to P-104 |
| Acme Traders | no key column; display column Name with Acme Traders | a link to Acme Traders |
| Acme | no key column; two records named Acme | doesn't fit |
| 12 | a record with id 12 and no key "12" | doesn't fit |

This applies to a column that is already a Link, or that I set to "Link to…" on the review.

#### Scenario: Each link case
- **WHEN** a cell from a row of the table is read into a Link column
- **THEN** that row's Stored value results

### Requirement: Formulas
A formula cell MUST be read as the value it shows; a formula saved with no value doesn't fit:

| The cell holds | Stored |
|---|---|
| =B2*2, showing 240 | 240 |
| =B2*2, saved without a value | doesn't fit |

#### Scenario: Each formula case
- **WHEN** a cell from a row of the table is read
- **THEN** that row's Stored value results

### Requirement: Reasons a value doesn't fit
A value that doesn't fit MUST be reported as "<column>: “<value>” <reason>", with these reasons:

| Column | Reason |
|---|---|
| Text | is longer than 255 characters |
| Whole number | isn't a whole number |
| Number | isn't a number |
| Currency | has more decimals than <currency> allows |
| Percent | isn't a percentage |
| Date, Date & time | isn't a date |
| Dates written as text | isn't a date in <order> order |
| Yes/No | isn't yes or no |
| Choices | isn't one of the options |
| Email | isn't an email address |
| URL | isn't a web address |
| Phone | isn't a phone number |
| Link | matches no <table> · matches more than one <table> |
| Formula | has no saved value |

#### Scenario: A reason as shown
- **WHEN** Rating, a Whole number column, receives "n/a"
- **THEN** the reason is "Rating: “n/a” isn't a whole number"
