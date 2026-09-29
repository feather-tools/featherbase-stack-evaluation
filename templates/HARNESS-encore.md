# Working conventions

These sit alongside the product requirements in the repository. They add no
product behaviour.

## Stack

Encore.ts on Node.js for the server; React with Vite for the browser UI.
Choose versions, packages, project layout, API shape and tooling the way
Encore and its ecosystem would recommend.

## Use the framework first

Before building any capability, use what the framework or its official
ecosystem provides. Hand-roll only when it doesn't, and say why. Where the
framework ships a migration tool, create the schema with it.

Keep `FRAMEWORK-USAGE.md` at the repository root: for every capability the
application needs, say **native** (which facility) or **custom** (and why).

## Tests trace to the spec

Name each test after the spec scenario it proves. Don't build or test
behaviour that isn't in the spec; propose a spec edit instead.

## Databases

PostgreSQL 17 on localhost:5432. Your own login can create databases.

- `dev.env` — `DATABASE_URL` for development. Use this while building.
  If Encore manages its own local database during development (`encore run`),
  that is fine too.
- `db.env` — `DATABASE_URL` for the application's real database. Never drop,
  reset or reseed it, and don't point dev servers or tests at it.
- For tests, create disposable databases prefixed `todo_encore_t_` and drop
  them afterwards.

Keep credentials out of source and logs.

## Browser controls

Give the UI these accessible names, so it can be driven the way a screen
reader would find it:

- textbox **New todo title** and button **Add**
- a list with one list item per Todo, showing its title as text
- in each item: a checkbox **Done**, and buttons **Rename** and **Delete**
- while renaming: textbox **Todo title** and buttons **Save** and **Cancel**
- filters: controls named **All**, **Open** and **Done**, each showing its
  count (the count may be part of the name, e.g. "Open 3")

## Machine notes

- The Encore CLI (v1.58.6) is installed and Docker is running; Encore's
  Postgres image (`encoredotdev/postgres:18`) and `node:slim` are already
  pulled.
- On this machine Docker's credential helper can hang on image pulls. Run
  Docker and Encore commands with
  `DOCKER_CONFIG=/Users/siraj/Desktop/NonDropBoxProjects/featherbase-stack-evaluation/secrets/docker-anon`
  (an anonymous client config; public images only).

## Ports

Serve on 8102; use 5202 if a separate development web server is needed.
