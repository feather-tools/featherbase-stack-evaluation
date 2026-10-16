# 4d results: one feature, four stacks

In October 2026 four AI builders each built the same feature from scratch:
importing an Excel or CSV file into Featherbase. Each worked on a different
backend stack:

- Elysia 1.4 on Bun, with Drizzle, Better Auth and pg-boss;
- AdonisJS 7.5 on Node, with its React starter kit (Inertia), Lucid,
  Bouncer, Drive and its own queue;
- Loco 1.2 on Rust, with SeaORM, Axum underneath and Loco's Postgres
  queue;
- Django 6.1 on Python 3.14, with Django Ninja for the API, Procrastinate
  for jobs and psycopg 3 (added on 13 October, D88).

All four used React, Vite, Tailwind CSS and shadcn/ui in the browser, and
Postgres 17. The spec, the brief, the review process and the acceptance bar
were the same for all four. How the builds were run is in
[`method/`](method/README.md).

## The feature

The spec is the OpenSpec change in
[`spec/openspec/changes/import-excel-or-csv/`](spec/openspec/changes/import-excel-or-csv/):
195 scenarios over three specs.

- Spreadsheet import: upload, choose the sheet and header row, pick a new
  or existing table, review each column's suggested type, preview, import
  in the background, see history, undo.
- Reading cell values: what each Excel cell becomes in each column type,
  exactly (percent, currency, dates with milliseconds, formulas, phones,
  leading zeros).
- Rows to fix: rows that don't fit wait in a list where people fix,
  assign, discuss or discard them, then join the table through the normal
  save.

## At a glance

| | Elysia | AdonisJS | Loco | Django |
|---|---|---|---|---|
| Builder time | about 6½ h | about 7 h, plus a night lost to a hung test | about 7 h (measured) | about two days elapsed (13–14 Oct), including about 2½ h of Codex rounds and several hours lost to network dropouts |
| Spec it started from | early spec | early spec | refined spec | final spec |
| Independent checks | design review + 5 | design review + 4 | design review + 4 | design review + 4 |
| NOT YET verdicts | 3 | 3 | 2 | 3 |
| Findings | 38 (F1–F38) | about 30 (R/G/H) | 31 (K1–K31) | 37 (D1–D37) |
| Worst finding | 500s on link columns, bad ids and undo | a lost right silently changed the plan | Rows to fix changed values on Save; a race added rows twice | rows went into another person's table (D24) |
| Spec questions | 33 | 28 | 25 | 23 |
| Test-first | almost always | almost always | often not (admitted) | yes, each fix's test seen failing first |
| Codex review rounds | none | none | none | 23, on slice 1 (V18) |
| Code quality (verifier) | 8/10 | 8/10 | 7.5/10 | 8/10 (7, 7, 7.5 at earlier checks) |
| Accepted at | fcab5be | 2d16731b | 9e8bf01 | 460b4d1 |

At acceptance, against the same final spec (195 scenarios):

| | Elysia | AdonisJS | Loco | Django |
|---|---|---|---|---|
| Scenarios with a test | 191 of 195 (1 not applicable) | 192 of 195 | 191 of 195 | 191 of 195 (1 not applicable) |
| Tests | 329 + 13 browser end-to-end | 372 | 49 unit + 241 integration + 12 browser end-to-end | 510 pytest + 30 browser end-to-end |
| Full check | about 80 s | about 3 min | 30–45 s per incremental test build, before the tests run | about 7 min (`scripts/check.sh`) |

The scenarios without a test are the three about automations, which don't
exist yet. Elysia's one "not applicable" scenario describes refusing `.xls`
files, and that build reads them.

All four were accepted. Every finding of every check was fixed before
acceptance.

## Every check, with its worst finding

Severity is the verifier's own: High, Medium or Low. The design reviews
returned "approve with changes" with a numbered list, not graded findings.

| Stack | Check | Commit | Verdict | Worst finding |
|---|---|---|---|---|
| Elysia | Design review | | Approve with changes | |
| | [VERIFY-1](reports/elysia/VERIFY-1.md), slice 1 | 1c58e8d | NOT YET | Medium: 500s and SQL leaks on bad input (F1–F4); a repeated header name kills the job (F6) |
| | [VERIFY-2](reports/elysia/VERIFY-2.md), slices 1–4 | 662755a | NOT YET | Medium: a bad profile time zone turns every plan into a 500 (F15); a formula with no saved value read as blank (F16) |
| | [VERIFY-3](reports/elysia/VERIFY-3.md), slices 1–7 | f525ed4 | NOT YET | Medium: 500s on a table with a link column (F22), on a non-numeric id (F23) and on undo (F24); no data lost |
| | [VERIFY-4](reports/elysia/VERIFY-4.md), the fixes | 3f616d3 | ACCEPT | Low: Run again sits in Queued for a minute after `kill -9` (F32) |
| | [VERIFY-5](reports/elysia/VERIFY-5.md), spec sync | 486b12e | ACCEPT | Low: over 128 MB says "Failed to fetch" (F35); test gaps |
| AdonisJS | Design review | | Approve with changes | |
| | [VERIFY-1](reports/adonis/VERIFY-1.md), slice 1 | 54984b4 | NOT YET | High: the spec's upload errors hidden behind a 500 (F1); leading zeros lost (F2); key, unique and required not enforced (F3) |
| | [VERIFY-2](reports/adonis/VERIFY-2.md), slices 1–4 | e6e587d | PASS | Medium: a choice suggested that its own values don't fit (G1); a NUL fails the whole import (G2) |
| | [VERIFY-3](reports/adonis/VERIFY-3.md), slices 1–7 | 1608773 | NOT YET | Medium: losing a right silently changes the plan instead of refusing (H1) |
| | [VERIFY-4](reports/adonis/VERIFY-4.md), fixes and spec sync | e7bf21f4 | NOT YET | Medium: a refused Run again or Restore shows Inertia's developer overlay (H13); accepted after a limited re-check of H13–H15 |
| Loco | Design review | | Approve with changes | |
| | [VERIFY-1](reports/loco/VERIFY-1.md), slice 1 | fa2482d | ACCEPT | Medium: the preview offers an import the run refuses (K1); CSV promised but not read (K3) |
| | [VERIFY-2](reports/loco/VERIFY-2.md), slices 1–4 | c831680 | NOT YET | High: Rows to fix changes values on Save (K12); "Link to…" lost at import (K15) |
| | [VERIFY-3](reports/loco/VERIFY-3.md), slices 1–7 | 83e7336 | NOT YET | High: a fix and a Save on the same row add it twice (K19) |
| | [VERIFY-4](reports/loco/VERIFY-4.md), the fixes | 5d38383 | ACCEPT | Medium: each fix re-checks the whole table (K26); queue order lost (K27); one editor's cell edits refused as a conflict (K29); fixed before acceptance |
| Django | [Design review](reports/django/DESIGN-REVIEW.md) | 77d25cf | Approve with changes | It caught repeats of earlier builds' bugs (K19, K12, K26, R2, K22, H1) before any code |
| | [VERIFY-1](reports/django/VERIFY-1.md), slice 1 | f296458 | NOT YET | High: rows that didn't fit were reported as sent to Rows to fix but not stored (D1); after a worker crash, a dead job's lock kept later imports into that table queued for good (D2) |
| | [VERIFY-2](reports/django/VERIFY-2.md), slices 1–4 | 8821b10 | NOT YET | High: Rows to fix didn't scale with one large import (D16); a refetch under an open editor defeated the version check (D18) |
| | [VERIFY-3](reports/django/VERIFY-3.md), slices 1–7 | b48fb73 | NOT YET | High: Start decided the destination again, so rows could go into another person's table (D24) |
| | [VERIFY-4](reports/django/VERIFY-4.md), the fixes | 460b4d1 | ACCEPT | Low: a few milliseconds of Importing before the table is held (D34), and three more lows |

## Elysia

**How the build went.** The fastest builder and the quickest loop. Its API
tests ran in seconds and the full suite in about 80 s, so the agent could
try things often. The first two checks found bad input giving 500s and
leaks, and settings accepting bad time zones. The final check found the
worst problems: importing into a table with a link column gave a 500, the
error handler itself threw on non-numeric ids, and undo against a trashed
linked table hit a foreign-key 500. One fix round closed them. It then
needed two focused re-checks for the spec sync and small findings.

**What the agent ran into** (from its `FRAMEWORK-USAGE.md`,
`docs/progress.md` and the reports):

- Eden, Elysia's typed client, turns any response string that looks like a
  date into a `Date` by default, which would silently change a text value.
  It had to be switched off on every client.
- Testing in-process with `app.handle` takes a different path from a
  listening server, and hid an error-handler crash. The tests now use a
  real port.
- Elysia validates a body before an auth macro runs, so a bad body with no
  session gets 422 rather than 401.
- The single-page-app fallback route shadowed Better Auth's routes in
  production, and Better Auth could not see client IP addresses until the
  builder passed them through.
- pg-boss polling left imports "Queued" for 2 to 4 seconds; LISTEN/NOTIFY
  fixed it.
- Bun 1.3.9 has no `Temporal`. Bun's default body limit (128 MB) cut off
  very large uploads with a bare "Failed to fetch" instead of the spec's
  message.
- The official Elysia skill and docs steered the design (one instance per
  controller, macros for auth). The builder departed from them in two
  places, with reasons: modules throw domain errors instead of returning
  `status()`, and are plain functions rather than classes.

**Strongest at:** speed of the agent loop and module design. The verifier
scored it 8/10: one `prepare()` shared by the preview and the job, each
rule written once, one transaction path for every Rows-to-fix write. Its
concurrency handling was also strong: advisory locks, one import per table
at a time, versions on waiting rows and a crash noticed within seconds.

## AdonisJS

**How the build went.** The most framework-native build. The design used
first-party packages for nearly every need: Lucid, VineJS, auth, Bouncer
for rights, Drive for the original files, `@adonisjs/queue` for imports,
Japa for tests. The first check found the spec's error messages hidden
behind 500s and key and unique rules not enforced; the second passed. A
test that died with a transaction open hung the suite overnight, which cost
a night. The final check found the worst problem: when a person lost a
right during an import, the plan silently changed instead of refusing.
The suite was the slowest of the first three, about 3 minutes.

**What the agent ran into:**

- `@adonisjs/queue` is marked experimental, and exports no way to start a
  worker inside a test process; about 20 lines mirror `queue:work`.
- Test helpers: `testUtils.db().truncate()` returns a teardown instead of
  truncating, and does not know about a second schema. Japa and Lucid do
  not create a database per run.
- Lucid saves one model at a time, and runtime tables have no models, so
  batch inserts and updates went through the query builder. The query
  builder offers no `FOR KEY SHARE`.
- `@adonisjs/lock` keeps its lock rows outside the transaction, so a crash
  would leave a lock held; a Postgres advisory lock was used instead.
- The body parser reports both `.xls` and a password-protected `.xlsx` as
  the same type, so file sniffing was hand-written.
- node-pg turns a Postgres `date` into a local-midnight JavaScript date; a
  type parser was needed. The router's number matcher let ids past 2^31
  reach Postgres.
- The test runner ignored SIGTERM while a leaked transaction held locks.
  This is what hung the suite overnight.
- shadcn's utils alias did not resolve with the starter kit's layout.

**Strongest at:** concurrency and framework leverage. The verifier called
concurrency "the build's strength": one lock order written once, attempt
guards, heartbeats and a sweep, all surviving `kill -9` and pause-and-resume
probes. Rights live in Bouncer policies. Its weak spot was a large
Rows-to-fix module and the mapping from an import mode to a right, written
three times.

## Loco

**How the build went.** The surprise of the first three. Loco started a day late,
from a spec already refined by the other two builds' questions, and with a
design review informed by their bugs. Its first check passed outright. The
second and third each found serious first-pass bugs:

- Rows to fix stored the shown text and changed values on Save;
- link targets were not stored, so Save gave a 500;
- a fix and a Save racing each other added a row twice, and keyed tables
  deadlocked.

The builder fixed each one structurally (one cell reader and one rule
checker shared by import and Rows to fix) and the last check accepted it.
Test-first was weak, and the builder said so. In slice 1 the code came
before the tests. In slices 2 and 4 the tests were written first but not run
red before the code, so the builder proved them afterwards by breaking the
code on purpose.

**What the agent ran into** (from its "Friction met" list and progress
log):

- Compile times and disk. The first build took 1 min 14 s and incremental
  test builds 30 to 45 s. `target/` grew to 17 GB and filled the disk during
  one verification; the builder later built without incremental compilation
  and debug info to keep it near 2.5 GB.
- `cargo loco db entities` fails with a formatting error unless the
  `rustfmt` component is installed, and refuses sea-orm-cli 1.x. One of its
  errors prints the database URL with the password.
- The template sets the connection pool to 1, which deadlocks a worker that
  needs a second connection.
- `generate scheduler` writes a file that `start --all` does not read.
- Loco's generators pluralise `rows_to_fix` to `rows_to_fixes`, cannot infer
  a migration from its name, and write a stub file that clashes with a
  module.
- The template's front-end client expects `{code, message}` errors, but
  Loco sends `{error, description}`.
- Loco has authentication but no authorization layer, and its queue has no
  per-key serialisation, so rights and the per-table import lock were
  hand-written.
- Tests run jobs inside the request, so worker concurrency is untested.

**Strongest at:** the frozen-worker path, where the final check rated it
ahead of both others, and a clean single reader and rule checker once the
second check forced them. Rights sit in one `access` module. The verifier
scored it 7.5/10, docked for a whole-table re-check after each fix and a
hand-rolled queue order.

## Django

**How the build went.** The last to start, on 13 October, from the final
spec and with a design review that checked for every earlier build's bugs.
The review caught repeats of six of them before any code was written. The
builder then picked up the owner's new global rule, a Codex review after
every non-trivial change, and ran 23 Codex rounds on slice 1 (about 2½
hours and 2,070 added lines, mostly tests and Excel-format hardening)
before the owner turned Codex off for this build, to match the others
(V18). No other build had Codex rounds.

Those rounds hardened the cell reading, which never failed a check, but
not the parts that decided the checks. Every one of the first three checks
found a High:

- rows that didn't fit were reported as sent to Rows to fix and lost (D1);
- a dead worker's lock blocked the table for good (D2);
- Rows to fix didn't scale to one large import, and a refetch under an
  open editor defeated the version check (D16, D18);
- Start chose the destination again, so rows could go into another
  person's table (D24).

Each was fixed structurally, and the fourth check accepted it with four
lows. Network dropouts stopped the builder four times, once overnight, and
one verifier died with no report and had to be rerun. That cost several
hours, and none of it was Django's fault.

**What the agent ran into** (from its `FRAMEWORK-USAGE.md`,
`docs/progress.md` and the reports):

- Django models are fixed at start-up, so runtime tables are hand-written
  SQL composed with psycopg; Django has no advisory-lock API.
- `bulk_update` builds a CASE per field and row (2.5 s per 2,000 rows), so
  waiting rows are written with one `UPDATE … FROM unnest(…)`.
- No maintained Python library renders Excel number formats; the Python
  port of SheetJS's formatter fails to start on Python 3.14. openpyxl's
  read-only reader failed on valid files (sparse rows expanded to full
  width, cells out of order dropped, escaped text mangled, Excel's serial
  60 collapsed), so the sheet reader was written over the OOXML parts.
- Procrastinate tasks must be registered through a Blueprint in
  `PROCRASTINATE_ON_APP_READY`. A dead worker's job keeps its lock until
  application code frees it.
- shadcn's CLI rewrote imports to an unrelated npm package, `cn`.
  openapi-typescript needed `--default-non-nullable false`. Babel names
  Asia/Kolkata "GMT+05:30" unless looked up through its old name. Sign-in
  through the Vite proxy failed Django's CSRF origin check.
- None of Django, Django Ninja or Procrastinate publishes an `llms.txt` or
  agent skills.
- No Python type checker is configured; an ad hoc mypy run reported 23
  errors, mostly missing Django stubs.
- The full check grew to about 7 minutes, the slowest of the four. A
  `timeout` around it killed only the shell and left pytest running.

**Strongest at:** the background job. The final check called it "still
the strongest of the four builds": an attempt guard, a session run lock,
a stall rule that ends a frozen worker's sessions, and Run again leaving
Queued in 0.3 s after `kill -9`. Django's own facilities carried auth,
object rights (`has_perm`), file storage, signing of the preview snapshot
and transactions. Its weak spots: the Rows-to-fix service is 756 lines and
mixes concerns, and reason text still drives some behaviour.

## The owner's hands-on verdict

The owner tried Elysia, AdonisJS and Loco after acceptance, with the same
sample files (in [`try-files/`](try-files/)).

- All three felt very similar in use. None stood out on UX.
- Loco was the surprise: it was neither buggy nor sluggish.
- Elysia felt slow at first. That turned out to be the preview launcher's
  fault, not Elysia's: it gave Bun's API and Vite the same port, so each API
  call took about 5 seconds. On the production build in one process, the
  same call took 2 ms.
- Django was accepted on 16 October and started for the owner to try that
  day. His verdict on it is not recorded yet.

## The recommendation

**Elysia is recommended.** Its builder was the fastest, its loop is by far
the quickest, its quality score matched the best, and no check found a High
in it.

**Elysia, AdonisJS and Django go to a grid tie-break:** the three build
Excel-like grid editing, the part where both 4b builds had their worst
bugs. The Import result between them is close:

- AdonisJS brings the most first-party pieces and a steady ecosystem, and
  the strongest concurrency handling of the first three.
- Django brings a mature framework and the strongest background job of the
  four, but needed three NOT YETs with Highs and has the slowest loop.

**Loco is dropped**, mainly for the cost of the agent loop:

- slow compiles and a `target/` folder that reached 17 GB;
- more severe bugs on the first pass than the others, even with a head
  start;
- little benefit from Rust's static types for Featherbase, because its
  tables are created at run time, so the types that matter are not known
  at compile time.

## Caveats

- **One feature only.** Import is a large feature, but it is one. The grid
  has its own failure modes.
- **Loco and Django had a head start.** Loco started from a refined spec;
  Django from the final one, ten days later. Both design reviews were
  informed by the bugs the earlier builds had hit. Their results flatter
  them a little.
- **Django also had 23 Codex rounds** on slice 1, which no other build had.
- **Builder times are not comparable across all four.** Loco's was
  measured; Elysia's and AdonisJS's combine progress logs and commit times,
  and AdonisJS's includes a night-long hang. Django's is elapsed time over
  two days, broken by network dropouts and the Codex rounds.
- **The Elysia slowness seen in hands-on testing was the launcher's port
  clash**, not Elysia.
- Elysia's and AdonisJS's design reviews ran on Fable; every other agent
  ran on Opus.
- The owner has not yet tried Django by hand.

## Where to look

| Folder | What |
|---|---|
| [`spec/`](spec/) | The final spec all four were held to (Featherbase `v2-rewrite` at 2c1d679). |
| [`decisions/`](decisions/) | The import decisions V1 to V21. The evaluation decisions D81 onward are in [`../coordination/DECISIONS.md`](../coordination/DECISIONS.md). |
| [`method/`](method/) | The build brief and how builders and verifiers were run. The coordinator's log is [`../coordination/LOG.md`](../coordination/LOG.md). |
| [`reports/`](reports/) | Every design review and verification report, per stack. |
| [`try-files/`](try-files/) | The sample workbooks used for testing by hand. |
| [`builds/`](builds/) | The four accepted builds, with full commit history. |
