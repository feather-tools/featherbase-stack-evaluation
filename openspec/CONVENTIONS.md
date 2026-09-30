# Spec conventions

`config.yaml`, beside this file, tells agents what each file holds and the
rules they follow. This document adds what that file can't: how the levels map
to traditional terms, where shared parts go, and a worked example.

## 1. Traditional terms

| Traditional | Becomes | Example |
|---|---|---|
| Subsystem | Domain (also called area or module) | `tables/` |
| A job a user does | Feature | `tables/import`: one feature for .csv and .xlsx, because it is one job; format differences are requirements inside it |
| Screen, or a step of a wizard | Requirement | "Find the header row" |
| Action on a screen | A scenario of that screen's requirement; a requirement of its own when it is big | "I skip a column"; "Update rows that match" |
| Report | Requirement | "Download the failed rows" |
| Business rule no screen shows | Requirement, with a scenario for each place it applies | "Never lose or silently change a value" |
| Entities and fields | `data-model.md` | Suppliers: name, code, city… |

## 2. Shared parts

| Shared across | Goes in | Example |
|---|---|---|
| Scenarios of one requirement | A scenario of its own; the requirement text may summarise it | "Values that don't fit are counted" |
| Requirements of one feature | A business-rule requirement | "Good rows import even when others fail" |
| Features | A shared feature in the same domain | `tables/values`: how each type reads and writes a value, used by import, paste, the form and export |

## 3. What lasts

On archive, a change's specs merge into `openspec/specs/`, the current truth.
A current copy of each domain's data model is kept beside its specs. Proposal,
design, tasks, research and prototypes stay with the archived change.

## 4. Worked example: Import

`specs/tables/import/spec.md`, requirements in the order a user meets them,
scenarios by name (happy path first):

1. **Choose a file** — A workbook with one sheet · Several sheets · A CSV file ·
   A file that isn't a spreadsheet
2. **Find the header row** — Header on row 1 · A title above the header · I pick
   another row
3. **Review the columns** — Suggested types with samples · Values that don't fit
   are counted · I change a type · I skip a column
4. **Rehearse the import** — Everything fits · Failed rows listed with reasons
5. **Import** — The new table opens with every row · Good rows import when
   others fail · Download the failed rows · A large file
6. **Import into an existing table** — Add new rows · Update rows that match the
   key column · A blank cell keeps the value · Keys that don't match are
   reported
7. **Never lose or silently change a value** (business rule) — one scenario per
   step where a value could be lost

How a value is read (leading zeros, percentages, currency, day/month dates,
phone numbers) is shared with paste, the form and export, so it lives in
`specs/tables/values`.

A task for step 3:

```
## 3. Review the columns
- [ ] 3.1 Suggested types with samples, with tests
- [ ] 3.2 Values that don't fit are counted, with tests
Try it: upload suppliers.xlsx; Rating shows Whole number and "2 of 40 don't
fit"; change City to Single choice.
```

## 5. Traceability

Every scenario has a test named after it, and every test names its scenario.
The verifier checks both directions and lists anything built that no scenario
describes.
