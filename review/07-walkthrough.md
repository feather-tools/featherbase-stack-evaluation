# Change 07 walkthrough — spec review, both stacks side by side

About 30–40 minutes. Do each step in **Elysia** and then **AdonisJS**.
Each step names the spec requirement it reviews. For each, note two things:
- **Spec:** is the requirement right? (keep / change / add)
- **Build:** which stack did it better, and what felt wrong?

Previews: **Elysia http://localhost:8123** (accepted 07, a152cb7) and **AdonisJS http://localhost:8121** (latest 07, 4adee66). Logins: `secrets/review07-users.txt` (owner@example.com and sam@example.com in each). Details in `previews/README.md`.
Files to use: `previews/review-files/`.

Spec: `spec/openspec/changes/07-tables/` — proposal (Data, Rules at a
glance) and `specs/tables/spec.md`. Verification records:
`runs/07/elysia/VERIFY*.md` and `runs/07/adonis/VERIFY*.md`.

---

## 1. Import from Excel — *"Import from Excel"*
Create a table from `suppliers-messy.xlsx`.
- The sheet choice: it should ask, and not use "Notes".
- The header row: it should be found on row 3 (rows 1–2 are a title).
- Suggested types. Codes with leading zeros → Text; phones → Phone;
  Discount → Percent at 12.5 (not 0.125); Credit limit → Currency;
  Since → Date with a day/month order shown; Rating → Whole number with
  "2 don't fit".
- The dry run: good rows import, failed rows are listed by spreadsheet row
  number, and the failed-rows download works.

*Traps the verifiers caught here (now fixed):* phones turned into numbers,
percentages ×100, 12/03 read as 3 December, 00042 → 42, rows past 50,000
silently dropped.

## 2. Design a table on screen — *"One designer, three ways in"*
Create "Orders" empty, then try the pasted-header-row way. Add a column of each
kind you care about. Business type names only? Required / unique / default?

## 3. Edit like a spreadsheet — *"Edit like a spreadsheet"*
In Suppliers:
- arrows, Tab, Enter and Escape;
- **type straight into** a cell of each kind (Text, Long text, Number, Choice, Link);
- copy a 3×4 block from Excel and paste it, including past the last row;
- type "four" into Rating: it should stay, flagged;
- undo.

*Traps caught:* typed text scrambled ("ello worldH"), a choice cell emptied by
Enter.

## 4. Two people at once — *"Saves never overwrite someone else's change"*
Sign in as Sam in a private window. Both of you edit the same supplier's
Rating. Do you see both values and get to choose?

## 5. Filter, sort, hide, search — *"Filter, sort, hide and search"*
Filter Active is Yes, sort Rating then Name, hide Phone, search. Leave and come
back: is your arrangement remembered?

## 6. The record form — *"A form for every record"*
Open a supplier:
- the right control for each field, and inline errors;
- add a comment;
- check the history;
- New record;
- close with Escape: where does focus go?

## 7. Change a column's type — *"Change a table without losing data"*
Change Rating (Whole number) → Text and back; change Since (Text) → Date.
- A rehearsal with counts should appear before anything changes.
- Values that don't fit are kept, flagged.

(Change 08 goes much deeper here; this is 07's basic version.)

## 8. Import into an existing table — *"Import into an existing table"*
Import `prices-update.xlsx` into Suppliers, matching on Code.
- Only matched rows change; the blank cell leaves the value alone.
- Unmatched codes are reported.

(From change 08, the **key column** makes Code the default match.)

## 9. Export and back — *"Export"*
Filter, then export .xlsx and .csv. Open both in Excel or Numbers:
- exact values;
- no ₹ or % in the CSV;
- dates right.

Re-import the export: it should report 0 changes.

## 10. Links between tables — *(Data block: "Link to another table")*
Create Orders from `orders.csv`, and make Supplier a link to Suppliers.
- Does it match by name, and flag the ones it can't match?
- Open an order: can you get to its supplier?

## 11. Look and feel — *ENGINEERING › UI*
Light and dark (avatar menu), a narrow window, keyboard only for a minute.
Which feels more like a product you'd give your users?

## 12. The API — *technical "Every table has an API"*
Optional: `/api/openapi.json` on each. Is a new table there at once?

---

## After the walkthrough

Tell me per step: spec changes (keep / change / add), and which stack won.
I record spec changes as S-entries and decisions as D-entries. The winners feed
the comparison report's "What users see and feel" dimension.
