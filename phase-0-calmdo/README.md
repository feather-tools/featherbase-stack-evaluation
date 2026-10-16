# Phase 0: calmdo (December 2025)

The first comparison. One small app, calmdo, was built on several stacks to
see which one to commit to.

## Prelude: the Phoenix calmdo in use (September to November 2025)

[`prelude-calmdo-old`](prelude-calmdo-old) is the calmdo the owner was actually running before the comparison, with its full history (106 commits, 22 Sep to 24 Nov 2025).
- It is built on Phoenix LiveView with Postgres, and was built with AI agents.
- It was deployed for the owner's internal team.
- Its requirements (`calmdo requirements.md`) aim much wider than the December spec: Linear-speed capture, Monday-style boards, Nirvana and OmniFocus GTD contexts, reusable checklists, recurring tasks and time logs.

Two things in it matter for the rest of this repository:
- **The owner's testing approach starts here.** A "testing strategy decided" commit on 20 Nov 2025 moved it to PhoenixTest, with full end-to-end suites against a real database and no mocks. That approach later became feather-testing-convex, and then feather-testing-postgres.
- **It is where the owner judged Phoenix.** The verdict in [HISTORY.md](../HISTORY.md), "a lot of bugs, and the UI was very messy", comes from agents working on this codebase, more than from the short December trial below.

31 of its commits were written by a second contributor, Zaseem, and are credited as he made them.

## The app (December 2025)

calmdo is a single-user to-do and project manager. The spec is
[`calmdo-spec.md`](calmdo-spec.md), dated 18 December 2025. Its first line
names SvelteKit because it was first given to the SvelteKit build; the same
spec went to the others.

It asks for:

- projects (name, description, archived), tasks (title, status, priority,
  due date, ordering) and time logs (minutes, note, date);
- a sidebar of projects, a task list, a task detail with a time-log panel;
- reports of minutes per project and per task;
- three end-to-end happy paths plus unit and integration tests.

## The builds

| Folder | Stack | Dates | How far it got |
|---|---|---|---|
| [`builds/todo-app-svelte`](builds/todo-app-svelte) | SvelteKit 2, Svelte 5, InstantDB, Playwright, Vitest | 26 Dec 2025 | The most complete: projects, tasks, time logs, a reports page and an end-to-end suite covering the spec's three paths. |
| [`builds/calmdo_phoenix`](builds/calmdo_phoenix) | Phoenix 1.8 LiveView, Ecto, Postgres, PhoenixTest | 19 to 24 Dec 2025 | Sign-in and projects only, with full history (14 commits). Built by the owner with Claude as a guide, not as the author: its `dev_log.md` is the owner's learning log. So its slow progress says little about how agents do on Phoenix. |
| [`builds/calmdo-tanstack`](builds/calmdo-tanstack) | TanStack Start, React 19, Prisma 7 | 15 to 19 Dec 2025 | A scaffold and a first test; abandoned. |
| [`builds/calmdo-instant`](builds/calmdo-instant) | Expo (React Native), InstantDB | 26 Dec 2025 | Screens, navigation and validation; never committed past the template. |
| [`builds/cursor_instantdb`](builds/cursor_instantdb) | Expo (React Native), InstantDB, built in Cursor | 26 Dec 2025 | Schema, components and report utilities; never committed past the template. |
| Ruby on Rails | Rails | December 2025 | Built, then deleted. See below. |

## Rails

A Rails build was made and later deleted, so nothing of it survives. The
owner remembers that it went well: the UI was good and it had few bugs. It
was not chosen because the owner did not want to move to a new language,
and React was already doing well.

## The result

React was chosen, mainly because the owner wanted a native mobile app and
React Native existed, while Svelte then had no native option. Svelte and
React both produced very good UI. Phoenix, the owner's stack at the time,
produced many bugs and a messy UI in the agent's hands. The owner's own
account is in [`../HISTORY.md`](../HISTORY.md).

## What is in this folder

- `calmdo-spec.md`: the shared spec.
- `reconstruction-notes.md`: a reconstruction of this phase from the files
  on disk, written in October 2026. The original agent transcripts were not
  found, so it marks its guesses. It ends with the owner's account and a
  timeline. Local paths in it are replaced with `<local path>`.
- `builds/`: the source of each surviving build.

## How the builds were copied

- Each build is a copy of its working tree as it was left: tracked files
  plus untracked files that were not ignored. Both Expo builds did their
  real work in untracked files after an initial template commit, so a copy
  of the commits alone would have shown only the template.
- Their git history is not kept. It holds one to fourteen commits per build
  and nothing beyond what the copy shows.
- Left out: `node_modules`, `deps`, `_build`, `.svelte-kit`, build output,
  `.env` files and Finder metadata.

## Changes made for publication

- The two Expo builds held real InstantDB app ids. Both are replaced with
  the placeholder `YOUR_INSTANTDB_APP_ID`
  (`builds/calmdo-instant/src/db/instant.ts`,
  `builds/cursor_instantdb/src/db.ts`).
- The Phoenix build's development and test `secret_key_base` values, which
  `mix phx.new` generates for local use, are replaced with a placeholder
  (`builds/calmdo_phoenix/config/dev.exs`, `config/test.exs`). Generate new
  ones with `mix phx.gen.secret` to run it.
- `builds/calmdo_phoenix/dev_log.md` mentions the default local Postgres
  login (`postgres` / `postgres`). That is the stock local development
  default, not a real credential.
