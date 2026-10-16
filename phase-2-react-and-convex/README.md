# Phase 2: React, then Supabase and Convex (December 2025 to May 2026)

Phase 2 settled the front end and tried two hosted backends. In December
2025 one small app, calmdo, was built on several stacks. React won, because
React Native gives a native app. Supabase was dropped in January, because
it could not be tested without mocks. The owner then worked on Convex until
about May, and built the Feather testing libraries on it.

## December 2025: one app on several stacks

calmdo here is a single-user to-do and project manager. The spec is
[`calmdo-spec.md`](calmdo-spec.md), dated 18 December 2025. Its first line
names SvelteKit because it was first given to the SvelteKit build; the same
spec went to the others. It asks for:

- projects (name, description, archived), tasks (title, status, priority,
  due date, ordering) and time logs (minutes, note, date);
- a sidebar of projects, a task list, a task detail with a time-log panel;
- reports of minutes per project and per task;
- three end-to-end happy paths plus unit and integration tests.

| Folder | Stack | Dates | How far it got |
|---|---|---|---|
| [`builds/todo-app-svelte`](builds/todo-app-svelte) | SvelteKit 2, Svelte 5, InstantDB, Playwright, Vitest | 26 Dec 2025 | The most complete: projects, tasks, time logs, a reports page and an end-to-end suite covering the spec's three paths. |
| [`builds/calmdo_phoenix`](builds/calmdo_phoenix) | Phoenix 1.8 LiveView, Ecto, Postgres, PhoenixTest | 19 to 24 Dec 2025 | Sign-in and projects only, with full history (14 commits). Built by the owner with Claude as a guide, not as the author: its `dev_log.md` is the owner's learning log. So its slow progress says little about how agents do on Phoenix. |
| [`builds/calmdo-tanstack`](builds/calmdo-tanstack) | TanStack Start, React 19, Prisma 7 | 15 to 19 Dec 2025 | A scaffold and a first test; abandoned. |
| [`builds/calmdo-instant`](builds/calmdo-instant) | Expo (React Native), InstantDB | 26 Dec 2025 | Screens, navigation and validation; never committed past the template. |
| [`builds/cursor_instantdb`](builds/cursor_instantdb) | Expo (React Native), InstantDB, built in Cursor | 26 Dec 2025 | Schema, components and report utilities; never committed past the template. |
| Ruby on Rails | Rails | December 2025 | Built, then deleted. See below. |

**Rails.** A Rails build was made and later deleted, so nothing of it
survives. The owner remembers that it went well: the UI was good and it had
few bugs. It was not chosen because he did not want to move to a new
language, and React was already doing well.

**The result.** React was chosen, mainly because the owner wanted a native
mobile app and React Native existed, while Svelte then had no native
option. Svelte and React both produced very good UI. Phoenix, the owner's
stack at the time, produced many bugs and a messy UI in the agent's hands
(see [phase 1](../phase-1-calmdo-phoenix/)). React has stayed fixed since.

## January 2026: React Native and Supabase

calmdo moved to Expo and Supabase:
[shipnative_todo](https://github.com/siraj-samsudeen/shipnative_todo)
(created 20 January 2026). The owner found he could not write end-to-end
tests without mocks. So he started building his own testing library on the
Phoenix model: seed data, test against the real backend, then wipe it.

## February to May 2026: Convex and the Feather libraries

The owner "dabbled with Convex for a very long time" and liked it. The work
is in his public GitHub repositories, not in this one:

| Created | Repository | What it is |
|---|---|---|
| 29 Jan 2026 | [todo_convex](https://github.com/siraj-samsudeen/todo_convex) | The move to Convex: a task manager on Convex |
| 5 Feb 2026 | [feather-testing-convex](https://github.com/siraj-samsudeen/feather-testing-convex) | No-mock integration testing for React and Convex, inspired by Phoenix and Wallaby |
| 11 Feb 2026 | [feather-skills](https://github.com/siraj-samsudeen/feather-skills) | Agent workflow skills for Claude Code |
| 19 Feb 2026 | [feather-starter-convex](https://github.com/siraj-samsudeen/feather-starter-convex) | A starter for React, Convex and Vite, with code generators |
| 19 Feb 2026 | [feather-framework](https://github.com/siraj-samsudeen/feather-framework) | The umbrella repository for the Feather family |
| 20 Feb 2026 | [feather-testing-core](https://github.com/siraj-samsudeen/feather-testing-core) | A fluent testing DSL for Playwright and React Testing Library, inspired by PhoenixTest |
| 6 Apr 2026 | [calmdo](https://github.com/siraj-samsudeen/calmdo) | calmdo rebuilt on Convex and React |

**Why Convex was left.** After talking to users, the owner chose Postgres,
because most people already know and use it. That move is
[phase 3](../phase-3-postgres-featherbase-v1/).

## What is in this folder

- `calmdo-spec.md`: the shared December spec.
- `reconstruction-notes.md`: a reconstruction of this phase from the files
  on disk, written in October 2026, with the owner's account and a timeline
  from GitHub at the end. The original agent transcripts were not found, so
  it marks its guesses. Its paths are the owner's local folders.
- `builds/`: the source of each surviving December build.

## How the December builds were copied

- The Phoenix trial (`calmdo_phoenix`) is imported with its full history.
- The other four are copies of their working trees as they were left:
  tracked files plus untracked files that were not ignored. Both Expo
  builds did their real work in untracked files after a template commit,
  so a copy of the commits alone would have shown only the template. Their
  history held one to five commits each and nothing beyond what the copy
  shows.
- Left out: `node_modules`, `deps`, `_build`, `.svelte-kit`, build output,
  `.env` files and Finder metadata.
- The two Expo builds held real InstantDB app ids. Both are replaced with
  the placeholder `YOUR_INSTANTDB_APP_ID`
  (`builds/calmdo-instant/src/db/instant.ts`,
  `builds/cursor_instantdb/src/db.ts`).
- `builds/calmdo_phoenix/dev_log.md` mentions the stock local Postgres
  login (`postgres` / `postgres`), not a real credential.
