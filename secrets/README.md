# Local test credentials

These are **local-only test credentials**, committed on purpose so anyone with access to this repo can run and test the builds (owner decision D89, 16 October 2026).

**They are not production secrets.**
- Every database login is for a throwaway Postgres database on `localhost:5432`.
- Every user is a seeded test user at `@example.com`.
- Nothing outside the machine that ran the evaluation uses them.

To use them on your own machine, create the same logins in your local Postgres, or point the env files at your own.

| File | What it holds | Used by |
|---|---|---|
| `fb2-elysia.env` | the Postgres login and database for the v2 Elysia build, plus its test-database prefix `fb2_elysia_t_` | phase 4d, `builds/elysia` |
| `fb2-adonis.env` | the same for the v2 AdonisJS build (`fb2_adonis_t_`) | phase 4d, `builds/adonis` |
| `fb2-loco.env` | the same for the v2 Loco build (`fb2_loco_t_`) | phase 4d, `builds/loco` |
| `fb2-django.env` | the same for the v2 Django build (`fb2_django_t_`) | phase 4d, `builds/django` |
| `adonis.env` | the Postgres connection string for the to-do-to-tables AdonisJS build (`todo_adonis`) | phase 4b, `builds/adonis` |
| `elysia.env` | the same for the Elysia build (`todo_elysia`) | phase 4b, `builds/elysia` |
| `encore.env` | the same for the Encore build (`todo_encore`) | phase 4b, `builds/encore` |
| `reference.env` | the same for the reference harness database (`todo_reference`) | phase 4b, `validation/` |
| `adonis-seed-users.txt` | sign-ins of the seeded test users in the 4b AdonisJS build | phase 4b |
| `elysia-seed-users.txt` | sign-ins of the seeded test users in the 4b Elysia build | phase 4b |
| `review07-users.txt` | test users created for the change 07 review of Elysia and AdonisJS | phase 4b, `runs/07` |
| `latest-users.txt` | test users for the latest 4b preview builds | phase 4b |
| `docker-anon/` | an empty Docker config (`{}`), used to pull public images without a sign-in | phase 4b, Encore's dev database |

The v2 builds' own seeded users have their passwords in each build's README or seed code:
- Loco and AdonisJS: in the seed code.
- Django: `featherbase`, given in its README.
- Elysia: `SEED_PASSWORD`, which its seed writes into the build's gitignored `.env`.
