# Featherbase v2 on AdonisJS 7: Import from Excel or CSV

The change being built is `openspec/changes/import-excel-or-csv/` (the spec is
the authority on behaviour). How it is built:

- `design.md`: the module map and how imports run;
- `FRAMEWORK-USAGE.md`: framework choices and what is hand-rolled;
- `docs/spec-questions.md`: questions and their answers;
- `docs/progress.md`: a dated log with timings.

**Stack:**
- AdonisJS 7 (Inertia + React starter kit);
- Lucid on PostgreSQL 17;
- VineJS, the session guard and Bouncer;
- Drive (local disk);
- `@adonisjs/queue` on the database adapter;
- SheetJS (vendored);
- shadcn/ui and Tailwind CSS 4;
- Japa with Playwright.

## Setup from a fresh clone

You need Node.js 24 (`mise` gives it here) and PostgreSQL 17 on localhost:5432,
with a login that can create databases.

```sh
npm ci                       # SheetJS installs from vendor/, no network needed for it
cp .env.example .env         # then fill in DB_USER, DB_PASSWORD, DB_DATABASE and TEST_DB_PREFIX
node ace generate:key
HOST=localhost node ace migration:run
HOST=localhost node ace db:seed
npx playwright install chromium   # once, for the browser tests
```

`TEST_DB_PREFIX` names the throwaway test databases (`<prefix><random>`). Each
test run creates its own and drops it at the end.

**The `HOST=localhost` prefix.** This machine's shell exports `HOST`, so the
commands here set it to `localhost` explicitly. Leave it out where your shell
doesn't set `HOST`.

## Run it

Two processes, each in its own terminal:

```sh
HOST=localhost PORT=8102 npm run dev     # web server with HMR: http://localhost:8102
HOST=localhost npm run worker            # the queue worker that runs imports
```

The seeded people are Siraj (app admin), Sam and Asha, at
`siraj@example.com`, `sam@example.com` and `asha@example.com`. Their shared
development-only password is `DEV_PASSWORD` in
`database/seeders/main_seeder.ts`. The modules are Purchasing and Sales; Asha
may create tables in Purchasing.

## Test

```sh
HOST=localhost npm test                         # unit, functional and browser suites
HOST=localhost node ace test unit               # one suite
HOST=localhost node ace test --files=tests/unit/reading_cell_values/text.spec.ts
npm run typecheck && npm run lint
npm run trace                                   # scenarios against test names, both directions
```

- Test names are the spec's scenario names.
- Spreadsheets used by tests are written in code (`tests/support/workbook_builder.ts`).
- Functional and browser tests run a real queue worker in the test process
  (`tests/support/worker.ts`).

## Try each slice

Write the "Try it" spreadsheets into `tmp/try-it/`:

```sh
HOST=localhost npm run try-it
```

### Slice 1: a clean workbook becomes a table
1. Sign in as Siraj. On **Modules**, choose **Import a file** on Purchasing.
2. Choose `tmp/try-it/suppliers.xlsx` (40 rows: Name, Code, Rating, Active,
   Since). You go straight to the header row; row 1 is the header.
3. **Next**: the destination is a new table "Suppliers" in Purchasing.
4. **Next**: each column shows its suggested type and why, its first three
   values and "all 40 fit":

   | Column | Suggested type |
   |---|---|
   | Name, Code | Text |
   | Rating | Whole number |
   | Active | Yes/No |
   | Since | Date |

5. **Preview import**: "40 will be added"; the button reads "Import 40 rows".
6. Import. The page shows progress, then "40 added". **Open table** shows the 40
   records.

### Slice 2: every value type
1. Import `tmp/try-it/every-type.xlsx` into Purchasing.
2. On Columns, check each column's type and note:

   | Column | Type | Note |
   |---|---|---|
   | Discount | Percent (Excel 12.5% cells) | "1 decimal place, as most cells show" |
   | Amount | Currency | "₹, as most cells show" |
   | Since | Date (text dates) | "Dates read as day/month", because 25/12/2020 can only be day first |
   | City | Single choice | "chennai and Chennai merged as Chennai", with "Keep them apart" |
   | Website | URL | "https:// added to 10 links", with "Keep as written" |
   | Phone | Phone | "10 phone numbers tidied" and "Phones without a code read as India (+91)" |

3. Change the phone country to Sri Lanka: "044-2345 6789" becomes +94 44 2345 6789.
4. Import and open the table:
   - Discount shows 12.5%, stored as 12.5;
   - Amount shows ₹1,210.50;
   - City holds Chennai, never chennai;
   - Website holds https://acme.in;
   - Phone holds +91 44 2345 6789.

### Slice 3: messy files and the review
1. Import `tmp/try-it/messy.xlsx` into Purchasing.
2. "Which sheet?" lists Read me, Suppliers (chosen) and Archive, marked
   "hidden".
3. Row 3 is the header, because row 1 holds only a title. Click another row to
   see the change, then click row 3 again.
4. Destination: rename the table to "Vendors". Naming it after a table that
   already exists shows "Purchasing already has a table called …" with an
   "Import into …" button.
5. Columns: tick **Key** on Code. The card shows "1 repeated key": SUP-007 is
   in rows 8 and 20. Untick it, and set a column to "Link to <table>" to see
   its values matched against that table.
