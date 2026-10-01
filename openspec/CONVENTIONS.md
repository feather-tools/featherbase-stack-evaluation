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

`changes/import-excel-or-csv` is the reference change. What to look at:

- **Requirements in the order a user meets them,** happy path first:
  `specs/tables/import/spec.md`, from "Choose a file" to "Undo an import".
- **A rule shared by many features lives once:** `specs/tables/values` holds
  how each type reads a value, one small table per type.
- **A separate job gets its own feature and screen:** rows that don't fit wait
  in `specs/tables/needs-fixing`, not inside the import.
- **A table with one scenario that covers each of its rows:** "Each Percent case".
- **Every default the app chooses has a scenario that shows it and one that
  overrides it:** "I see the order", then "I change the order".
- **Tasks as vertical slices,** each ending with "Try it:": `tasks.md`.

## 5. Traceability

Every scenario has a test named after it, and every test names its scenario.
The verifier checks both directions and lists anything built that no scenario
describes.
