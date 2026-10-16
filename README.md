# Featherbase stack evaluation

**Start here:** [TIMELINE.md](TIMELINE.md) gives every stack evaluated from
September 2025 to October 2026, and why each was kept or dropped.

How one developer chose the stack to rebuild Featherbase, a metadata-driven
app platform, by having AI agents build the same thing on several stacks
and checking every result independently. This repository holds the whole
record: the specs, the decisions, every verification report, the
coordinating agent's working log, and the builds themselves with their
commit history.

Nearly all the code here was written by Claude agents (Opus 5.5) and
checked by other agents. The owner, Siraj Samsudeen, set the direction,
answered the spec questions he kept for himself, and tried the results by
hand.

## The short version

- **Front end:** React, settled since December 2025.
- **Backend:** Elysia on Bun is recommended. Elysia, AdonisJS and Django go
  to a grid round next, as a tie-break on the hardest feature.
- **Dropped along the way:** Phoenix (2025), Rails and Svelte (December
  2025), Supabase (January 2026), Convex (mid-2026), Encore (September
  2026), Loco on Rust (October 2026).

## The four phases

| When | Phase | What was built | Result |
|---|---|---|---|
| Sep–Nov 2025 | [1: calmdo on Phoenix](phase-1-calmdo-phoenix/) | calmdo, a project and task manager, on Phoenix LiveView, in use by the owner's team | The no-mock testing approach began. Phoenix was rejected as buggy and messy with agents. |
| Dec 2025 – May 2026 | [2: React, then Supabase and Convex](phase-2-react-and-convex/) | calmdo on SvelteKit, Phoenix, TanStack Start, Expo and Rails; then Supabase; then Convex and the Feather libraries | React chosen, for React Native. Supabase dropped: no testing without mocks. Convex left for Postgres. |
| Jun–Jul 2026 | [3: Postgres and Featherbase v1](phase-3-postgres-featherbase-v1/) | feather-testing-postgres; Featherbase v1 on React, Hono and Postgres | v1 was too hard to change and understand; to be rebuilt on a stack chosen on purpose. |
| 27 Sep – 16 Oct 2026 | [4: the backend bake-off](phase-4-backend-bake-off/) | 4a Amp six-stack round; 4b to-dos to tables; 4c paper assessment; 4d v2 Import on Elysia, AdonisJS, Loco and Django | Elysia recommended. Elysia, AdonisJS and Django to a grid tie-break. Loco dropped. |

The owner's own account of why each stack was kept or dropped is in
[`HISTORY.md`](HISTORY.md). It was written before the phases were
renumbered: its "Phase 0" is phase 2's December round, its "Phase 1" is 4b
and its "Phase 2" is 4d.

## Phase 4d in one table

| | Elysia | AdonisJS | Loco | Django |
|---|---|---|---|---|
| Builder time | about 6½ h | about 7 h, plus a night lost to a hung test | about 7 h | about two days elapsed, with network dropouts |
| Independent checks | design review + 5 | design review + 4 | design review + 4 | design review + 4 |
| NOT YET verdicts | 3 (worst Medium) | 3 (worst High) | 2 (worst High) | 3 (worst High) |
| Code quality (verifier) | 8/10 | 8/10 | 7.5/10 | 8/10 |
| Scenarios with a test | 191 of 195 | 192 of 195 | 191 of 195 | 191 of 195 |

The full comparison, with each stack's checks, problems, strengths and the
caveats, is
[`phase-4-backend-bake-off/4d-v2-import/RESULTS.md`](phase-4-backend-bake-off/4d-v2-import/RESULTS.md).

## How the work was checked

The method grew over the phases, and these parts held:

- **One spec for every stack.** OpenSpec changes with plain, user-facing
  scenarios. Tests are named after the scenarios they prove.
- **Independent verification from a fresh clone.** A separate agent clones
  the build, follows its README, walks every scenario, probes races and
  crashes, and breaks the code on purpose to see the tests catch it.
- **A report is a claim, not evidence.** Nothing was accepted until the
  build's own commands had been run by someone other than its builder.
- **Decisions are written down** with dates and reasons, in numbered logs.

## Repository layout

```
README.md, TIMELINE.md, HISTORY.md   start here; the owner's account
SECURITY-REVIEW.md, .gitleaksignore  what was scanned, and the findings
LICENSE, LICENSE-docs                MIT for code, CC BY 4.0 for writing
phase-1-calmdo-phoenix/              Sep–Nov 2025: calmdo-old, full history
phase-2-react-and-convex/            Dec 2025 – May 2026: the calmdo spec,
                                     the December builds, Supabase, Convex
phase-3-postgres-featherbase-v1/     Jun–Jul 2026: links to the repositories
phase-4-backend-bake-off/            27 Sep – 16 Oct 2026
  4a-amp-six-stacks/                 the Amp round
  4b-todo-to-tables/                 spec, reports, harness and three builds
  4c-assessment/                     the paper assessment
  4d-v2-import/                      results, spec, decisions, method,
                                     reports, try files and four builds
  coordination/                      the coordinator's decisions, log,
                                     state, checklists and templates
```

Every build under `phase-4-backend-bake-off/4b-todo-to-tables/builds/` and
`phase-4-backend-bake-off/4d-v2-import/builds/` was imported with
`git subtree`. `phase-1-calmdo-phoenix/calmdo-old` and the December
Phoenix trial were also merged in with their full history. So
`git log -- <folder>` shows how each was built, commit by commit. The other
December builds are plain copies.

## Licenses

- **Code is MIT** ([`LICENSE`](LICENSE)): everything under any `builds/`
  folder and `calmdo-old/`, and the scripts and test harness code in
  `phase-4-backend-bake-off/4b-todo-to-tables/` (`acceptance/`,
  `reference/`, `validation/`, `runs/**/acceptance/`, `runs/launch.sh`).
- **Writing is CC BY 4.0** ([`LICENSE-docs`](LICENSE-docs)): this README,
  `TIMELINE.md`, `HISTORY.md`, `SECURITY-REVIEW.md`, every other README,
  `RESULTS.md`, the specs, decision logs, coordinator logs, prompts, method
  notes and verification reports, and the sample workbooks in
  `phase-4-backend-bake-off/4d-v2-import/try-files/`.
- **Third-party material keeps its own license.** Some builds include
  files their tools generated or vendored: framework starter templates,
  agent skills published by the framework authors (for example under
  `.claude/skills/`), and a vendored SheetJS tarball
  (`vendor/xlsx-0.20.3.tgz`, Apache 2.0).

## Before you run anything

The builds expect a local Postgres 17 and their own database logins. Each
build's README says how to set it up. Passwords that appear in the builds
are local development seeds only; see
[`SECURITY-REVIEW.md`](SECURITY-REVIEW.md).
