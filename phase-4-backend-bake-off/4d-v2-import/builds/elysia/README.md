# Featherbase v2: Import from Excel or CSV (Elysia on Bun)

The Import change (`openspec/changes/import-excel-or-csv/`), built on Elysia, Drizzle,
pg-boss, Better Auth and a React + Vite + shadcn/ui front end. How it is built:
`design.md`. Framework choices: `FRAMEWORK-USAGE.md`. Open questions:
`docs/spec-questions.md`. Log: `docs/progress.md`.

## Set up from a fresh clone

Needs Bun 1.3, and PostgreSQL 17 on localhost:5432 with a login that can create databases.

```sh
bun install
cp <your env file> .env      # DATABASE_URL=postgres://…/fb2_elysia, TEST_DB_PREFIX=fb2_elysia_t_
echo "BETTER_AUTH_SECRET=$(openssl rand -hex 32)" >> .env
bun run db:migrate           # migrations in drizzle/; runtime tables t_<id> are never touched by them
bun run seed                 # Siraj (admin), Asha, Sam; modules Purchasing and Sales
```

`bun run seed` gives Siraj profile settings (India, IST, day/month); Asha and Sam use their browser's.
It also makes the Products table in Purchasing.
It generates `SEED_PASSWORD` into `.env` (gitignored) the first time; every seeded
person signs in with it: `siraj@featherbase.test`, `asha@featherbase.test`, `sam@featherbase.test`.

## Run

| Command | What it does |
|---|---|
| `bun run dev` | API on :8104 (with `--watch`) and Vite on :5204 (proxies `/api`). Open http://localhost:5204 |
| `bun run build && bun run start` | Production: one Bun process serves the API and the built app on :8104 |
| `FB_FAIL_IMPORT_AFTER_ROW=5000 bun run dev` | Every import fails after row 5,000 (to try "An interrupted import") |
| `FB_FAIL_IMPORT_ONCE_AFTER_ROW=5000 bun run dev` | Only the first import to reach row 5,000 fails, so **Run again** then finishes it |
| `FB_MEASURE=1 bun test test/technical/plan-speed.test.ts` | Times upload and plan on 50,000 × 20 cells (skipped otherwise) |
| `bun test` | API and module tests; one throwaway `fb2_elysia_t_…` database per run, dropped afterwards |
| `bun run test:e2e` | Playwright against the production build, on a free port with its own database; each person signs in once (sign-in is rate-limited) |
| `bun run trace` | Scenario ↔ test traceability (`--verbose` lists scenarios still without a test) |
| `bun run typecheck` | TypeScript over server, browser, tests and scripts |
| `bun scripts/try-files.ts` | Writes the files each slice's "Try it" uses into `try-files/` |
| `bun run db:generate` | A new migration after changing `src/server/db/schema.ts` |

The API document is at `/api/openapi`.
A column can be added to a table by hand with `POST /api/tables/:tableId/columns` (`{ name, type }`, needs the right to change columns); there is no screen for it yet.

## Try each slice

### Slice 1: a clean workbook becomes a table
1. `bun scripts/try-files.ts` writes `try-files/suppliers.xlsx` (40 suppliers: Name, Code, Rating, Active, Since).
2. `bun run dev`, open http://localhost:5204 and sign in as Siraj.
3. On Purchasing, choose **Import from a file** and pick `suppliers.xlsx`.
4. The header row step comes first (one sheet). **Next**: a new table "Suppliers" in Purchasing. **Next**:
   each column shows its type and why (Text, Text, Whole number, Yes/No, Date), three samples and "all 40 fit".
5. **Preview import** shows "40 will be added"; **Import 40 rows**; the summary says "40 added".
6. **Open table** shows the 40 records.

### Slice 2: every value type
1. `bun scripts/try-files.ts` also writes `try-files/every-type.xlsx`.
2. Import it (rename the table, say "Every type"). The review shows Percent, Currency, Date (text dates),
   Single choice, URL and Phone, with "₹, as most cells show", "Dates read as day/month",
   "chennai and Chennai merged as Chennai", "https:// added to 10 links", "10 phone numbers tidied" and
   "Phones without a code read as India (+91)" (Siraj's profile country), each with its override.
3. Import; the table shows 8.0%, ₹1,012.50, 25/12/2020, https://acme.in and +91 44 2345 6789.

### Slice 3: messy files and the review
1. Import `try-files/messy-suppliers.xlsx`. The sheet step picks "Suppliers" and lists "Archive" as hidden.
2. The header step picks row 3 (a title is in row 1); click row 4 and back to row 3 to see the rows left out.
3. Rename the table to Vendors. On the columns, tick **Key** on Code: "1 repeated key", and the preview says
   "29 will be added · 1 will go to Rows to fix" with "Code: is also in row 8 (1)".
4. Also try: a .jpg or a password-protected workbook (refused at upload), "My file has no header row",
   a name already taken in the module ("Import into …" is offered), searching for a table, and setting
   a column to "Link to <table>".

### Slice 4: rows to fix
1. Import `try-files/suppliers-to-fix.xlsx` (name the table, say "Suppliers to fix"). On the columns, set
   Rating and Quantity to Whole number and Notes to Text, and tick **Required** on Supplier name.
2. The preview says "14 will be added · 6 will go to Rows to fix", with the reasons grouped.
3. Import; the summary links "6 sent to Rows to fix". The table's tab says "Rows to fix (6)".
4. Fix row 5's Rating by hand (type 3, Enter): it joins the table. Use **Round all 2**, **Fill all with…**
   "Unknown" and **Make Notes Long text**. Hover an edited cell to see the file's original value.
5. Filter by import or problem, discard a row with a reason (it shows under Discarded), and
   **Export these rows**.
6. "Add Pune as an option" needs a column with fixed options: see slice 5.

### Slice 5: into an existing table
The seed makes **Products** in Purchasing (Code is the key; City is a choice of Chennai and Mumbai;
Asha can edit it, Sam can only view it).
1. Import `try-files/price-list.xlsx`. Products is chosen (all three columns match), and the
   **Map and mode** step says "Update matching rows" on Code, "Chosen because Code is the key column."
2. The preview says "10 will be updated" and "10 rows will be updated. Undo can't restore their old
   values." Import; the table shows the new prices, and P-104 keeps its Discount (its cell was blank).
3. Import `try-files/new-products.xlsx` with "Update matching rows and add the rest": P-202 and P-203
   (Pune) wait. In Rows to fix, **Add Pune as an option** adds both.
4. Also try: mapping a file column to another table column, "Add as a new column", a table with no key
   (you're asked which unique column to match on), and an update of more than 1,000 rows (type the
   count to start).

### Slice 6: history and undo
1. Import `try-files/suppliers.xlsx` into a new table, open it, and open its **Imports** tab: the line
   shows the file, who, when, the counts and Done, with **Download file** and **Undo**.
2. **Undo** says "This removes <table> and its 40 rows." Confirm: the table goes to the trash, and the
   line says "Undone by Siraj, <day> <month> <time>".
3. **Trash** lists it; **Restore** brings it back.
4. **Remove table** on another table, then the app's **Imports** page (admins only) still lists its
   imports, marked "table removed".
5. Undoing an import into Products removes only the rows it added; its updates stay, and the warning
   says so.

### Slice 7: rights, people and large imports
1. **Who can import.** Sign in as Sam (he can only view Products) and import `try-files/price-list.xlsx`:
   Products isn't offered, and he's told "You can't create tables in any module, and no table you can
   import into matches this file." Sign in as Asha (she can add and edit Products, not change its
   columns) and import `new-products.xlsx` into Products: all three modes are offered, but "Add as a new
   column" isn't. There is no access screen yet; other rights are tried in `test/spreadsheet-import/who-can-import.test.ts`.
2. **Assign and discuss.** Import `suppliers-to-fix.xlsx` as in slice 4. In Rows to fix, tick rows and
   **Assign** them to Asha (Sam isn't offered: he can't fix). Filter by person. Sign in as Asha: **Assigned
   to me** lists them under the table. Sign in as Sam: he can comment on a row but not edit it.
3. **A large import.** Import `try-files/fifty-thousand.xlsx` into a new table: the line shows
   "Queued", then "<n> of 50,000 imported", then "50,000 added". Close the tab while it runs: the
   table's Imports tab has the summary afterwards.
4. **Interrupted, then Run again.** Start `FB_FAIL_IMPORT_ONCE_AFTER_ROW=5000 bun run dev` and import
   `try-files/ten-thousand.xlsx`: "Interrupted: The import stopped before it finished. Nothing was
   saved." and no table is made. **Run again** finishes it ("10,000 added") and is no longer offered.
   Or stop the server (Ctrl-C twice) during the 50,000-row import and start it again: the line says
   "The server stopped during the import. Nothing was saved." within about 15 seconds.

Automations (7.3) wait for the coordinator.

## Layout

```
src/shared/       wording (every quoted sentence), display, normalise, types: used by server and browser
src/server/       spreadsheet, cells, designs, access, records, imports, rows-to-fix, http, db
src/web/          React app: pages/import/* is the wizard
test/             bun:test, one file per requirement; tests are named after scenarios
e2e/              Playwright, one spec per slice's "Try it"
drizzle/          migrations (0000 creates fb_norm, the SQL twin of shared/normalise.ts)
vendor/           SheetJS 0.20.3 tarball (the npm registry copy stops at 0.18.5)
spikes/           phase-1 throwaway checks behind the design's choices
```
