# Phase 0: the calmdo stack comparison (Dec 2025 - Jan 2026)

Status: reconstructed from on-disk artifacts only. The original Claude Code transcripts for these builds were NOT found, so method, criteria, timings and the decision rationale are largely unrecoverable. Guesses are marked (guess).

## What was compared

**The app.** A single-user "To-Do Application" / project manager. The spec is `calmdo-spec.md` (dated 2025-12-18, first line: "I want you to create a new project using SvelteKit"). It defines:
- Project: name (required, max 200), description, archived flag. Archive or delete; delete cascades to tasks and time logs.
- Task: title (required, max 200), description, status todo | in_progress | done, priority int, due date. Belongs to one project, can be reordered and reopened.
- TimeLog: minutes (int > 0), note, date. Belongs to a task. Create, edit, delete.
- Journeys: create project, create task, complete task, log time, view basic reports.
- UI: sidebar of projects, main pane of tasks, task detail with status toggle, description and time-log panel.
- Reports: project total minutes (also by day/week); task total minutes and chronological logs.
- Tests: three E2E happy paths (create project -> task -> complete; log time -> reports update; delete project -> cascade) plus unit and integration tests for validation, status transitions, report queries, cascade and input checks.
- Non-functional: single user, no permissions, no offline, real-time optional, UTC.
- The spec ends: "go ahead and complete everything - no need to ask for approval for this project".

**Stacks found (all under `<local path>/_archive/calmdo-trial-run/`):**

| Folder | Stack | Dates (git) | State |
|---|---|---|---|
| `todo-app-svelte` | SvelteKit 2 (`@sveltejs/kit` ^2.48), Svelte 5, InstantDB (`@instantdb/core`), Playwright + Vitest | 2025-12-26 (2 commits: "svelte version", "v1 of app") | Most complete. Auth, projects, tasks, time logs, `/reports` page. `tests/e2e.spec.ts` (214 lines) covers the 3 spec happy paths, validation and status transitions. |
| `calmdo_phoenix` | Phoenix 1.8.1, LiveView 1.1, Elixir 1.15+, Ecto/Postgres, PhoenixTest, ExMachina | 2025-12-19 to 2025-12-24 (14 commits) | Partial. phx.gen.auth, `Projects` context, project LiveViews (index/form/show), tests. No tasks, time logs or reports in code. |
| `calmdo-tanstack` | TanStack Start (`@tanstack/react-start` ^1.132), React 19, Prisma 7, shadcn/Biome, Playwright | 2025-12-15 to 2025-12-19 (5 commits) | Barely started. Scaffold plus demo files, a "Projects" heading and a `projects-table.spec.ts`. |
| `calmdo-instant` | Expo / React Native + InstantDB (`@instantdb/react-native`) | 2025-12-26 (1 "Initial commit") | Screens and utils exist (navigation, TaskDetailScreen, validation). Size unknown. |
| `cursor_instantdb` | Same Expo/React Native + InstantDB approach, apparently built in Cursor | 2025-12-26 (1 "Initial commit") | Has schema, utils (projects, tasks, timeLogs, reports, validations) and components (ProjectSidebar, TaskList, TaskDetail). |
| Ruby on Rails | NOT FOUND anywhere on disk | - | See Gaps. |

**Who built them.** Phoenix: Claude Code was used, but the project CLAUDE.md says "I want to do every step by myself - your job is only to guide me" and "NEVER write the code for me, unless I explicitly" (rest of line cut). So the Phoenix build was largely by hand, with Claude as a guide. Commit style is red/green TDD. Svelte, TanStack and the Instant variants: not stated (guess: Claude Code agents for Svelte, given the spec's "no need to ask for approval"; `.cursorrules` in `calmdo-tanstack` and the `cursor_` folder name suggest Cursor was used for TanStack and one Instant build).

## How it was compared

Only the shared spec is recoverable: the same domain model, journeys, validations and test list given to each stack. No COMPARISON/NOTES file, scoring rubric or prompts beyond the spec were found. Criteria are not recorded (guess: DX, AI-agent friendliness, test ergonomics, and how far a build got).

## Results per stack

- **SvelteKit + InstantDB:** the only build that implements all spec entities, reports and E2E tests. Note its backend is InstantDB, so it is partly a backend comparison too. Commits are on one day (2025-12-26).
- **Phoenix LiveView:** slowest and most hands-on. Spent 5 days on auth, a docs/how-to-test.md testing philosophy (Kent Beck / DHH inspired), PhoenixTest conventions, a created_by NOT NULL bug found via red/green (2025-12-23/24), and pre-commit hooks. Only the Projects slice exists. Its AGENTS.md is 21 KB of Phoenix/Elixir rules for AI agents. Caveat: user-imposed "I write the code" mode explains the slow progress, so it is not a fair measure of agent performance.
- **TanStack Start + Prisma:** abandoned after about 4 days; no domain features.
- **Expo + InstantDB (two folders):** both initial-commit only, 2025-12-26. They look like React (Native) attempts (guess: tried the same day as Svelte).
- No timing or agent-quality notes were recorded in files.

## The decision

Not documented in any file I could find. What the evidence shows:
- Following the December trial, work in January 2026 moved to React Native / Expo: `<local path>/_archive/calmdo` is "A React Native mobile app built with Expo and Supabase" from the ShipNative starter (first commit 2025-12-02; task-management features 2026-01-26 to 01-27). The Claude sessions for it start 2026-01-26. Sessions in `shipnative_todo` (2026-01-21/22) and `todo-instantdb` ("TaskFlow", GSD phases, 2026-01-27) are also React-based.
- Later work is Convex + Vite + React (`calmdo_solveit`, Feb 2026) and `feather-starter-convex` ("CalmDo", March 2026).
- Memory note (`<local path>/.claude/projects/-Users-siraj-Desktop-NonDropBoxProjects-featherbase/memory/stack-bakeoff-repo-plan.md`, 2026-10-04) says: Phase 0 "calmdo ... built in Svelte, Rails, Elixir/Phoenix and React; the React stack was chosen." That is the only source for Rails and for the decision; there is no direct user quote with a date. (guess: the decision was made between 2025-12-26 and 2026-01-21.)

## Evidence

Folders (git first -> last commit):
- `.../_archive/calmdo-trial-run/calmdo-spec.md` (file mtime 2025-12-18)
- `.../calmdo-trial-run/todo-app-svelte` (2025-12-26 -> 2025-12-26)
- `.../calmdo-trial-run/calmdo_phoenix` (2025-12-19 -> 2025-12-24); `docs/calmdo-spec.md`, `docs/how-to-test.md`, `CLAUDE.md`, `AGENTS.md`
- `.../calmdo-trial-run/calmdo-tanstack` (2025-12-15 -> 2025-12-15 by commit dates; folder files to 12-19)
- `.../calmdo-trial-run/calmdo-instant`, `cursor_instantdb` (both 2025-12-26)
- `.../_archive/calmdo` (ShipNative Expo; 2025-12-02 -> 2026-01-27)
- `<local path>/.claude/projects/-Users-siraj-Desktop-NonDropBoxProjects-calmdo/sessions-index.json` (sessions 2026-01-26 to 01-27)
- `<local path>/.claude/projects/-Users-siraj-Desktop-NonDropBoxProjects-todo-instantdb/sessions-index.json` and `-shipnative-todo/sessions-index.json` (Jan 2026)
- `<local path>/.claude/projects/-Users-siraj-Desktop-NonDropBoxProjects-featherbase/memory/stack-bakeoff-repo-plan.md` (2026-10-04)

Excluded calmdo versions:
- `_archive/calmdo-old` (Phoenix, 2025-09-22 -> 2025-11-24): earlier standalone Elixir app built on the leveled requirements, not part of the cross-stack comparison.
- `<local path>/Dropbox/Siraj/Later/calmdo requirements leveled.md` (2025-10-04) and `calmdo_deployment.txt`: requirements and deploy notes (the latter contains secrets, not read further or copied).
- `NonDropBoxProjects/calmdo` (Convex+Vite+React, 2026-05) and `calmdo copy` (2026-04): later.
- `_archive/calmdo_solveit` (Convex, 2026-02), `feather-starter-convex/_calmdo`: later single-stack work.
- `_archive/shipnative_todo`, `todo_convex*`: single-stack todo experiments.

## Gaps

- No Rails build, folder, or transcript found (searched NonDropBoxProjects, Dropbox, Desktop, Documents for Gemfile/routes.rb; only an unrelated Quran app). It may have been deleted, built elsewhere, or only mentioned in claude.ai chats.
- The Jan 2026 date: the comparison artifacts I found are dated Dec 15-26 2025. Either "January" is approximate or there was a second round not on disk.
- No Claude Code transcripts exist under `<local path>/.claude/projects` for the Dec 2025 trial folders (no matching project dirs), so prompts, timing, user reasoning and the decision quote are missing.
- Unclear which React variant counts as "the React stack": TanStack Start, Expo+InstantDB, or Expo+Supabase (ShipNative). The Svelte build was actually the most complete.
- Svelte and Instant builds used InstantDB, so the comparison mixed frontend and backend choices.

## The owner's account (2026-10-04)

The owner gave this account in the coordinating session. It fills the gaps the files couldn't.

- **Rails was tried.** Its folders were probably deleted later as not useful. Rails "went well, and the UI was good", with few bugs. It wasn't chosen because the owner "didn't want to switch to a completely new language", and React was already doing well.
- **Phoenix (LiveView) was the owner's stack at the time.** But the agent "came up with a lot of bugs, and the UI was very messy".
- **React and Svelte both produced very good UI.** React won because the owner wanted a native app: React Native existed, while Svelte had no native option then. React stays fixed "until there is a very good option".
- **January 2026: Supabase.** End-to-end tests couldn't be set up without mocks. So the owner built their own testing libraries, modelled on Phoenix's testing: prepare seed data, then wipe it, in real E2E tests with no mocks.
- **February to June 2026: Convex.** The owner "dabbled with Convex for a very long time" and loved it. After talking to users, they moved back to **Postgres**, because more people already knew and used it. The no-mock testing library was ported to Postgres.
- **July 2026: Featherbase.** The first Featherbase was built on Hono and Postgres. The owner focused on the spec and the output, not on reviewing the code, and it became "too difficult to modify and too difficult … to understand". That is why Featherbase is being redone properly, and why the stack evaluation exists.

## Timeline from GitHub (repo creation dates, siraj-samsudeen)

| Date | Repo | What it marks |
|---|---|---|
| Dec 2025 | (local only) `_archive/calmdo-trial-run/` | Phase 0: calmdo in SvelteKit, Phoenix, TanStack Start/React, Expo; Rails since deleted |
| 2026-01-20 | shipnative_todo | React Native (Expo) + Supabase |
| 2026-01-29 | todo_convex | the move to Convex |
| 2026-02-05 | feather-testing-convex | Phoenix-style no-mock testing for React + Convex |
| 2026-02-19 | feather-starter-convex, feather-framework | the Feather family begins |
| 2026-02-20 | feather-testing-core | the fluent testing DSL for Playwright and RTL |
| 2026-04-06 | calmdo | calmdo on Convex + React |
| 2026-07-08 | featherbase | Featherbase v1: React + Hono + Postgres |
| 2026-07-17 | feather-testing-postgres | the no-mock testing library ported to Postgres |
| Sep 2026 | (featherbase-stack-evaluation) | Phase 1: AdonisJS, Elysia, Encore |
| Oct 2026 | (featherbase v2-rewrite) | Phase 2: the v2 bake-off of Elysia, AdonisJS and Loco |
