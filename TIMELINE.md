# Timeline: every stack evaluated, and why

The full run of events from September 2025 to October 2026, in four
phases: what was tried, what was kept, and what was dropped and why. Each
step links to its folder.

**Where things stand (16 October 2026):**
- The front end is fixed: **React**, plus React Native when a native app is
  needed.
- The backend recommendation is **Elysia on Bun**. **Elysia, AdonisJS and
  Django** go to one more round, the editable grid, as a tie-break.
- The goal throughout: rebuild Featherbase, a Frappe-like, metadata-driven
  app platform, on a stack that AI agents build well and that the owner can
  read and change.

## Phase 1, Sep–Nov 2025: calmdo on Phoenix

[`phase-1-calmdo-phoenix`](phase-1-calmdo-phoenix/)

- **What:** calmdo, a project and task manager, built with AI agents on
  **Phoenix LiveView + Postgres** and deployed for the owner's team. It has
  106 commits.
- **What came out of it:**
  - the owner's testing approach: end-to-end tests against a real
    database, no mocks (PhoenixTest, 20 Nov 2025);
  - the verdict on Phoenix with agents: "a lot of bugs, and the UI was very
    messy".

## Phase 2, Dec 2025 – May 2026: React, then Supabase and Convex

[`phase-2-react-and-convex`](phase-2-react-and-convex/)

**December 2025: one app on many stacks.** The same small calmdo spec,
built on each candidate stack.

| Stack | Result | Verdict |
|---|---|---|
| SvelteKit + InstantDB | the most complete build; very good UI | **Rejected:** no native-app option |
| React (TanStack Start, and Expo / React Native) | very good UI | **Selected:** React Native gives a native app |
| Ruby on Rails | went well: good UI, few bugs (the code was later deleted) | **Rejected:** a whole new language, when React was already doing well |
| Phoenix LiveView (hand-built, with Claude as guide) | sign-in and projects only | **Dropped:** buggy and messy with agents (see phase 1) |

**January 2026: React Native + Supabase.** calmdo on Expo with Supabase
(`shipnative_todo`). **Dropped:** end-to-end tests couldn't be written
without mocks. So the owner started building his own Phoenix-style testing
library: seed data, then wipe it, all against the real backend.

**February to May 2026: Convex + React, and the Feather family.**
`todo_convex`, then a set of shared libraries: feather-testing-convex
(no-mock testing for React + Convex), feather-testing-core (a fluent
testing DSL), feather-starter-convex and feather-skills. calmdo itself was
rebuilt on Convex. **Moved off Convex:** after talking to users, the owner
chose Postgres, because most people already know and use it.

## Phase 3, Jun–Jul 2026: Postgres and Featherbase v1

[`phase-3-postgres-featherbase-v1`](phase-3-postgres-featherbase-v1/)

- **The testing library moved to Postgres** as feather-testing-postgres
  (17 Jul 2026).
- **Featherbase v1** was built on **React + Hono + Postgres** (from 8 Jul
  2026). An agent chose Hono, under one rule: JavaScript.
- **Why a rewrite:** v1 was built from the spec and its output without
  reviewing the code, and became too hard to change and to understand.
  Rebuilding it properly, on a deliberately chosen stack, is why phase 4
  exists.

## Phase 4, 27 Sep – 16 Oct 2026: the backend bake-off

[`phase-4-backend-bake-off`](phase-4-backend-bake-off/)

### 4a, 27–28 Sep: the Amp six-stack round

[`4a-amp-six-stacks`](phase-4-backend-bake-off/4a-amp-six-stacks/). An Amp
manager thread ran six worker agents, each building the same Todo app. The
six builds lived in Amp's own workspaces, and their code is gone.

| Stack | Score | Final suite | Verdict |
|---|---|---|---|
| Elysia (Bun) | 68.75 | 93/93 | **Kept** for the next round; the owner leaned towards it |
| Fastify (Node) | 68.75 | 93/93 | Not carried forward; the reason isn't recorded |
| Hono (Node) | 68.75 | 93/93 | Not carried forward; the reason isn't recorded (Featherbase v1 was already on Hono) |
| React + Axum (Rust) | 65.75 | 93/93 | Dropped: Rust showed no payoff for a CRUD app |
| Encore.ts | 62 | 93/93 | **Kept** for the next round, as the managed-platform option |
| Leptos + Axum (Rust) | 58.25 | 91/93 | **Dropped:** the most friction (a 9-minute cold install, 28-second builds), and the only one short of a full pass |

- **AdonisJS** was added for the next round, from its documentation, as
  the batteries-included Node option.
- No winner was declared. The scores are the Amp manager's own, and nobody
  checked them independently.

### 4b, 28 Sep – 1 Oct: to-dos to runtime tables

[`4b-todo-to-tables`](phase-4-backend-bake-off/4b-todo-to-tables/). Three
stacks, each built by Claude agents, one change at a time, with an
independent check from a fresh clone after every change. The changes ran
from basic to-dos, through users, contracts, projects, accessibility and
layout, to **runtime tables with an Excel-like grid**.

| Stack | How far it got | Verdict |
|---|---|---|
| Elysia (Bun) | changes 01–07 accepted; 08 built, not yet accepted | **Kept** |
| AdonisJS 7 | changes 01–06 accepted; 07 not accepted after 8 checks | **Kept** |
| Encore.ts | changes 01–06 accepted (06 took 5 checks) | **Dropped after change 06:** "it was taking too long". It also has no ORM, so raw SQL is unavoidable; self-hosting is awkward; and its agent-facing tooling went almost unused |

**What it taught:** nearly every failure was in hand-built engine code
(the grid, types, import), not in the frameworks. The spec, not the stack,
was the main lever.

### 4c, 1 Oct: the paper assessment

[`4c-assessment`](phase-4-backend-bake-off/4c-assessment/)

- **Elysia vs AdonisJS:** it recommended **Elysia**, with moderate
  confidence, because it was further ahead on the hard part (runtime tables
  and the grid). AdonisJS won on ecosystem maturity. A same-day review
  weakened the case, and the owner chose to settle it by building.
- **Rust options were listed on paper only:** Loco, Axum + sqlx, SeaORM,
  and Leptos or Dioxus for the UI.

### 4d, 2–16 Oct: the v2 Import bake-off

[`4d-v2-import`](phase-4-backend-bake-off/4d-v2-import/)

- **The spec:** a properly written spec (OpenSpec) for one hard feature:
  **importing Excel or CSV into tables, with Rows to fix**.
- **The builds:** each was built from scratch, framework-native, by Opus
  agents. There was a design review first, then independent checks after
  slices 1, 4 and 7, and focused re-checks until each was accepted. Django
  was added on 13 October, after the first three were accepted.

| Stack | Checks | Worst bug found | Code quality | Verdict |
|---|---|---|---|---|
| **Elysia (Bun)** | 3 NOT YET, then 2 ACCEPT | Medium: server errors (500s) on edge cases | 8/10 | **Recommended:** the smoothest agent, the fastest test loop (about 80 s), and a React single-page app that fits Featherbase |
| AdonisJS 7 | 3 NOT YET (and a PASS) | High at slice 1: errors hidden behind 500s, leading zeros lost; later, a lost right silently changed the plan | 8/10 | **To the grid tie-break:** the most first-party pieces and strong concurrency handling; more tooling friction (Inertia, codegen) |
| Django 6.1 (Python) | 3 NOT YET, then ACCEPT at 460b4d1 | High at every NOT YET: rows that didn't fit weren't stored, a dead worker blocked the table; Rows to fix didn't scale, a refetch defeated the version check; rows went into another person's table (D24) | 8/10 | **To the grid tie-break:** the strongest background job of the four; 510 pytest + 30 e2e, 191/195 scenarios; the slowest check (about 7 min) |
| Loco (Rust) | 2 NOT YET, 5 fix rounds | High: values changed on Save; a race added rows twice | 7.5/10 | **Dropped:** good at run time and in the UX, but the slowest agent loop (30–45 s builds, 17 GB build folder), serious first-pass bugs, and static types help little when tables are created at run time |

- **Django's record:** a design review, then VERIFY-1, -2 and -3 NOT YET
  (each with a High), and VERIFY-4 ACCEPT at 460b4d1. Its builder ran 23
  Codex review rounds on slice 1 (V18), which no other build had. Several
  hours were lost to network dropouts, which weren't Django's fault.
- **The owner's own testing:** Elysia, AdonisJS and Loco all felt very
  similar in use, and Loco was a pleasant surprise. Django was started for
  him on 16 October.
- **Next:** the editable grid, built on Elysia, AdonisJS and Django, to
  settle the backend.

## Every stack at a glance

| Layer | Selected | Still in the running | Rejected |
|---|---|---|---|
| UI | React (+ React Native) | — | Svelte (no native option), Phoenix LiveView (buggy and messy with agents), Leptos (friction), Rails views (new language) |
| Backend | Elysia (recommended) | AdonisJS, Django | Phoenix, Rails, Supabase (couldn't test without mocks), Convex (users prefer Postgres), Hono and Fastify (not carried past the Amp round), Encore (slow; raw SQL), Axum and Loco (Rust's agent loop cost), Leptos |
| Database | Postgres | — | Convex, InstantDB |
| Testing | real database, no mocks (feather-testing-postgres) | — | mocks |
