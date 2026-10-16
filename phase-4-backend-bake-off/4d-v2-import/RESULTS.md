# Phase 2 results: one feature, three stacks

In early October 2026 three AI builders each built the same feature from
scratch: importing an Excel or CSV file into Featherbase. Each worked on a
different backend stack:

- Elysia 1.4 on Bun, with Drizzle, Better Auth and pg-boss;
- AdonisJS 7.5 on Node, with its React starter kit (Inertia), Lucid,
  Bouncer, Drive and its own queue;
- Loco 1.2 on Rust, with SeaORM, Axum underneath and Loco's Postgres
  queue.

All three used React, Vite, Tailwind CSS and shadcn/ui in the browser, and
Postgres 17. The spec, the brief, the review process and the acceptance bar
were the same for all three. How the builds were run is in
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

| | Elysia | AdonisJS | Loco |
|---|---|---|---|
| Builder time | about 6½ h | about 7 h, plus a night lost to a hung test | about 7 h (measured) |
| Spec it started from | early spec | early spec | refined spec |
| Independent checks | design review + 5 | design review + 4 | design review + 4 |
| NOT YET verdicts | 3 | 3 | 2 |
| Findings | 38 (F1–F38) | about 30 (R/G/H) | 31 (K1–K31) |
| Worst finding | 500s on link columns, bad ids and undo | a lost right silently changed the plan | Rows to fix changed values on Save; a race added rows twice |
| Spec questions | 33 | 28 | 25 |
| Test-first | almost always | almost always | often not (admitted) |
| Code quality (verifier) | 8/10 | 8/10 | 7.5/10 |
| Accepted at | fcab5be | 2d16731b | 9e8bf01 |

At acceptance, against the same final spec (195 scenarios):

| | Elysia | AdonisJS | Loco |
|---|---|---|---|
| Scenarios with a test | 191 of 195 (1 not applicable) | 192 of 195 | 191 of 195 |
| Tests | 329 + 13 browser end-to-end | 372 | 49 unit + 241 integration + 12 browser end-to-end |

The scenarios without a test are the three about automations, which don't
exist yet. Elysia's one "not applicable" scenario describes refusing `.xls`
files, and that build reads them.

All three were accepted. Every finding of every check was fixed before
acceptance, and the coordinator ran each build's own test commands before
accepting it.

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
The suite was the slowest of the three, about 3 minutes.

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

**How the build went.** The surprise of the phase. Loco started a day late,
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

## The owner's hands-on verdict

The owner tried all three builds after acceptance, with the same sample
files (in [`try-files/`](try-files/)).

- All three felt very similar in use. None stood out on UX.
- Loco was the surprise: it was neither buggy nor sluggish.
- Elysia felt slow at first. That turned out to be the preview launcher's
  fault, not Elysia's: it gave Bun's API and Vite the same port, so each API
  call took about 5 seconds. On the production build in one process, the
  same call took 2 ms.

## The recommendation

**Elysia**, to be confirmed against AdonisJS in a grid round next: the same
two stacks build Excel-like grid editing, the part where both phase 1
builds had their worst bugs.

**Loco is dropped**, mainly for the cost of the agent loop:

- slow compiles and a `target/` folder that reached 17 GB;
- more severe bugs on the first pass than the others, even with a head
  start;
- little benefit from Rust's static types for Featherbase, because its
  tables are created at run time, so the types that matter are not known
  at compile time.

Between Elysia and AdonisJS the import result is close. Elysia's builder
was faster, its loop is much quicker, and its quality score was the same.
AdonisJS brings more first-party pieces and a steadier ecosystem. The grid
round is meant to settle it on the harder feature.

## Caveats

- **One feature only.** Import is a large feature, but it is one. The grid
  has its own failure modes.
- **Loco had a head start.** It started from a refined spec, and its design
  review was informed by the bugs the other two had already hit. Its
  results flatter it a little.
- **Builder times are partly self-reported.** Loco's was measured; the
  others combine progress logs and commit times. AdonisJS's includes a
  night-long hang that was not work.
- **The Elysia slowness seen in hands-on testing was the launcher's port
  clash**, not Elysia.
- Elysia's and AdonisJS's design reviews ran on Fable; every other agent
  ran on Opus.

## Where to look

| Folder | What |
|---|---|
| [`spec/`](spec/) | The final spec all three were held to (Featherbase `v2-rewrite` at 2c1d679). |
| [`decisions/`](decisions/) | The import decisions V1 to V16 and the evaluation decisions D81 to D87. |
| [`method/`](method/) | The build brief, how builders and verifiers were run, and the coordinator's log. |
| [`reports/`](reports/) | Every design review and verification report, per stack. |
| [`try-files/`](try-files/) | The sample workbooks used for testing by hand. |
| [`builds/`](builds/) | The three accepted builds, with full commit history. |
