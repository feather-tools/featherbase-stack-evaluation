# Framework usage

What this build takes from Django and its community, and what it writes
itself, with the reason. The design behind each choice is in
`openspec/changes/import-excel-or-csv/design.md` (section numbers below).

Sources read before choosing: the Django 6.1 documentation and release notes
(docs.djangoproject.com/en/6.1, including `ref/tasks`), the Django Ninja
documentation and its installed source, the Procrastinate documentation
("How to: Django" and "Test Procrastinate interactions"), and the openpyxl and
phonenumbers documentation. None of Django, Django Ninja or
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
| Uploads | Upload handlers spool to a temporary file over 2.5 MB; a custom `FileUploadHandler` raises `StopUpload` past 50 MB (§5) | A 50 MB file never sits in memory, and a 60 MB one is stopped while it arrives |
| The preview snapshot | `django.core.signing` (§2.4) | Signs the previewed counts and fix-row set, so `start` stores what the person saw |
| Transactions | `transaction.atomic()`, savepoints, `on_commit` | One transaction per import (§7); rechecks of waiting rows run in `on_commit` (§9.3) |
| Connection timeouts | `DATABASES[...]["OPTIONS"]` (`lock_timeout`, `idle_in_transaction_session_timeout`) and `SET LOCAL` in the job (§7.3) | |
| Progress outside the transaction | A second `DATABASES` alias, `progress`, to the same database, `CONN_MAX_AGE=0` | Django dedupes it in tests, creating the test database once; it also holds the import's session run lock (§7.1) |
| CSRF on sign-in | `csrf_protect` on the two operations Ninja leaves unauthenticated (§3) | |
| Commands | Management commands: `seed`, `add_user`, `grant`, `procrastinate worker`, `export_openapi_schema` | `grant` stands in for the rights screen that doesn't exist yet |
| Time zones | `USE_TZ`, `zoneinfo` | |
| Serving the built SPA | A catch-all view; WhiteNoise for static files | WhiteNoise is the community's standard for static files without a separate web server |

## From the community

| Concern | Library | Why this one |
|---|---|---|
| API, validation of requests, OpenAPI | Django Ninja 1.7 | One schema system for validation and the OpenAPI document; payloads aren't model-shaped. DRF + drf-spectacular weighed and rejected (§3) |
| Typed client | openapi-typescript, openapi-fetch, openapi-react-query | Types generated from Ninja's document, wrapped as TanStack Query hooks |
| Background jobs | Procrastinate 3.10 | Postgres only; per-key job locks give the Queued state in FIFO order; defers inside Django's transaction; heartbeats and `get_stalled_jobs()` for the sweep; `retry=False`, `queueing_lock` for Run again, separate `imports` and `maintenance` queues. django-tasks-db (beta, no 6.1), django-q2 and Celery weighed (§6) |
| Postgres driver | psycopg 3 | Django's recommended driver; `psycopg.sql` composes runtime-table SQL safely (§10) |
| .xlsx | openpyxl's defused XML parser and built-in number-format table; the sheet XML is read by our adapter | See the hand-rolled table: openpyxl's read-only reader drops or corrupts values in several valid files |
| .csv | Python's `csv` module, `csv.Sniffer` | Standard library |
| Hardened XML parsing | defusedxml | openpyxl's XML helpers use it when installed, so DTD entities in an upload are refused |
| Password-protected and old .xls workbooks | olefile | Finds the `EncryptedPackage` stream of an encrypted workbook, or the `Workbook` stream of an .xls, which is refused (V17) |
| Phones | phonenumbers | Google's libphonenumber: validity per country and the international layout |
| Tests | pytest, pytest-django | The community's usual runner; the test database name carries a per-checkout suffix (§14.1) |
| OpenAPI check | openapi-spec-validator (dev only) | Fails the run if Ninja's document isn't valid OpenAPI |
| Test files | XlsxWriter, msoffcrypto-tool, xlwt (dev only) | XlsxWriter writes cached formula values and formats; msoffcrypto-tool encrypts a workbook; xlwt writes a real old-format .xls for its refusal |
| Browser tests | Playwright (TypeScript) | |
| UI | React 19, Vite, TanStack Router and Query, Tailwind CSS v4, shadcn/ui | Given |

## Hand-rolled, and why

| What | Why it isn't a library |
|---|---|
| `ExcelFormat`: interpreting and rendering Excel number-format codes (General, decimals, thousands, `00000`, percent, currency, scientific, date order and precision) | No maintained Python library does it. openpyxl reads format codes but doesn't render them. The Python port of SheetJS's formatter (`ssf` 0.2.2, last released 2020) fails to start on Python 3.14 with current Babel. Kept to the codes the spec needs, with a test per case. |
| The .xlsx sheet reader (`imports/spreadsheet/_xlsx.py`, `_ooxml_strings.py`) | openpyxl's read-only reader was used first and, under review, failed on valid files: it expands sparse rows to the sheet's full width (a 5 KB file took seconds and could take hours), drops cells written out of column order or without references, deletes `x005F_` and leaves `_x000D_` undecoded in text, turns a 1904 serial 0 into a time, collapses Excel's serial 60 into serial 59, and needs a second pass to see formulas without values. One streaming pass over the OOXML parts gives raw values, formulas and formats together, so the rules (dates, escapes, formulas) live in one place. openpyxl still parses the XML (defused) and supplies the built-in number formats |
| The rights backend and its two tables | django-guardian (generic object permissions via a generic foreign key) and `rules` (predicates) don't fit the fixed set of five table rights plus one module right; two indexed tables and a `has_perm` backend are smaller (§2.4) |
| Runtime-table SQL (`tables/_runtime_sql.py`) | Django models are fixed at start-up; tables created at run time aren't models. Identifiers come only from integer ids and are quoted by psycopg (§10) |
| Advisory locks and the lock order (`tables/locks.py`) | Django has no advisory-lock API; the community packages wrap the same SQL calls and know nothing of our lock order (§8.1). The run lock is used from slice 1; the import locks from slice 3 (link targets, shared) and slice 4 (fixes) |
| The key rule (`tables/keys.py`), stored as `Table.name_key` and, for key and unique columns, `k_<id>` (from slice 3) | One Python implementation, stored beside the value and indexed, so no SQL copy of the rule can drift (§2.2) |
| The save hook (`records.on_saved`), built with Rows to fix in slice 4 | Instead of a Django signal, so `records`' dependency on Rows to fix is explicit and runs after commit (§2.6) |
| Import liveness (`history.state`, `history.sweep`, the stall rule) | Procrastinate gives the heartbeats and `get_stalled_jobs()`; a stalled job whose run lock is free is dead, so it is finished as failed (freeing its lock) and its line interrupted. Whether a claimed import still runs is a try-lock on its session run lock. A frozen worker is idle in its transaction, where `pg_cancel_backend` does nothing, so after `FEATHERBASE_STALL_SECONDS` (5 minutes) without progress both its sessions are terminated (§7.3) |
| Encoding detection for CSV, and telling a text file from a binary one (`imports/spreadsheet/_csv.py`) | Three cases (BOMs, UTF-8, Windows-1252 with its five undefined bytes read as Latin-1) don't justify `charset-normalizer`'s guessing. A file that decodes but is more than 1% control characters (beyond a few) is binary, not a CSV |
| Dates written as text (`tables/values/_text_dates.py`) | The spec's rule (one order per column, decided by the values that can only be read one way, else mine; never the other way) is the spec's own; `dateutil.parser` guesses per value, which is exactly what it forbids |
| Phones not valid for their country (`tables/values/_phones.py`) | libphonenumber gives the layout of valid numbers; the spec's fallback ("+<code> " and the file's grouping, one leading 0 dropped) is the spec's own |
| Link matching and labels (`tables/links.py`) | A link matches the key column by the one key rule, then the display column (Q9), never the id; one query per batch for the keys a file names, one per page for labels |
| Rows to fix (`rows_to_fix/service.py`, `export.py`) | The spec's waiting rows have no library: held cells, rechecks after commit, group fixes in batches. A batch of waiting rows is written back with one `UPDATE … FROM unnest(…)`, because Django's `bulk_update` builds a CASE per field and row (2.5 s per 2,000 rows). The export writes typed cells with openpyxl: numbers as numbers, text never as a formula |
| Reasons and their codes (`tables/values/reasons.py`) | The spec's reason texts, spelt once, with a code each so fixes and rechecks never match text |
| The trace script (`scripts/trace.py`) | Project-specific: spec scenarios against test markers and Playwright titles |
