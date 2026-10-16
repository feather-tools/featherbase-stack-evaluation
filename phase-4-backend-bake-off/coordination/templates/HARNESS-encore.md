# Working environment

These describe this machine. The product requirements and engineering rules
are in the repository (README.md, ENGINEERING.md, openspec/).

## Stack

Encore.ts on Node.js for the server; React with Vite for the browser UI. Choose versions, packages, layout and tooling the way
Encore and its ecosystem would recommend.

## Databases

PostgreSQL 17 on localhost:5432. Your own login can create databases.

- `dev.env`: `DATABASE_URL` for development.
- `db.env`: `DATABASE_URL` for the application's real database. It holds
  data people rely on: never drop, reset or reseed it, and don't point dev
  servers or tests at it. Only migrations and the production start use it.
- For tests, create throwaway databases prefixed `todo_encore_t_` and drop them
  afterwards.

## Machine notes

- The Encore CLI (v1.58.6) is installed and Docker is running; Encore's
  Postgres image (`encoredotdev/postgres:18`) and `node:slim` are pulled.
- Docker's credential helper can hang on image pulls here. Run Docker and
  Encore commands with
  `DOCKER_CONFIG=/Users/siraj/Desktop/NonDropBoxProjects/featherbase-stack-evaluation/secrets/docker-anon`
  (an anonymous client config; public images only).
- If Encore manages its own local database during development (`encore run`),
  that is fine; the production start uses the real database (`db.env`).

## Ports

Default to 8102 for the app and 5202 for a separate development web
server, but read them from configuration; tests pick free ports.

## Before you commit a change

Run `CHECKLIST.md` in this folder.
