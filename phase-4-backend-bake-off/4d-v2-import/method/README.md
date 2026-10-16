# How the v2 builds were run

Three builders built the same OpenSpec change, Import from Excel or CSV,
from scratch: one on Elysia, one on AdonisJS, one on Loco. A coordinating
agent ran them, decided spec questions and accepted the results. The owner
tested only at the end.

## Files here

- [`V2-BUILD-PROMPT.md`](V2-BUILD-PROMPT.md): the brief every builder got.
  Loco's builder got the same brief, with its stack, checkout and database
  filled in.
- [`coordinator-log.md`](coordinator-log.md): the coordinator's raw log of
  the builds, in IST, written as things happened.

## The setup

- Each builder was a Claude Opus 5.5 sub-agent with its own checkout, its
  own branch and its own Postgres database and login. Pushing was disabled
  in every checkout.
- Every checkout started from the `v2-rewrite` branch of the Featherbase
  repository. That branch holds only the new spec and its conventions, and
  shares no history with the first Featherbase.
- Elysia and AdonisJS started on 2 October from the early spec. Loco
  started a day later, on 3 October, from a spec already refined by the
  other two builds' questions (D87).
- Scope: the Import change plus a thin foundation (sign-in, per-table
  rights, runtime tables and columns, records with versions and history, a
  trash, profile settings, a read-only table view). No grid editing.

## The loop

1. **Design first.** Each builder read the whole spec and its framework's
   official docs and agent material, ran small throwaway spikes, then wrote
   `design.md`, `FRAMEWORK-USAGE.md` and a list of spec questions. It
   stopped there.
2. **Design review.** An independent reviewer read the design against the
   spec and the earlier builds' failures, and returned "approve with
   changes" with a numbered list. All three designs got that verdict. The
   Elysia and AdonisJS reviews ran on Fable; from 2 October every agent ran
   on Opus (D86), so Loco's review did too.
3. **Test-first vertical slices.** The spec's `tasks.md` has seven slices.
   For each task the builder wrote the scenario's test, saw it fail, made it
   pass, and committed. Each slice ended with its "Try it" done in a real
   browser. Tests are named exactly after spec scenarios, and a small
   script traces scenarios to tests both ways.
4. **Independent checks after slices 1, 4 and 7.** A fresh Opus verifier
   cloned the build into its own scratch folder, used its own throwaway
   database, followed the README from the top, and then:
   - ran every command the README names;
   - walked every scenario through the API and the browser;
   - probed the hard parts: two people at once, a table changed after the
     preview, `kill -9` mid-import, real Excel cells, very large files;
   - broke the code on purpose in a copy ("sabotage") to see that a test
     fails;
   - scored code quality against the deep-modules vocabulary;
   - returned ACCEPT, PASS or NOT YET, with numbered findings.
5. **Fix rounds and focused re-checks.** The builder fixed each finding
   with a test seen red first. A shorter verifier run then re-checked just
   the fixes and anything the fixes could have touched.
6. **Acceptance by the coordinator's own commands.** Before accepting a
   build, the coordinator ran the build's own commands itself, never taking
   the builder's word:
   - Elysia: typecheck, `bun test`, the browser suite, the trace script, a
     clean tree;
   - AdonisJS: lint, typecheck, `node ace test`, the trace script, a clean
     tree;
   - Loco: `scripts/test.sh` (unit and integration), `cargo clippy -D
     warnings`, the browser suite, `openspec validate`, a clean tree.

   The results are in the log entries marked ACCEPTED.

## Spec questions under delegation (D85)

On 2 October the owner delegated every spec question to the coordinator, so
the builds would not stop for approvals. The coordinator:

- decided each question a builder raised, with its reason;
- recorded it as a numbered decision (V1 to V16) in
  [`../decisions/import-decisions-2026-10-01.md`](../decisions/import-decisions-2026-10-01.md);
- amended the spec on the `v2-rewrite` branch;
- told every builder, so all three were held to the same final spec.

Elysia and AdonisJS had started from the early spec, so each had a spec
sync round near the end: tests retagged to the final scenario names and
the missing scenarios built. All three were accepted against the same final
spec, commit 2c1d679, which is the copy in [`../spec/`](../spec/).

## Safety rules the builders worked under

- Never push, and never touch another checkout.
- Never print credentials. Test databases only with the given prefix,
  dropped afterwards.
- Free ports chosen by the OS. Never stop a process you did not start.

The log records the slips that happened anyway, such as a verifier printing
a local database password into its own transcript, and what was done about
each.
