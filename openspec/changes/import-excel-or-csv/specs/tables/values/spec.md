# Values

## Purpose

How each column type reads a value from a file, so a value arrives exactly as the person sees it in Excel. Paste, the form and export follow the same rules.

## ADDED Requirements

### Requirement: Text is kept as it is
A Text or Long text value MUST be stored exactly as it is in the cell, except that line breaks are stored as a single line-feed character.

#### Scenario: Leading zeros stay
- **WHEN** a Text cell holds "00042"
- **THEN** "00042" is stored

#### Scenario: Spaces are kept
- **WHEN** a Long text cell holds "  two leading spaces"
- **THEN** the value is stored with both leading spaces

#### Scenario: Line breaks
- **WHEN** a Long text cell has a Windows line break (CR LF) or a lone CR between two lines
- **THEN** the two lines are stored separated by one line feed

#### Scenario: An invisible control character
- **WHEN** a cell holds a NUL character
- **THEN** that value doesn't fit, with the reason "contains a character that can't be stored"

### Requirement: Numbers are read as they look
A Number, Whole number, Currency or Percent value MUST be read as the number the cell shows, and MUST NOT fit when the column can't hold it exactly.

#### Scenario: Thousands separators
- **WHEN** Number cells hold "1,23,456.50" and "123,456.50" as text
- **THEN** 123456.5 is stored for both

#### Scenario: A percent cell
- **WHEN** an Excel cell formatted as a percentage shows 12.5%
- **THEN** a Percent column stores 12.5, shown as 12.5%

#### Scenario: Percent as text
- **WHEN** a CSV cell holds "12.5%"
- **THEN** a Percent column stores 12.5

#### Scenario: A currency cell
- **WHEN** a cell holds "₹1,23,456.00" or an Excel cell formatted in rupees shows ₹1,23,456.00
- **THEN** a rupee Currency column stores 123456.00

#### Scenario: A decimal in a Whole number column
- **WHEN** a Whole number cell holds 3.5
- **THEN** it doesn't fit; it is never rounded

#### Scenario: More decimals than the currency allows
- **WHEN** a rupee Currency cell holds 12.345
- **THEN** it doesn't fit; it is never rounded

#### Scenario: Too many digits
- **WHEN** a Number cell holds "12345678901234567.891"
- **THEN** it doesn't fit, because it has more than 15 significant digits

#### Scenario: A number too small to hold
- **WHEN** a Number cell holds "1e-400"
- **THEN** it doesn't fit; it never becomes 0

### Requirement: Dates are read in one order per column
A Date or Date & time value MUST be read as the date the cell shows; text dates in a column are all read in that column's day/month or month/day order, and a date that doesn't fit the order doesn't fit the column.

#### Scenario: An Excel date cell
- **WHEN** an Excel date cell shows 14/06/2024
- **THEN** 14 June 2024 is stored

#### Scenario: Text dates in day/month order
- **WHEN** a Date column in day/month order holds "03/04/2021" as text
- **THEN** 3 April 2021 is stored

#### Scenario: A date that doesn't fit the order
- **WHEN** a Date column in day/month order holds "12/25/2020"
- **THEN** it doesn't fit; it is never read as month/day

#### Scenario: An impossible date
- **WHEN** a Date cell holds "31/02/2020"
- **THEN** it doesn't fit

#### Scenario: Milliseconds are kept
- **WHEN** an Excel date-time cell holds 14/06/2024 09:45:07.250 under a format that shows only seconds
- **THEN** 09:45:07.250 is stored

#### Scenario: A time shown to the minute
- **WHEN** an Excel date-time cell shows 01/03/2026 09:15
- **THEN** 09:15:00 is stored, not 09:14:59

#### Scenario: A time with no time zone
- **WHEN** a Date & time cell holds "01/03/2026 09:15" with no time zone
- **THEN** it is read in my time zone, which the review shows

### Requirement: Yes/No accepts common spellings
A Yes/No value MUST accept yes/no, y/n, true/false and 1/0 in any letter case, and anything else doesn't fit.

#### Scenario: Common spellings
- **WHEN** Yes/No cells hold "Yes", "n", "TRUE" and "0"
- **THEN** yes, no, yes and no are stored

#### Scenario: Something else
- **WHEN** a Yes/No cell holds "maybe"
- **THEN** it doesn't fit

### Requirement: Choices match their options
A Single or Multiple choice value MUST match an option ignoring letter case and surrounding spaces; a Multiple choice cell lists options separated by commas, with an option that contains a comma in double quotes.

#### Scenario: Case and spaces are ignored
- **WHEN** a Single choice cell holds "chennai " and the column has the option "Chennai"
- **THEN** "Chennai" is stored

#### Scenario: Several options in one cell
- **WHEN** a Multiple choice cell holds "Red, Blue"
- **THEN** Red and Blue are stored

#### Scenario: An option with a comma
- **WHEN** a Multiple choice cell holds `"Bulk, loose", Urgent`
- **THEN** the two options "Bulk, loose" and "Urgent" are stored

#### Scenario: A value that isn't an option
- **WHEN** a Single choice cell holds "Pune" and the column has no such option
- **THEN** it doesn't fit

### Requirement: Email, Phone and URL keep their text
An Email, Phone or URL value MUST be stored as the text in the cell; Email and URL values must be well formed to fit.

#### Scenario: A phone number stays as written
- **WHEN** a Phone cell holds "+91 98000 40001"
- **THEN** "+91 98000 40001" is stored, never a number

#### Scenario: A malformed email
- **WHEN** an Email cell holds "kovai@"
- **THEN** it doesn't fit

### Requirement: Links match the other table's key
A value in a Link column MUST match a record of the linked table by its key column, or by its display column when it has no key column, ignoring letter case; text is never read as a record id.

#### Scenario: Match by key
- **WHEN** a link to Products holds "p-104" and Products' key column Code has "P-104"
- **THEN** the cell links to product P-104

#### Scenario: Two records match
- **WHEN** a link to Suppliers, which has no key column, holds "Acme" and two suppliers are named "Acme"
- **THEN** it doesn't fit, because it is ambiguous

#### Scenario: A number is not an id
- **WHEN** a link to Products holds "12" and no product's key is "12"
- **THEN** it doesn't fit, even though a product has the record id 12

### Requirement: Formulas give their value
A formula cell in a workbook MUST be read as the value it shows; text that merely starts with =, +, - or @ MUST be stored as that text.

#### Scenario: A formula cell
- **WHEN** an .xlsx cell holds the formula =B2*2 and shows 240
- **THEN** 240 is read

#### Scenario: Text that looks like a formula
- **WHEN** a CSV Text cell holds "=SUM(A1:A3)"
- **THEN** "=SUM(A1:A3)" is stored as text
