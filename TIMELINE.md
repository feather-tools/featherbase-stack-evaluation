# Timeline: every stack evaluated, and why

The full run of events from September 2025 to October 2026: what was tried, what was kept, and what was dropped and why. Each step links to its folder.

**Where things stand (October 2026):**
- The front end is fixed: **React**, plus React Native when a native app is needed.
- The backend is **Elysia on Bun**, to be confirmed against **AdonisJS** in one more round (the grid).
- The goal throughout: rebuild Featherbase, a Frappe-like, metadata-driven app platform, on a stack that AI agents build well and that the owner can read and change.

## Sep–Nov 2025: calmdo on Phoenix (the prelude)

[`phase-0-calmdo/prelude-calmdo-old`](phase-0-calmdo/prelude-calmdo-old)

- **What:** calmdo, a project and task manager, built with AI agents on **Phoenix LiveView + Postgres** and deployed for the owner's team. It has 106 commits.
- **What came out of it:**
  - the owner's testing approach: end-to-end tests against a real database, no mocks (PhoenixTest, 20 Nov 2025);
  - the verdict on Phoenix with agents: "a lot of bugs, and the UI was very messy".

## Dec 2025: Phase 0, one app on many stacks

[`phase-0-calmdo`](phase-0-calmdo)

The same small calmdo spec, built on each candidate stack.

| Stack | Result | Verdict |
|---|---|---|
| SvelteKit + InstantDB | the most complete build; very good UI | **Rejected:** no native-app option |
| React (TanStack Start, and Expo / React Native) | very good UI | **Selected:** React Native gives a native app |
| Ruby on Rails | went well: good UI, few bugs (the code was later deleted) | **Rejected:** a whole new language, when React was already doing well |
| Phoenix LiveView (hand-built, with Claude as guide) | sign-in and projects only | **Dropped:** buggy and messy with agents (see the prelude) |

## Jan 2026: React Native + Supabase

- **What:** calmdo on Expo with Supabase (`shipnative_todo`).
- **Dropped:** end-to-end tests couldn't be written without mocks. So the owner started building their own Phoenix-style testing library: seed data, then wipe it, all against the real backend.

## Feb–Jun 2026: Convex + React, and the Feather family

- **What:** `todo_convex`, then a set of shared libraries: feather-testing-convex (no-mock testing for React + Convex), feather-testing-core (a fluent testing DSL), feather-starter-convex and feather-skills. calmdo itself was rebuilt on Convex.
- **Moved off Convex:** after talking to users, the owner chose **Postgres**, because most people already know and use it. The testing library was ported to it as feather-testing-postgres.

## Jul 2026: Featherbase v1

- **What:** Featherbase, built on **React + Hono + Postgres**, with feather-testing-postgres.
- **Why a rewrite:** v1 was built from the spec and its output without reviewing the code, and became too hard to change and to understand. Rebuilding it properly, on a deliberately chosen stack, is why everything below exists.

## 27–28 Sep 2026: Phase 1, the Amp six-stack round

[`research/phase-amp-pre-claude.md`](research/phase-amp-pre-claude.md); the spec is on Featherbase's `benchmark/todo-stacks` branch (PR #362). The six builds lived in Amp's own workspaces, and their code is gone.

An Amp manager thread ran six worker agents, each building the same Todo app.

| Stack | Score | Final suite | Verdict |
|---|---|---|---|
| Elysia (Bun) | 68.75 | 93/93 | **Kept** for the next round; the owner leaned towards it |
| Fastify (Node) | 68.75 | 93/93 | Not carried forward; the reason isn't recorded |
| Hono (Node) | 68.75 | 93/93 | Not carried forward; the reason isn't recorded (Featherbase v1 was already on Hono) |
| React + Axum (Rust) | 65.75 | 93/93 | Dropped: Rust showed no payoff for a CRUD app |
| Encore.ts | 62 | 93/93 | **Kept** for the next round, as the managed-platform option |
| Leptos + Axum (Rust) | 58.25 | 91/93 | **Dropped:** the most friction (a 9-minute cold install, 28-second builds), and the only one short of a full pass |

- **AdonisJS** was added for the next round, from its documentation, as the batteries-included Node option. **Loco** caught the owner's interest but wasn't run yet.
- No winner was declared here. The scores are the Amp manager's own, and nobody checked them independently.

## 28 Sep – 1 Oct 2026: Phase 2, to-dos to runtime tables (Claude Code)

[`phase-1-todo-tables`](phase-1-todo-tables) (the folder still carries its old name)

Three stacks, each built by Claude agents, one change at a time, with an independent check from a fresh clone after every change. The changes ran from basic to-dos, through users, contracts, projects, accessibility and layout, to **runtime tables with an Excel-like grid**.

| Stack | How far it got | Verdict |
|---|---|---|
| Elysia (Bun) | changes 01–07 accepted; 08 built, not yet accepted | **Kept** |
| AdonisJS 7 | changes 01–06 accepted; 07 not accepted after 8 checks | **Kept** |
| Encore.ts | changes 01–06 accepted (06 took 5 checks) | **Dropped after change 06:** "it was taking too long". It also has no ORM, so raw SQL is unavoidable; self-hosting is awkward; and its agent-facing tooling went almost unused |

**What it taught:** nearly every failure was in hand-built engine code (the grid, types, import), not in the frameworks. The spec, not the stack, was the main lever.

## 1 Oct 2026: the paper assessment

[`assessment`](assessment)

- **Elysia vs AdonisJS:** it recommended **Elysia**, with moderate confidence, because it was further ahead on the hard part (runtime tables and the grid). AdonisJS won on ecosystem maturity.
- **Rust options were listed on paper only:** Loco, Axum + sqlx, SeaORM, and Leptos or Dioxus for the UI.

## 2–4 Oct 2026: Phase 3, the v2 bake-off

[`phase-2-v2-import`](phase-2-v2-import) (the folder still carries its old name)

- **The spec:** a properly written spec (OpenSpec) for one hard feature: **importing Excel or CSV into tables, with Rows to fix**.
- **The builds:** each was built from scratch, framework-native, by Opus agents. There was a design review first, then independent checks after slices 1, 4 and 7, and focused re-checks until each was accepted.

| Stack | Rounds | Worst bug found | Code quality | Verdict |
|---|---|---|---|---|
| **Elysia (Bun)** | 3 NOT YET | server errors (500s) on edge cases; no data lost | 8/10 | **Recommended:** the smoothest agent, the fastest test loop (about 75 s), and a React single-page app that fits Featherbase |
| AdonisJS 7 | 3 NOT YET | a lost permission silently changed the plan | 8/10 | **Kept for the tie-break:** the strongest concurrency handling; more tooling friction (Inertia, codegen) |
| Loco (Rust) | 2 NOT YET, 5 fix rounds | values changed on Save; a race added rows twice | 7.5/10 | **Dropped:** good at run time and in the UX, but the slowest agent loop (30–45 s builds, 17 GB build folder), the most serious first-pass bugs, and static types help little when tables are created at run time |

- **The owner's own testing:** all three felt very similar in use, and Loco was a pleasant surprise.
- **Next:** one more round, the editable grid, built on Elysia and AdonisJS, to settle the backend.

## Every stack at a glance

| Layer | Selected | Still in the running | Rejected |
|---|---|---|---|
| UI | React (+ React Native) | — | Svelte (no native option), Phoenix LiveView (buggy and messy with agents), Leptos (friction), Rails views (new language) |
| Backend | Elysia (recommended) | AdonisJS | Phoenix, Rails, Supabase (couldn't test without mocks), Convex (users prefer Postgres), Hono and Fastify (not carried past the Amp round), Encore (slow; raw SQL), Axum and Loco (Rust's agent loop cost), Leptos |
| Database | Postgres | — | Convex, InstantDB |
| Testing | real database, no mocks (feather-testing-postgres) | — | mocks |
