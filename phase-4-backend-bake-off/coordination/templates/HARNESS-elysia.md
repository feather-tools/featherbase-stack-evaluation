# Working environment

These describe this machine. The product requirements and engineering rules
are in the repository (README.md, ENGINEERING.md, openspec/).

## Stack

Elysia on Bun for the server; React with Vite for the browser UI. Choose versions, packages, layout and tooling the way
Elysia and its ecosystem would recommend.

## Databases

PostgreSQL 17 on localhost:5432. Your own login can create databases.

- `dev.env`: `DATABASE_URL` for development.
- `db.env`: `DATABASE_URL` for the application's real database. It holds
  data people rely on: never drop, reset or reseed it, and don't point dev
  servers or tests at it. Only migrations and the production start use it.
- For tests, create throwaway databases prefixed `todo_elysia_t_` and drop them
  afterwards.

## Ports

Default to 8103 for the app and 5203 for a separate development web
server, but read them from configuration; tests pick free ports.

## Before you commit a change

Run `CHECKLIST.md` in this folder.
