# 4d: the v2 Import bake-off (2 to 16 October 2026)

Elysia, AdonisJS, Loco and Django each built Featherbase v2's first
feature, Import from Excel or CSV, from scratch, against one spec. Start
with [`RESULTS.md`](RESULTS.md).

## The builds

| Folder | Stack | Branch | Built | Accepted at |
|---|---|---|---|---|
| [`builds/elysia`](builds/elysia) | Elysia 1.4 on Bun | `v2/elysia` | 2–3 Oct | fcab5be |
| [`builds/adonis`](builds/adonis) | AdonisJS 7.5 on Node | `v2/adonis` | 2–3 Oct | 2d16731b |
| [`builds/loco`](builds/loco) | Loco 1.2 on Rust | `v2/loco` | 3 Oct | 9e8bf01 |
| [`builds/django`](builds/django) | Django 6.1, Django Ninja and Procrastinate on Python 3.14 | `v2/django` | 13–16 Oct | 460b4d1 |

Each was imported with `git subtree`, so its full commit history is kept
with the original commit ids. Each history starts from the `v2-rewrite`
branch of the Featherbase repository (installing OpenSpec, then the spec
conventions), which shares no history with the first Featherbase. Each
build's README explains setup, tests and how to try each slice. Each also
carries its own copy of the spec in `openspec/`, with its `design.md`.

## What is in this folder

| Path | What |
|---|---|
| [`RESULTS.md`](RESULTS.md) | The comparison of all four builds and the recommendation |
| [`spec/`](spec/) | The final spec all four were held to (Featherbase `v2-rewrite` at 2c1d679) |
| [`decisions/`](decisions/) | The Import spec decisions, V1 to V21. The evaluation decisions (D81 onward) are in [`../coordination/DECISIONS.md`](../coordination/DECISIONS.md) |
| [`method/`](method/) | The build brief and how builders and verifiers were run |
| [`reports/`](reports/) | Every design review and verification report, per stack |
| [`try-files/`](try-files/) | The sample workbooks used for testing by hand; made-up data, every email on `example.com` |
| [`builds/`](builds/) | The four accepted builds, with full commit history |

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
- Django: the seeded people's password is `featherbase` unless
  `FEATHERBASE_DEMO_PASSWORD` is set
  (`builds/django/server/accounts/management/commands/seed.py`). Settings
  fall back to the secret key `dev-only-not-secret` when
  `DJANGO_SECRET_KEY` is unset, and `server/.env.example` has
  `change-me` and an empty database password.

The reports mention local files such as `secrets/fb2-elysia.env` and
scratch folders under `/private/tmp`. See
[`../../SECURITY-REVIEW.md`](../../SECURITY-REVIEW.md) for the scan results.
