# Featherbase stack evaluation

**Start here:** [TIMELINE.md](TIMELINE.md) gives every stack evaluated from September 2025 to October 2026, and why each was kept or dropped.

How one developer chose the stack to rebuild Featherbase, a
metadata-driven app platform, by having AI agents build the same thing on
several stacks and checking every result independently. This repository
holds the whole record: the specs, the decisions, every verification
report, and the builds themselves with their commit history.

Nearly all the code here was written by Claude agents (Opus 5.5) and
checked by other agents. The owner, Siraj Samsudeen, set the direction,
answered the spec questions he kept for himself, and tried the results by
hand.

## The short version

- **Front end:** React, settled since December 2025.
- **Backend:** Elysia on Bun is recommended. A grid round against AdonisJS
  comes next, to confirm it on the hardest feature.
- **Dropped along the way:** Rails, Phoenix and Svelte (December 2025),
  Encore (September 2026), Loco on Rust (October 2026).

## Timeline

| When | Phase | What was built | Result |
|---|---|---|---|
| Dec 2025 | [Phase 0: calmdo](phase-0-calmdo/) | A small to-do and project app in SvelteKit, Phoenix, TanStack Start, Expo and Rails | React chosen, for React Native. Rails went well but meant a new language; Phoenix's agent output was buggy. |
| Jan to Jun 2026 | (not in this repo) | Supabase, then Convex, then back to Postgres; a no-mock testing library | Postgres and real end-to-end tests became the base. |
| Jul 2026 | (not in this repo) | Featherbase v1 on React, Hono and Postgres, built from specs without reviewing the code | Too hard to change and understand; to be redone properly. |
| Sep 2026 | [Phase 1: to-dos to tables](phase-1-todo-tables/) | The same product on AdonisJS, Elysia and Encore, change by change, up to runtime tables | Encore stopped after change 06. Elysia got furthest (tables accepted); AdonisJS was still fixing its grid. |
| 1 Oct 2026 | [Paper assessment](assessment/) | A scored comparison of Elysia and AdonisJS, plus Rust on paper | Elysia recommended, then questioned the same day; the owner chose to settle it by building. |
| Oct 2026 | [Phase 2: v2 Import](phase-2-v2-import/) | One feature, Import from Excel or CSV, built from scratch on Elysia, AdonisJS and Loco | All three accepted. Similar UX. Elysia recommended; Loco dropped for the cost of its agent loop. |

The owner's own account of why each stack was kept or dropped is in
[`HISTORY.md`](HISTORY.md).

## Phase 2 in one table

| | Elysia | AdonisJS | Loco |
|---|---|---|---|
| Builder time | about 6½ h | about 7 h, plus a night lost to a hung test | about 7 h |
| Independent checks | design review + 5 | design review + 4 | design review + 4 |
| Code quality (verifier) | 8/10 | 8/10 | 7.5/10 |
| Scenarios with a test | 191 of 195 | 192 of 195 | 191 of 195 |

The full comparison, with each stack's problems, strengths and the caveats,
is [`phase-2-v2-import/RESULTS.md`](phase-2-v2-import/RESULTS.md).

## How the work was checked

The method grew over the phases, and these parts held:

- **One spec for every stack.** OpenSpec changes with plain, user-facing
  scenarios. Tests are named after the scenarios they prove.
- **Independent verification from a fresh clone.** A separate agent clones
  the build, follows its README, walks every scenario, probes races and
  crashes, and breaks the code on purpose to see the tests catch it.
- **A report is a claim, not evidence.** Nothing was accepted until the
  coordinator ran the build's own commands itself.
- **Decisions are written down** with dates and reasons, in numbered logs.

## Repository layout

```
README.md              this page
HISTORY.md             the owner's account, phase by phase
SECURITY-REVIEW.md     what was scanned before publishing, and the findings
phase-0-calmdo/        Dec 2025: the calmdo spec and the surviving builds
phase-1-todo-tables/   Sep 2026: specs, decisions, reports and three builds
assessment/            1 Oct 2026: the paper assessment and what followed
phase-2-v2-import/     Oct 2026: results, spec, decisions, method, reports,
                       try files and three builds
```

Every build under `phase-1-todo-tables/builds/` and
`phase-2-v2-import/builds/` was imported with `git subtree`, so
`git log -- <folder>` shows how the agent built it, commit by commit. The
phase 0 builds are plain copies.

## Licenses

- **Code is MIT** ([`LICENSE`](LICENSE)): everything under any `builds/`
  folder, and the scripts and test harness code in
  `phase-1-todo-tables/` (`acceptance/`, `reference/`, `validation/`,
  `runs/**/acceptance/`, `runs/launch.sh`).
- **Writing is CC BY 4.0** ([`LICENSE-docs`](LICENSE-docs)): this README,
  `HISTORY.md`, `SECURITY-REVIEW.md`, every other README, `RESULTS.md`, the
  specs, decision logs, coordinator logs, prompts, method notes and
  verification reports, and the sample workbooks in
  `phase-2-v2-import/try-files/`.
- **Third-party material keeps its own license.** Some builds include
  files their tools generated or vendored: framework starter templates,
  agent skills published by the framework authors (for example under
  `.claude/skills/`), and a vendored SheetJS tarball
  (`vendor/xlsx-0.20.3.tgz`, Apache 2.0).

## Before you run anything

The builds expect a local Postgres 17 and their own database logins, which
are not included. Each build's README says how to set it up. Passwords that
appear in the builds are local development seeds only; see
[`SECURITY-REVIEW.md`](SECURITY-REVIEW.md).
