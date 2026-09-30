# Spec conventions

How we write, build and verify product specs. We use OpenSpec;
`openspec/config.yaml` gives agents the purpose of each file and the few
rules they need, and this document explains the reasoning.

## 1. How we think about requirements

| Level | In traditional terms | In OpenSpec | Example |
|---|---|---|---|
| **Area** | A subsystem, one vocabulary | A folder under `specs/` | `tables/` |
| **Feature** | One job a user does | A capability: `specs/<area>/<feature>/spec.md` | `tables/import` |
| **Requirement** | A screen or wizard step, a big action, a report, or a business rule | `### Requirement:` | "Find the header row", "Never lose a value" |
| **Scenario** | A test case: one step, the happy path, or an edge case | `#### Scenario:` | "A title above the header" |

A feature is a job a user would name: "import my supplier list" is one job
whether the file is .csv or .xlsx, so it is one feature. Differences between
formats become requirements or scenarios inside it.

Function points map onto requirements:

| Traditional | Becomes |
|---|---|
| Screen, or a step of a wizard | One requirement |
| Action on a screen | A scenario of that screen's requirement; a requirement of its own when it is big ("Update rows that match") |
| Report | A requirement |
| Business rule no screen shows | A requirement of its own, with a scenario for each place it applies |
| Data (entities, fields) | The data model (§4) |

### Requirement text and scenarios

- **Requirement text** is a summary for people: one or two plain sentences
  saying what the user can do or what always holds. It carries one MUST,
  because OpenSpec requires it. It is not enforced on its own, so it says
  nothing a scenario doesn't prove.
- **Scenarios** are what is enforced. Each is one concrete case in WHEN/THEN
  with exact values and an exact expected result, and each becomes one test
  named after it. The happy path comes first; edge cases follow, each named
  after its situation ("A title above the header", not "Header edge case").

### Shared parts

| Shared across | Goes in | Example |
|---|---|---|
| Scenarios of one requirement | A scenario of its own in that requirement; the requirement text may summarise it | "Values that don't fit are counted" |
| Requirements of one feature | A business-rule requirement in that feature | "Good rows import even when others fail" |
| Features | A shared feature in the same area | `tables/values`: how each type reads and writes a value, used by import, paste, the form and export |

## 2. What goes where

| File | Holds | Lasts |
|---|---|---|
| `proposal.md` | Why the change exists, what it covers and leaves out, the capabilities it adds or modifies, and **Rules at a glance** (3–6 lines naming its business rules). Links research and prototype | Archived with the change |
| `research.md` | How other products solve it, options weighed, sources | Archived with the change |
| `prototype.html` | One or more clickable prototypes of the change's screens or reports | Archived with the change |
| `data-model.md` | Tables, fields, constraints and relationships (§4) | A current copy is kept per area |
| `specs/…/spec.md` | Behaviour: requirements and scenarios, as ADDED / MODIFIED / REMOVED | Merged into `openspec/specs/` on archive: the current truth |
| `design.md` | How one stack builds it: libraries, schema, framework facilities, trade-offs. Written by each builder, never synced between stacks | Archived with the change |
| `tasks.md` | The order of work, as vertical slices (§5) | Archived with the change |

Behaviour has three homes:

| Layer | Holds | Checked by |
|---|---|---|
| **Feature specs** | What a person can do | Tests named after scenarios |
| **Technical spec** (`specs/technical/`) | Technical behaviour users feel but wouldn't ask for | Tests named after scenarios |
| **ENGINEERING.md**, in sections | Everything else that must hold: framework use, UI conventions, setup | A reviewer, section by section |

A rule goes in the technical spec only if all three hold: an agent got it
wrong or flagged it; a request, a browser or a restart can prove it; users
feel it. Otherwise it is an ENGINEERING.md review item.

Visual style (colours, spacing) is not specified; if sameness matters, use a
shared design-token file.

## 3. The evidence rule

A line belongs in a spec or a guideline only if an agent broke it, misread it
or flagged it as missing, or it proved useful in practice. Each such line
cites its incident, in the guideline itself or in the spec changelog. No
speculative rules. Rules that can only be seen by reading code are review
items, not requirements.

## 4. The data model

Plain words where they are clear; standard database terms where they are more
precise. No framework or ORM syntax: that belongs in each stack's design.md.

| Use | Avoid |
|---|---|
| `text`, `integer`, `decimal(12,2)`, `boolean`, `date`, `timestamp with time zone` | `varchar(255).notNull()`, `@column.dateTime()` |
| required, unique, default: false, links to Suppliers (many to one) | Constraint names, index definitions, migration code |
| A note where the type alone isn't clear: "`decimal` — money, 2 places" | Implementation reasons |

Screens use business words ("Whole number", "Yes/No", "Date & time"); the
data model uses the technical ones.

## 5. Tasks as vertical slices

Each task is one requirement, or a group of its scenarios, built through every
layer (database, API, screen, tests), so it works on its own when it is done.
Happy-path slices come first, edge-case slices after. Tasks are not ordered by
layer.

Each task ends with **Try it:** the steps a person takes in the running app to
see that slice working.

```
## 3. Review the columns
- [ ] 3.1 Suggested types with samples, with tests
- [ ] 3.2 Values that don't fit are counted, with tests
Try it: upload suppliers.xlsx; Rating shows Whole number and "2 of 40 don't
fit"; change City to Single choice.
```

## 6. Worked example: Import

`specs/tables/import/spec.md`, requirements in the order a user meets them,
scenarios by name only (happy path first):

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

## 7. Writing style

- Plain user language, brief. Requirement text in one or two sentences.
- Scenarios of one or two lines, with concrete values ("Buy milk").
- No implementation words in feature specs (routes, tables, frameworks).
- No requirement that only restates what other scenarios already prove.

## 8. Traceability

- Every scenario has at least one test named after it, and every test names
  the scenario it proves. ENGINEERING.md rules are checked by review, and
  probed by the verifier where they can be.
- Extras (behaviour built beyond the spec) are kept. Each is classified:
  belongs to a later change, polish, or adopted into the current spec. Only
  behaviour that contradicts the spec is a defect. Builders raise extras in
  the design discussion rather than just building them.
- Every verification audits both ways: spec → tests, tests → spec, and
  implemented but unspecified.

## 9. ENGINEERING.md sections

Add a section only when its first evidenced rule appears.

| Section | Covers | Typically first needed |
|---|---|---|
| Framework | Use framework facilities first; FRAMEWORK-USAGE.md | First change |
| Security | Errors hide internals; input handling; auth and sessions | First change |
| UI | Accessible names; shared interaction conventions | First UI change |
| Setup | README works from a fresh checkout; reproducible commands | First runnable change |
| Data | Upgrades keep data; backups; startup never resets | First schema change on populated data |
| API | JSON conventions, error shape, published contract, validation | When the API becomes a contract |
| Reliability | Conflicts, lost replies, retries, outages | When concurrency or failure handling arrives |
| Accessibility | Screen readers, focus, zoom, contrast, small screens | When usability is addressed |
| Performance | Response times, large data | Only when a target exists |

Split a section when a reviewer needs different expertise for part of it;
merge two when they are always reviewed together.

## 10. Lifecycle of a change

1. **Propose:** proposal, research, prototype, data model and specs.
2. **Discuss:** the builder walks the owner through the design (framework
   facilities, anything hand-rolled, trade-offs); the agreed design goes into
   design.md.
3. **Edit the spec:** the builder proposes wording, the owner agrees, and the
   edit is logged and carried to the shared spec. Every rewrite is diffed
   against the previous version so nothing is dropped silently.
4. **Build** slice by slice, with tests named after scenarios.
5. **Verify independently:** fresh clone, documented commands, every scenario
   exercised, the two-way audit.
6. **Archive:** once accepted, the change is archived so `openspec/specs/`
   holds the current truth.

At the end of every round (a change accepted on every stack in play), revisit
these conventions and record the outcome in the log, even if it is "no
change".

## 11. Amendment log

- 2026-09-29 — First version, from change 01 on AdonisJS and decisions
  D32–D52.
- 2026-09-29 — Cross-cutting capabilities replaced by one `technical` spec
  with the three-part test; evidence rule added (S11–S17).
- 2026-09-29 — Data block and Rules at a glance per proposal (D65).
- 2026-09-30 — Reorganised around levels, function points and vertical
  slices; data model as its own file; research and prototype as change files;
  rules for agents moved to `openspec/config.yaml` (D82).
