# V2 build brief: Import from Excel or CSV

You are building one implementation of Featherbase v2's first real change,
from scratch, on one stack. A second builder is doing the same on another
stack, and the two will be compared. The point is to find out which stack
gives a correct, well-designed result with the best UX. **Correctness and
code quality matter more than speed.**

## The spec: read all of it before anything else
In your checkout, `openspec/`:
- `config.yaml` (binding rules) and `CONVENTIONS.md`.
- `changes/import-excel-or-csv/`:
  - proposal.md;
  - data-model.md;
  - research.md;
  - tasks.md;
  - prototype.html (open it);
  - the three specs in `specs/tables/`: spreadsheet-import, reading-cell-values and rows-to-fix.

The spec is the only authority on behaviour. Requirement text is a summary;
**scenarios are what is enforced.** Each scenario becomes at least one test
named exactly after it. Quoted text in a THEN is exact wording; `<…>` varies.
The owner's decisions behind the spec are in
`/Users/siraj/Desktop/NonDropBoxProjects/featherbase-stack-evaluation/review/import-decisions-2026-10-01.md`.
Don't re-argue them.

If the spec is unclear, contradicts itself, or misses something you need,
don't guess and don't silently decide. Write the question in
`docs/spec-questions.md` with your proposed answer, carry on with work that
doesn't depend on it, and raise it in your next report.

## Scope
- **Build:** the Import change, slice by slice in `tasks.md` order.
- **Also build a thin foundation, only as far as Import needs it** (the spec's
  "Depends on"):
  - sign-in and users;
  - per-table roles: viewer, editor (add and edit records), column-changer,
    owner, plus an app admin;
  - modules, tables and columns, with types, required, unique, default, key
    column, display column and decimal places. Each table is a real database
    table, created at runtime;
  - records with a version number, comments and history;
  - a trash for tables;
  - profile settings: time zone, date order, country;
  - a read-only table view (rows, plus the Imports and Rows to fix tabs), so
    every "Try it" can be done.
- **Not in scope:** editing records in a grid, the table designer UI beyond
  what the import review screen needs, and anything else not listed.
  Automations don't exist yet, so tasks.md 7.3 waits.

## How to build
1. **Framework first.** Use your framework's own facilities and the
   community's agreed way before writing anything yourself: routing,
   validation, ORM and migrations, auth, authorization, queues or jobs, file
   storage, testing. Read the framework's official docs (and its llms.txt and
   official agent skills or MCP where they exist) before choosing. Record
   every choice, and anything you hand-rolled with the reason, in
   `FRAMEWORK-USAGE.md`.
2. **Deep modules.** Code quality is very important. Design deep modules: a
   small, simple interface hiding a lot of behaviour, not many shallow
   pass-through layers. For example:
   - one value reader per column type behind a single "read this cell into
     this column" interface;
   - one import pipeline (parse → map → check → preview → apply) whose callers
     never see its steps;
   - one row-save path, used by import and by rows to fix alike.

   Use the `codebase-design` skill for the vocabulary and the `tdd` skill for
   the loop. Avoid shallow wrappers, god files and duplicated rules.
3. **Design before code: phase 1.** Write `design.md`:
   - the module map, with each module's interface;
   - how files are parsed (and with which library);
   - how a 50,000-row import runs (request or background job), and how
     progress is reported;
   - transactions: why an interrupted import leaves nothing, and why a row is
     never half-saved;
   - versions and concurrency: a table changed after the preview, two people
     at once;
   - where original files are stored;
   - how permissions are enforced at every entry point;
   - how runtime tables and columns are created safely;
   - which UI kit is used (shadcn/ui + Tailwind CSS).

   **Then stop and report.** No product code before the design is reviewed.
4. **Test-first vertical slices.** For each task: write the scenario's test,
   see it fail, make it pass, then refactor. Build each slice through every
   layer. One commit per task, then run the slice's "Try it" yourself in a real
   browser.
5. **Checkpoints.** Stop and report after slices 1, 4 and 7. An independent
   verifier checks each from a fresh clone before you go on, and you fix what
   it finds first.
6. **Probe the hard parts from the start:**
   - two people importing or fixing at once;
   - a table changed after the preview;
   - a forced failure mid-import;
   - real Excel cells (percent, currency, dates with milliseconds, formulas,
     error cells);
   - the browser closed mid-import.

   The previous builds failed on stale data and versions.
7. **README:** setup from a fresh clone, dev and test commands, and how to try
   each slice. Keep `docs/progress.md` as a dated log with timings.

## Environment and safety
- Your checkout and branch are given below. Commit on your branch. Never push.
  Never touch any other repository, checkout or worktree.
- **Database:** your own login and database; credentials are in the env file
  named below. Never print credentials. Create throwaway test databases only
  with the given prefix, and drop them when done.
- Use free ports (let the OS choose for tests). Never stop processes you didn't
  start. Don't install global tools without saying so in your report.
- Postgres 17 is on localhost:5432. Node is managed by mise; Bun is installed.

## Reports
Report at each stop:
- what was done, with commit hashes;
- the test commands and their results;
- what you checked in the browser;
- open spec questions;
- anything hand-rolled, and why;
- time spent.
