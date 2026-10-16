# Phase 1: from to-dos to tables (September 2026)

The same product was built on three backend stacks, one change at a time,
with an independent check after each change. The stacks were AdonisJS 7
(Node), Elysia 1.4 (Bun) and Encore.ts 1.58 (Node). Each had a React and
Vite front end. Every builder was a Claude Opus 5.5 agent.

The product started as a shared to-do list and grew towards the thing
Featherbase actually needs: tables defined at run time, from an Excel file
or an on-screen designer, with an Excel-like grid.

## The changes

The canonical spec is in [`spec/`](spec/). Each change is an OpenSpec change
folder under [`spec/openspec/changes/`](spec/openspec/changes/).

| Change | What it asked for |
|---|---|
| 01 Basic todos | Add, rename, delete and complete todos; filter all, open and done with counts; keep todos across reload and restart. |
| 02 Users | Sign up, sign in and out; one shared list showing who created and last changed each todo. |
| 03 Priority and API contracts | Priority on todos; a published API contract that is enforced; migrations that keep existing data. |
| 04 Projects and reliable editing | Projects; competing edits caught; lost or failed saves retried without loss or duplicates. |
| 05 Everyday usability | Keyboard and focus, phone to desktop, 200% zoom, screen readers. |
| 06 App layout and look | A project-management shell: sidebar, starred projects as tabs, visible priority, easy moves; shadcn/ui throughout. |
| 07 Tables | A generic CRUD generator: tables from an Excel upload or an on-screen designer, stored as real database tables, with an Excel-like grid, forms, import and export. |
| 08 Change a table | Add columns with defaults or a backfill, rename safely, change types after a rehearsal, remove to a trash. |
| 09 Table history | Every design change recorded, with undo for the reversible ones. Not built. |
| 10 Rebuild on tables | Todos and projects moved onto the table engine, then Milestones. Not built. |

## How far each stack got

A change counts as accepted when an independent verifier, working from a
fresh clone, found no blocking failure. "Checks" counts verification rounds.

| Change | AdonisJS | Elysia | Encore |
|---|---|---|---|
| 01 | Accepted (run 2; run 1 archived as a pathfinder) | Accepted | Accepted |
| 02 to 05 | Accepted | Accepted | Accepted after a fix round (03 to 05 failed first) |
| 06 | Accepted after a fix round | Accepted after two fix rounds | Accepted after 5 checks |
| 07 | Not accepted after 8 checks | Accepted after 5 checks | Not attempted (stopped, see below) |
| 08 | Not started | Built; not accepted after 2 checks | Not attempted |

Where the phase stopped:

- AdonisJS 07 was still open after its eighth check. The worst open
  failure: keys typed while the grid reloaded went into a different record
  ([`runs/07/adonis/VERIFY-8.md`](runs/07/adonis/VERIFY-8.md)).
- Elysia 08 fixed all 13 failures of its first check in one round. The
  second check found seven new ones, mostly stale data in the grid's
  editors ([`runs/08/elysia/VERIFY-2.md`](runs/08/elysia/VERIFY-2.md)).
  The owner then paused builder work until the spec was finalised.
- That spec work became the v2 rewrite, which is phase 2.

The paper assessment written at this point is in
[`../assessment/`](../assessment/). It recommended Elysia, with moderate
confidence.

## Why Encore stopped (D70)

On 29 September the owner narrowed changes 07 onward to Elysia and AdonisJS
and let Encore finish change 06. The instruction itself gave no reason, and
the decision log records none. What the record showed by then:

- Encore's change 06 needed five checks, mostly over handling a lost
  server reply. Each fix exposed a new edge case.
- Encore has no ORM or query builder of its own. The owner had remarked
  that there was no way to avoid raw SQL there.
- Self-hosting was slow and awkward: Encore's self-hosted builds do not
  apply migrations.
- Its main promised advantage for agents, the Encore MCP server, was barely
  used: 14 MCP calls against 246 shell calls across changes 02 to 05.

Encore's record for changes 01 to 06 stands. Its build is in
[`builds/encore`](builds/encore).

## What the phase taught

- The spec style changed the most. Long, machine-like specs caused
  friction. Plain, user-facing specs plus a design conversation surfaced
  the real gaps.
- A rule earns a place in a spec only if an agent broke it, misread it or
  asked for it (the evidence rule, D54).
- Agents certify their own work from their own checkout. The verifier must
  start from a fresh clone, and must break a behaviour on purpose to see
  that a test catches it.
- Framework defaults surprised:
  - AdonisJS trims every string, listens on IPv6 only and puts CSRF on the
    JSON API;
  - Elysia's OpenAPI plugin emitted invalid OpenAPI 3.1;
  - AdonisJS has no OpenAPI generator, so its contract was built by hand.
- Both stacks hand-built the grid on TanStack Virtual with DOM cells.
  Canvas grids were rejected because they are not accessible.
- Nearly every failure in 07 and 08 was in hand-built engine code (types,
  grid, import and export), not in framework code. Runtime tables use
  little of any framework.

## The method, as it evolved

1. A strict harness first: a fixed HTTP contract, a shared acceptance
   suite, and a throwaway reference app with injected faults to validate
   the suite ([`validation/`](validation/), [`acceptance/`](acceptance/),
   [`reference/`](reference/)). It fought the frameworks and was retired
   after AdonisJS's first run.
2. A guided round for change 01: behaviour-only checks, accessible names,
   the owner following each session live.
3. Unsupervised runs for 02 to 05, then builder sub-agents managed by a
   coordinating session for 06 onward.

The decisions behind each step are in [`DECISIONS.md`](DECISIONS.md)
(D1 to D80; later ones supersede earlier ones).

## What is in this folder

| Path | What |
|---|---|
| `DECISIONS.md` | The decision log, D1 to D80, with dates and who decided. D81 onward is in phase 2. |
| `STATE.md` | The coordinator's handoff snapshot of 29 September. It reads as a working note: session ids, ports, next steps. |
| `LOG.md` | The coordinator's raw log until the v2 builds started. |
| `SPEC-CONVENTIONS.md`, `ROUND-CHECKLIST.md`, `VERIFY-CHECKLIST.md` | The spec standard and the checklists the coordinator and verifiers followed. |
| `spec/` | The canonical spec: README, ENGINEERING.md, CHANGELOG.md and the ten change folders. |
| `templates/` | The prompts and harness notes given to builders. |
| `runs/` | Every verification report, per change and stack (`VERIFY*.md`), plus prompts, spec-gap lists and traceability records. |
| `review/` | The owner's change-07 walkthrough script and the source of the review board page. |
| `research/` | The research briefs for the CRUD generator (07) and schema changes (08). |
| `acceptance/`, `reference/`, `validation/` | The retired strict harness, kept as history. |
| `builds/` | The three builds, with history (see below). |

## The builds

Each build is its `impl/<stack>` branch: the accepted mainline, imported
with `git subtree` so its full commit history is kept.

| Folder | Accepted changes | Commits | Original tip |
|---|---|---|---|
| [`builds/adonis`](builds/adonis) | 01 to 06 | 76 | 105b71e |
| [`builds/elysia`](builds/elysia) | 01 to 07 | 108 | a152cb7 |
| [`builds/encore`](builds/encore) | 01 to 06 | 50 | 61008b3 |

Notes:

- The three build repositories were shallow clones whose first commit
  (a32c359, the starting spec) pointed at a parent that was not present.
  Their histories were re-imported so that this commit is a true root. The
  file trees are identical, but every commit id differs from the ones
  quoted in the reports. The table above gives the original tip ids.
- Work that was never accepted is not included: AdonisJS's change-07
  branch and Elysia's change-08 branch.
- Each build's own README explains how to run it. They expect a local
  Postgres and their own database logins, which are not included.
- The AdonisJS build commits `.env.test`, an AdonisJS convention that holds
  only `SESSION_DRIVER=memory`. Its `.env.example` has empty values.
- The Encore build's `docs/real-data.md` lists the email and password of a
  user seeded into a local throwaway database. That is a local-only
  development seed, not a real account.

## Changes made for publication

- Local database passwords that appeared in connection strings in harness
  state files (`runs/01/adonis/**/state.json`, `validation/*/state.json`)
  are replaced with `<redacted>`.
- Absolute local paths in the copied documents are replaced with
  `<local path>`. Paths inside the imported build histories are left as
  they were.
- `review/stack-review.html` is the source of a private review page.
  `STATE.md` and `LOG.md` link to that page, and they mention local files
  such as `secrets/…` and `previews/…` that were never part of this
  repository. Those links will not open for outside readers.
