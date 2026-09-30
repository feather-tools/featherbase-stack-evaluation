# Tasks

Each task is built through every layer with tests named after its scenarios.

## 1. A clean workbook becomes a table
- [ ] 1.1 A workbook with one sheet; Header on row 1; Into a new table; Suggested types with samples; Everything fits; The new table opens with every row
- [ ] 1.2 Text is kept as it is: Leading zeros stay, Spaces are kept

Try it: upload a clean suppliers.xlsx; see the suggested types with samples;
rehearse ("40 will be added"); import; open the table and see 40 rows.

## 2. Messy files
- [ ] 2.1 A CSV file; A CSV with another encoding or separator; Several sheets; A file that can't be read; A file over the limit
- [ ] 2.2 A title above the header; I pick another row; No header row; Blank or repeated headers

Try it: upload a workbook with a title row and a hidden sheet, then a
semicolon CSV with "Café Noir"; see the right sheet list, header and names.

## 3. Suggestions and the review
- [ ] 3.1 Values that don't fit are counted; I change a type; I skip a column
- [ ] 3.2 Codes with leading zeros; Phone numbers; A column with few distinct values; Day or month first
- [ ] 3.3 A column that names records of another table; A key column with duplicates; The name is taken

Try it: upload a file with codes, phones, cities, day/month dates and a few
"n/a" ratings; check each suggestion and count; change Rating to Text.

## 4. Reading values
- [ ] 4.1 Numbers are read as they look (all scenarios)
- [ ] 4.2 Dates are read in one order per column (all scenarios)
- [ ] 4.3 Yes/No; Choices; Email, Phone and URL; Links; Formulas (all scenarios)
- [ ] 4.4 Text: Line breaks; An invisible control character

Try it: import a sheet with 12.5% cells, ₹ amounts, dates with and without
milliseconds, "chennai " and `"Bulk, loose", Urgent`; open the table and
compare each value with Excel.

## 5. Rehearsal and failures
- [ ] 5.1 Failing rows with reasons; I correct a failing cell; Every row fails; I cancel
- [ ] 5.2 Good rows import when others fail; Download the failed rows
- [ ] 5.3 Never lose or silently change a value (all scenarios)

Try it: import a file with "twelve", 3.5 and 12/25/2020 in the wrong columns;
see each listed by row number; fix one in the rehearsal; import; download
the failed rows and open them in Excel.

## 6. Into an existing table
- [ ] 6.1 Into an existing table; Columns match by name; A file column with no match; A table column missing from the file
- [ ] 6.2 Add new rows; Update rows that match the key column; Update the matches and add the rest; A blank cell keeps the value
- [ ] 6.3 Keys that don't match; The same key twice in the file; A large update

Try it: import a price list into Products; see Code chosen as the match;
confirm; check that only prices changed and the blank Discount kept its value.

## 7. Big imports and undo
- [ ] 7.1 A large file; An interrupted import
- [ ] 7.2 Undo a new table; Undo an update; A row changed since the import

Try it: import 50,000 rows and watch the progress; undo an update after
changing one of its rows by hand, and see that row listed as not undone.
