# Featherbase v2 — Django build

The Import change (`openspec/changes/import-excel-or-csv`) built on Django 6.1,
Django Ninja and Procrastinate, with a React 19 front end. How it is built:
[`design.md`](openspec/changes/import-excel-or-csv/design.md); what comes from
the framework and what is hand-rolled: [`FRAMEWORK-USAGE.md`](FRAMEWORK-USAGE.md);
open spec questions: [`docs/spec-questions.md`](docs/spec-questions.md); the dated
log: [`docs/progress.md`](docs/progress.md).

## Set up from a fresh clone

You need Python 3.14 and [uv](https://docs.astral.sh/uv/), Node 24 with pnpm, and
Postgres 17 with a login that can create databases.

```sh
cp server/.env.example server/.env        # then fill in the database login
(cd server && uv sync && uv run python manage.py migrate && uv run python manage.py seed)
(cd web && pnpm install && pnpm exec playwright install chromium)
npm ci                                    # the pinned OpenSpec CLI
```

`seed` creates the demo users, all with the password `featherbase`: **siraj**
(Siraj, the app admin), **asha** (can create tables in Purchasing), **sam** and
**ravi**, and the modules Purchasing and Sales. `manage.py add_user` adds more;
there is no sign-up screen.

## Run it

```sh
python3 scripts/dev.py
```

It starts Django, a Procrastinate worker and the Vite dev server on ports the OS
chooses, and prints the URL (set `API_PORT` / `WEB_PORT` to fix them). Ctrl-C
stops all three. Imports run in the worker, so it must be running for an import
to finish.

## Test

```sh
./scripts/check.sh      # everything below, in order (about a minute)
```

| Command | What |
|---|---|
| `npx openspec validate --all --strict` | the spec is well formed |
| `python3 scripts/trace.py [--list]` | every scenario of a finished task has a test named after it, and every test names a scenario or a technical reason |
| `cd server && uv run pytest -q` | server tests, on a throwaway database `fb2_django_t_<hash of this checkout>`, created and dropped by the run |
| `cd web && pnpm typecheck` | TypeScript |
| `cd web && pnpm e2e` | Playwright browser tests, against Django serving the built app and a real worker, on their own database (`…_e2e`) and OS-chosen port |
| `cd web && pnpm gen:api` | regenerate the typed client from Django Ninja's OpenAPI |

## Try each slice

### Slice 1: a clean workbook becomes a table

1. `cd server && uv run python -m tests.make_file suppliers-40 /tmp/suppliers.xlsx`
   writes a clean 40-row workbook with Name, Code, Rating, Active and Since.
2. Sign in as **siraj** and choose **Import from Excel or CSV** on Purchasing.
3. Upload `suppliers.xlsx`. It has one sheet, so you go straight to the header row:
   row 1 is chosen.
4. **Next**: a new table **Suppliers** in Purchasing is chosen. Rename it if you like.
5. **Next**: each column shows its suggested type and why (Name and Code Text,
   Rating Whole number, Active Yes/No, Since Date), its first three values and
   "all 40 fit". Try changing a type and see the samples and count change.
6. **Preview import**: "40 will be added", and the button reads "Import 40 rows".
7. **Import 40 rows**: the line shows Queued, then Done with "40 added".
   **Open table** shows the 40 records.

Known gaps at this point: rows that don't fit aren't kept yet (Rows to fix is
slice 4), and existing tables, links, history and undo come in later slices.
