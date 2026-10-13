# Framework usage

What this build takes from Django and its community, and what it writes
itself, with the reason. The design behind each choice is in
`openspec/changes/import-excel-or-csv/design.md` (section numbers below).

Sources read before choosing: the Django 6.1 documentation and release notes
(docs.djangoproject.com/en/6.1, including `ref/tasks`), the Django Ninja
documentation and its installed source, the Procrastinate documentation
("How to: Django" and "Test Procrastinate interactions"), and the openpyxl,
xlrd and phonenumbers documentation. None of Django, Django Ninja or
Procrastinate publishes an llms.txt or official agent skills (checked
2026-10-13: Django's `/llms.txt` redirects to the docs home page; Ninja's and
Procrastinate's return 404).

## From Django itself

| Concern | Django facility | Notes |
|---|---|---|
| Fixed tables | ORM models and migrations | Every fixed table (users, modules, tables, columns, rights, history, comments, uploads, imports, rows to fix) |
| Users | `django.contrib.auth`, custom user model (`AbstractUser`) from the first migration | As the docs recommend for new projects; profile settings are fields on it (§4) |
| Sign-in | `authenticate`, `login`, `logout`, database sessions, CSRF middleware | Ninja's `django_auth` enforces CSRF on cookie-authenticated calls |
| Object rights | A custom authentication backend's `has_perm(user, perm, obj)` | Django's documented hook for object-level permissions (§2.4) |
| Value validation | `EmailValidator`, `URLValidator`, `full_clean()` on fixed models | Cell reading rules beyond that are the spec's own (§2.1) |
| Original files | Storage API (`STORAGES`, `FileSystemStorage`), `FileResponse` | Swappable for S3 later without code changes (§11) |
| Uploads | Upload handlers spool to a temporary file over 2.5 MB | A 50 MB file never sits in memory |
| Transactions | `transaction.atomic()`, savepoints, `on_commit` | One transaction per import (§7) |
| Progress outside the transaction | A second `DATABASES` alias to the same database | Django dedupes it in tests, creating the test database once (§6) |
| Signals | `django.dispatch.Signal` (`rows_saved`) | Rows to fix listens for saves of keys and links (§9) |
| Commands | Management commands: `seed`, `add_user`, `procrastinate worker`, `export_openapi_schema` | |
| Time zones | `USE_TZ`, `zoneinfo` | |
| Serving the built SPA | A catch-all view; WhiteNoise for static files | WhiteNoise is the community's standard for static files without a separate web server |

## From the community

| Concern | Library | Why this one |
|---|---|---|
| API, validation of requests, OpenAPI | Django Ninja 1.7 | One schema system for validation and the OpenAPI document; payloads aren't model-shaped. DRF + drf-spectacular weighed and rejected (§3) |
| Typed client | openapi-typescript, openapi-fetch, openapi-react-query | Types generated from Ninja's document, wrapped as TanStack Query hooks |
| Background jobs | Procrastinate 3.10 | Postgres only; per-key job locks give the Queued state; defers inside Django's transaction; heartbeats. django-tasks-db (beta, no 6.1), django-q2 and Celery weighed (§6) |
| Postgres driver | psycopg 3 | Django's recommended driver; `psycopg.sql` composes runtime-table SQL safely (§10) |
| .xlsx | openpyxl (read-only mode) | Number formats, cached formula values (`data_only`), error cells, hidden sheets, millisecond dates (§2.2) |
| .xls | xlrd with `formatting_info=True` | Reads every number format the reading rules use (§2.2, Q2) |
| .csv | Python's `csv` module, `csv.Sniffer` | Standard library |
| Password-protected workbooks | olefile | Finds the `EncryptedPackage` stream of an encrypted workbook |
| Phones | phonenumbers | Google's libphonenumber: validity per country and the international layout |
| Tests | pytest, pytest-django | The community's usual runner; fixtures for the two-connection and worker tests |
| Test files | XlsxWriter, xlwt, msoffcrypto-tool (dev only) | XlsxWriter writes cached formula values and formats; xlwt writes .xls; msoffcrypto-tool encrypts a workbook |
| Browser tests | Playwright (TypeScript) | |
| UI | React 19, Vite, TanStack Router and Query, Tailwind CSS v4, shadcn/ui | Given |

## Hand-rolled, and why

| What | Why it isn't a library |
|---|---|
| `ExcelFormat`: interpreting and rendering Excel number-format codes (General, decimals, thousands, `00000`, percent, currency, scientific, date order and precision) | No maintained Python library does it. openpyxl reads format codes but doesn't render them. The Python port of SheetJS's formatter (`ssf` 0.2.2, last released 2020) fails to start on Python 3.14 with current Babel. Kept to the codes the spec needs, with a test per case. |
| The rights backend and its two tables | django-guardian (generic object permissions via a generic foreign key) and `rules` (predicates) don't fit the fixed set of five table rights plus one module right; two indexed tables and a `has_perm` backend are smaller (§2.4) |
| Runtime-table SQL (`tables/_runtime_sql.py`) | Django models are fixed at start-up; tables created at run time aren't models. Identifiers come only from integer ids and are quoted by psycopg (§10) |
| Advisory locks (`tables/locks.py`) | Django has no advisory-lock API; the community packages wrap the same two SQL calls |
| Crash detection for imports | Procrastinate's stalled-job detection depends on heartbeat timing; a try-lock on the import's run lock is exact (§7) |
| Encoding detection for CSV | Three cases (BOMs, UTF-8, Windows-1252) don't justify `charset-normalizer`'s guessing |
| The trace script (`scripts/trace.py`) | Project-specific: spec scenarios against test markers and Playwright titles |
