# Phase 2: the v2 Import bake-off (October 2026)

Elysia, AdonisJS and Loco each built Featherbase v2's first feature, Import
from Excel or CSV, from scratch, against one spec. Start with
[`RESULTS.md`](RESULTS.md).

## The builds

| Folder | Stack | Branch | Accepted at |
|---|---|---|---|
| [`builds/elysia`](builds/elysia) | Elysia 1.4 on Bun | `v2/elysia` | fcab5be |
| [`builds/adonis`](builds/adonis) | AdonisJS 7.5 on Node | `v2/adonis` | 2d16731b |
| [`builds/loco`](builds/loco) | Loco 1.2 on Rust | `v2/loco` | 9e8bf01 |

Each was imported with `git subtree`, so its full commit history is kept
with the original commit ids. Each history starts from the `v2-rewrite`
branch of the Featherbase repository (installing OpenSpec, then the spec
conventions), which shares no history with the first Featherbase. Each
build's README explains setup, tests and how to try each slice. Each also
carries its own copy of the spec in `openspec/`, with its `design.md`.

## Local-only development seeds

These builds commit a few values that look like secrets. None is a real
credential; each exists only for a local development or test database:

- Loco: every seeded person's password is `12341234`
  (`builds/loco/featherbase/src/fixtures/users.yaml`, which also holds
  fixture API keys), and the development and test configs hold the JWT
  signing secrets that `loco new` generates for local use. The production
  config reads `JWT_SECRET` from the environment and has no default.
- AdonisJS: the seeded people share a development-only password,
  `DEV_PASSWORD` in `builds/adonis/database/seeders/main_seeder.ts`. The
  build commits `.env.test`, an AdonisJS convention that holds only
  `SESSION_DRIVER=memory`, and `.env.example` with empty values.
- Elysia: the seed generates a random password into the ignored `.env` on
  first run, so none is committed.

See [`../SECURITY-REVIEW.md`](../SECURITY-REVIEW.md) for the scan results.

## Changes made for publication

- Absolute local paths in the copied documents (the brief, the reports and
  the log) are replaced with `<local path>` or `<scratch path>`. Paths
  inside the imported build histories are left as they were.
- The reports mention local files such as `secrets/fb2-elysia.env`. Those
  were never part of this repository.
- The sample workbooks hold made-up data; every email address is on
  `example.com`.
