# Coordinator state — read this first

Snapshot 2026-09-29. The coordinating session is compacting; this file is
the handoff. Decisions with reasons: DECISIONS.md (D1–D56, later ones
supersede earlier). Spec history: spec/CHANGELOG.md (S1–S17). Standard:
SPEC-CONVENTIONS.md. Per-round steps: ROUND-CHECKLIST.md. Verifier brief: VERIFY-CHECKLIST.md. Raw log: LOG.md.


## >>> CURRENT SNAPSHOT — 2026-09-29 ~19:45 IST (read this first; older sections below are history)

**Purpose:** choose the stack to rewrite Featherbase (memory: stack-evaluation-purpose).
The decisive test is change 07, a Frappe-like CRUD generator with great UX.

**Changes (canonical spec in spec/, S1–S29, decisions D1–D69):**
01 todos · 02 users · 03 priority + API contract · 04 projects + reliable editing ·
05 usability · 06 app layout (prototype.html) · 07 tables from Excel or on screen
(prototype.html, research.md) · 08 rebuild project management on tables + Milestones.
Production hardening is deferred (D64). Spec-gap reconciliation for 01–05 (Data blocks,
Rules at a glance; runs/02-05/*/SPEC-GAPS.md) is still to do with the owner.

**Status per stack** (`impl/<stack>` = accepted mainline):

| Stack | Accepted | In flight | Worktree / branch |
|---|---|---|---|
| Elysia | 01–06 (impl a489828) | 07 built at 068b982; verifier running → runs/07/elysia/VERIFY.md | elysia-tables / claude/elysia-tables |
| AdonisJS | 01–06 (impl 105b71e) | building 07 (builder sub-agent) | adonis-tables / claude/adonis-tables |
| Encore | 01–02 (impl fc914db) | 03–05 fixes at 6222380; re-check running → runs/02-05/encore/VERIFY-FIXES.md; then 06 in the same worktree | encore-fix05 / claude/encore-fix05 |

**Running sub-agents (resume with SendMessage by id):**
- Elysia builder `af41c004bffdf580e`: finished 07; next is change 08 once 07 is accepted.
- AdonisJS builder `a3a4421bb6056134d`: building 07; will send a midpoint note.
- Encore builder `abce99cc529fd8200`: finished the 03–05 fixes; next is 06 (layout) in encore-fix05 once the re-check passes.
- Verifiers: Elysia 07 `a94a1447de0d2daa1`, Encore fixes `a44686f7887677992`.
- Recordings `a866d4fe31eece14e`: mp4 walkthroughs into previews/recordings/, to send to the owner with SendUserFile.

**Previews running** (previews/README.md; owner is away on another Mac):
8101 AdonisJS 06 (real DB), 8103 Elysia 06 (real DB), 8113 Elysia 07 WIP at a8dc96b
(throwaway DB todo_elysia_t_preview07). Public tunnels were REFUSED by the permission
classifier; never retry them. The owner gets screenshots and recordings instead.

**Protocol now:** owner away, following by phone (Remote Control is on). Sub-agents only,
no chips (D66). After each change: sub-agent verification (VERIFY-CHECKLIST.md, 19 checks),
send screenshots, merge into impl/<stack> (sync only specs/, proposal.md, prototype,
ENGINEERING; never overwrite design.md, tasks.md or README), then the next change in a new
worktree. The owner reviews UX via screenshots. One question per message.

**Owner decisions awaiting use:** "screens look awesome" (Elysia 07). The owner is about to
give new instructions after compaction.

**To do when builders are idle:** rotate the todo_adonis DB password (printed once in a
verifier's output); clean old preview processes and leftover todo_*_t_* databases;
decide the Projects-entry count gap (Adonis gap #26).

**Findings so far (for the final report):** MCP use by Encore in 02–05 was 14 calls vs 246
Bash, a minor aid. Encore was slow on self-hosting (now deferred). Elysia's OpenAPI plugin
emitted invalid 3.1 (hand-repaired). AdonisJS has no OpenAPI generator (hand-built, valid).
Elysia 07 hand-rolled the grid on TanStack Table. shadcn defaults failed contrast in two
stacks. Timing and tokens per change are in each VERIFY.md.

## What we're doing

Building the same product — a Todo app evolving into project management —
on three stacks, guided and watched by the owner (Siraj), to learn how each
framework copes and to prove a reusable spec standard. Not a blind benchmark
any more (D34, D36). Comparison of framework-provided vs custom, timing,
correction rounds and causes, preserved first submissions.

Stacks: **AdonisJS (Node)**, **Elysia (Bun)**, **Encore.ts (Node)**; React +
Vite frontend on each. Order: breadth-first — all three do change 01, then
change 02 is refined and run across all three, and so on (D48).

## Where things are

| Path | What |
|---|---|
| `featherbase-stack-evaluation/` (this folder, local git, no remote) | Coordination: decisions, canonical spec, verification records. Workers never see it. |
| `spec/` | **Canonical spec** — README, ENGINEERING.md, `openspec/changes/01…06`. The coordinator edits it; stacks receive it via `impl/<stack>`. |
| `runs/01/<stack>/` | Per-change records: prompts, VERIFY*.md, TRACEABILITY.md |
| `templates/` | FIRST-CHANGE-PROMPT.md, HARNESS-<stack>.md, CHANGE-PROMPT.md (older) |
| `secrets/` (gitignored) | `<stack>.env` = admin DATABASE_URL per stack login; `docker-anon/` Docker client config |
| `../featherbase-stack-implementations/<stack>/` | One git repo per stack (single upstream commit a32c359, no remote). Branch `impl/<stack>` = accepted mainline + canonical spec. |
| `../featherbase-stack-implementations/<stack>-harness/` | What the worker gets: HARNESS.md, db.env (real DB), dev.env (dev DB) |
| Older, retired: `acceptance/`, `reference/`, `validation/`, `runs/launch.sh`, `templates/CONTRACT.md`, `templates/WORKER-PROMPT.md` | The first, strict-contract harness (D6–D30), superseded by the behaviour-only guided protocol. Kept as history. |

Databases (Homebrew Postgres 17, localhost:5432): per stack a login
`todo_<stack>` with CREATEDB, real DB `todo_<stack>` (never touched by dev or
tests), dev DB `todo_<stack>_dev`, disposable test DBs `todo_<stack>_t_*`.
Ports: Adonis 8101/5201, Encore 8102/5202, Elysia 8103/5203. Adonis listens on
IPv6 localhost only (use `http://localhost:8101`, not 127.0.0.1).

## Protocol (current)

1. **Spec first.** Specs are plain, brief, user-facing (D42). Two spec kinds in
   OpenSpec: the user spec (`basic-todos`, …) and one `technical` spec for rules
   with evidence, testable from outside, felt by users (D56). Everything else
   is an ENGINEERING.md review section (Framework, UI accessible names, Setup).
   **Evidence rule** (D54): no line without an incident behind it.
2. **Launch** a chip per stack per change (`spawn_task`, cwd = the stack's
   repo, so it gets a fresh worktree from `impl/<stack>`). Prompt from
   templates/FIRST-CHANGE-PROMPT.md. Worker model: Opus 5.5, effort medium
   (what the desktop default gave; keep equal).
3. **Guided build.** The worker walks the owner through its design first;
   proposes spec edits; the owner agrees in-session; the worker logs them in
   `docs/spec-changes-for-upstream.md`; the coordinator copies them into
   `spec/`, logs S-numbers, syncs every `impl/<stack>`, and tells workers to
   `git merge impl/<stack>` (D47).
   **Sync only `specs/` and `proposal.md`** of a change (and README/ENGINEERING)
   — never rsync the whole change folder: `design.md` and `tasks.md` belong to the
   worker (the S19 sync reset Adonis's agreed design; the agent restored it).
   **Never copy README.md over a repo's README** either: its application section
   is the builder's (the S22 sync dropped Elysia's; the agent restored it). Sync
   only the product part, by hand, or tell the builder to merge the product table.
4. **Coordinator messages workers directly** with `send_message` (session ids
   below): fixes, spec updates, rules. Behaviour-only descriptions of failures.
5. **Verify in a sub-agent** when a worker says ready (also start the README's dev servers and load the page — S20); for new or changed tests, break the behaviour in a scratch clone and confirm the test fails (a contains-match title check in Elysia passed with Escape broken) (only in this evaluation,
   see memory): fresh clone, README in order, commands, every scenario in a real
   browser by accessible names, probes, **two-way traceability audit** (spec →
   tests, tests → spec, built-but-unspecified), transcript timeline. Record to
   `runs/<change>/<stack>/VERIFY*.md`.
6. **Extras** (D52): keep, classify (later change / polish), adopt useful ones
   into the spec; only contradictions are defects. Tests are named after the
   scenario they prove (D50).
7. **Accept**: merge the worker branch into `impl/<stack>`; keep the session
   (never clear or archive — D51); next change = new chip.
8. **End of round**: ROUND-CHECKLIST.md (revisit ENGINEERING sections and the
   standard; rewrite the next change just in time, diffing against the
   previous version — D43, D49; seed and back up real DBs — D27).

## Status right now

| Stack | Change 01 | Session | Branch / worktree |
|---|---|---|---|
| **AdonisJS** run 2 | **Accepted, change 01 done** at 01a863d incl. S18 and S19 rounds (VERIFY-ACCEPT, VERIFY-S18, VERIFY-S19: fresh clone 51/51, 16/16 scenarios traced, specs match); merged into `impl/adonis`, design.md restored there. Session kept. | `local_cd7b1a2e-741d-41d9-aba7-58c86636aab2` | `claude/nice-babbage-faaa15` |
| AdonisJS run 1 | Archived pathfinder (strict contract). VERIFY.md, TRACEABILITY-less. | `local_17144bba-…` | `claude/suspicious-wing-e59bb1` |
| **Elysia** | **Accepted, change 01 done** at f25293f incl. dev-proxy fix and exact-match tests (VERIFY, VERIFY-ACCEPT, VERIFY-POST, VERIFY-EXACT: 11+25 tests, 3 mutations caught); merged into `impl/elysia`. Session kept. | `local_862980aa-5fa5-4ef5-9d3d-1baf149f4b55` | `claude/relaxed-bhaskara-aae24b` |
| **Encore** | **Accepted, change 01 done** at c48b8e9 (VERIFY-ACCEPT.md: 6+24 tests, 41/41 browser checks, 3 mutations caught); merged into `impl/encore`. Carry into 02: list field-clear/autofocus/opens-on-All as Built beyond; add a test protecting the internal-error masking middleware; pin "straight away" for done. | builder was a sub-agent; original session local_e6c3d91f… died | `claude/sharp-almeida-6962d0` |

### Phase 2 — unsupervised runs through change 05 (D57)

- Spec rewritten plainly for 02–05 (S22; dropped items listed in
  spec/CHANGELOG.md). Agents get: repo spec + ENGINEERING.md, harness
  HARNESS.md (environment only) and CHECKLIST.md (self-check = mirror of
  VERIFY-CHECKLIST.md). Prompts: runs/02-05/<stack>-prompt.md.
- D58: builders are now **sub-agents** I coordinate. Adonis/Elysia 02–05 chips
  (local_39f174b9…, local_db6e4b2d…) asked to finish change 02, commit, stop;
  then a sub-agent continues 03–05 in a new worktree from that commit.
  Encore's change-01 session died mid follow-up; a sub-agent is finishing it in
  worktree sharp-almeida-6962d0, then continues 02–05 after verification.
- Agents stop after 05 and report. Then: coordinator verifies each stack
  (sub-agent, VERIFY-CHECKLIST.md), owner tests by hand, spec gaps from
  docs/spec-changes-for-upstream.md reconciled into spec/, then change 06
  in a separate session per stack.

### Phase 2 status (2026-09-29, later)

- Elysia: 02–05 **accepted** (VERIFY.md + VERIFY-FIXES.md at 0e5475b), merged
  into impl/elysia. Change 06 builder = sub-agent (same fix builder), worktree
  elysia-06, told NOT to migrate the real DB until owner finishes testing the
  preview. Change 06 spec rewritten plainly (S23).
- Adonis: chip at change 04 (02 13ad26f, 03 959a1bf committed); let it reach 05.
- Encore: 01 accepted; 02–05 chip offered (task_4fbaa296) with official tooling
  (D60). Prompt: runs/02-05/encore-prompt.md.
- D61: change 06 = builder sub-agent per stack, launched as soon as that
  stack's 05 passes verification (Elysia first).
- Official agent tooling committed on every impl branch (D60); Adonis and
  Elysia 02–05 ran without it (arrived later) — they get it for change 06.

### Spec gaps to reconcile at the stop point

At reconciliation, also write a Data block and Rules at a glance for changes
01–05 (D65), answering the gaps.

Collected per stack in runs/02-05/<stack>/SPEC-GAPS.md (copied from each
branch's docs/spec-changes-for-upstream.md): Adonis 21 items (+ README-sync
and dirty-real-DB notes, both already handled), Elysia ~23. Reconcile with the
owner after all three reach 05: one question at a time, grouped by change.
Note: 02–05 chips ran at effort **high**; change-01 sessions at **medium**.

### Change 06 = app layout (D63), framework = 07

- Spec: openspec/changes/06-app-layout (+ prototype.html). Synced to all impl branches.
- Elysia: 06 **accepted** (runs/06/elysia/VERIFY.md, VERIFY-2.md; final 3f038ca), merged into
  impl/elysia (a489828). Change 07 builder = same sub-agent af41c004…, worktree elysia-tables.
  Framework WIP on claude/elysia-06 @ 30f9f9a is reusable input.
- Adonis: 02–05 **accepted** (VERIFY.md + VERIFY-FIXES.md at 5e7ff7f), merged into
  impl/adonis. 06 **accepted** (runs/06/adonis/VERIFY.md; final a8dbdce), merged (105b71e).
  Change 07 builder = sub-agent a3a4421b…, worktree adonis-tables.
- Encore: 02–05 built on chip (ebc9e7c). Verified (runs/02-05/encore/VERIFY.md): 02 ACCEPT;
  03/04/05 NOT YET (OpenAPI allowEmptyValue; version ints → 500; false Saved after lost
  reply; focus lost on disabled buttons). Fix builder = sub-agent, worktree encore-fix05
  (branch claude/encore-fix05, impl merged); then 06 in the same worktree.
  MCP use in 02–05: 14 calls vs 246 Bash — minor aid.
- TODO after builders idle: rotate the todo_adonis DB password (printed once in a
  verifier's tool output).

### The plan after change 06 (D67)

- DRAFT 07 (tables) + 08 (rebuild) written with prototype 07-tables/prototype.html;
  awaiting owner approval (Q73) before syncing to stacks.

- 07 = tables from Excel or on screen (generic CRUD generator): research brief
  → spec + UX prototypes → builders (sub-agents).
- 08 = rebuild project management on 07 (by definition or on screen),
  Milestones included; data carried over.
- Purpose: pick the stack to rewrite Featherbase (memory: stack-evaluation-purpose).

### Next steps

1. When Adonis says ready: sub-agent re-check of just the fixes (fresh clone,
   README in order, `npm test`, oversized id, the two tests, design.md list,
   traceability incl. `technical`). If green: merge its branch into
   `impl/adonis`; record acceptance.
2. When Elysia says ready: full verification sub-agent (as for Adonis — see
   runs/01/adonis-run2/VERIFY-FINAL.md for the brief's shape).
3. Prepare Encore exactly as Elysia was: disable sparse checkout, sync `spec/`
   into the repo and commit on `impl/encore`, add `.claude/` to
   `.git/info/exclude`, create `todo_encore_dev`, write `encore-harness/dev.env`,
   move old CONTRACT.md/acceptance into `runs/01/encore/harness-old/`, render
   HARNESS.md from templates/HARNESS-elysia.md (Encore.ts on Node, ports
   8102/5202, prefix `todo_encore_t_`; Encore dev may use its own Docker DB),
   render the prompt from templates/FIRST-CHANGE-PROMPT.md, launch the chip.
   Launch Docker first; pulls need `DOCKER_CONFIG=secrets/docker-anon` (D30).
4. After all three accept 01: end-of-round checklist, then the change 02
   (Users) refinement — carry in: a duplicate-email scenario; settle sessions
   vs tokens, password minimum, email case in design; seed real DBs first.
5. Leftover to clean when Elysia is idle: `todo_elysia_t_892f012e6fbc` (a test
   DB still present at snapshot time; may be in use).

## Change 01 as specified now

`basic-todos`: add (Add or Enter; blank not saved; Add unavailable while
blank; trimmed; newest first; order stays on rename/done), rename (button or
double-click; Save/Enter saves; Cancel/Escape leaves it), delete, done/not
done, filter All/Open/Done with counts that update live, empty list / empty
filter message, keep todos across reload and restart. `technical`: errors
don't reveal internals (NUL title). ENGINEERING change-01 section: Framework,
UI (accessible names), Setup (README from a fresh clone).

Product plan: 01 todos · 02 Users (sign up/in/out, shared list, creator and
last changer) · 03 priority and API contracts · 04 Projects and reliable
editing · 05 keyboard/usability · 06 declarative framework + Milestones ·
then personal lists. Changes 03–06 are still in the original long wording;
rewrite each just in time.

## What we've learned (use in later phases)

- Plain user specs plus a design conversation surface real gaps; long machine
  specs produced friction, not insight.
- The starter kit is the biggest architectural choice even within one
  framework (Adonis run 1: API kit + own React; run 2: Inertia React kit).
  Make it an explicit design-discussion item.
- Framework defaults surprise: Adonis trims strings, listens on IPv6 only,
  puts CSRF on the JSON API, stays on TypeScript 6.
- Agents certify from their own worktree; always verify from a fresh clone.
- Clean-checkout runs from different stacks collided on a fixed port (8113) —
  verification sub-agents must use an OS-picked free port, never a shared fixed one.
- A Finder `.DS_Store` got copied into the spec by rsync; `.DS_Store` is now ignored.
- Rewrites silently drop decisions — diff every rewrite (S3 lost two rules).
- Coordinator syncs must never overwrite worker-owned files (design.md, tasks.md).
- A passing test can prove nothing: break the behaviour on purpose and see it fail (Elysia's `toContainText` title check).
- Speculative rules (data-safety, operations, "extras don't change specs")
  were noise; only evidenced rules survive.
- A fixed strict harness (routes, pins, script names) fought the frameworks;
  behaviour-only + accessible names works.
- Separate dev DB prevents agents writing into the real DB (run 1 did).
- Machine hazards: Docker Desktop's credential helper blocks on a Keychain
  prompt (use the anonymous config); the Claude CLI needed re-login for
  headless runs (headless is no longer used).
- Owner preferences: one question per message; verification in sub-agents
  (this evaluation only); keep every session for later comparison.

## Timing so far (change 01)

- Adonis run 1: 34 min assignment → delivery; ~15 min tool time; 281k output tokens.
- Adonis run 2: first ready 04:57Z after ~70 min active with the owner (18
  owner messages); through final round ~1h53m active, 21 owner + coordinator
  messages; 219k output tokens. Setup tool time ~2.4 min.
