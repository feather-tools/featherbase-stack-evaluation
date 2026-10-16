# Amp-era stack evaluation (Todo benchmark, Sept 27-28 2026)

Source: root Amp thread "Benchmark featherbase stack" (T-01a0e343-28c4-7766-a26d-d0ecb1f5dfd0), public page, fetched and parsed from its SSR payload (58 message timestamps, ~150 role blocks). Raw HTML kept in /private/tmp/claude-501/amp-threads/. All times UTC (owner is probably IST, +5:30).

## Important caveats up front

- **The nine child threads could not be read.** Fetching each returns the Amp "Sign in" page (all private, "Viewer owns thread: true" per the root's tool output). So no deeper level and no worker transcripts. Everything below about the children comes from what the root manager thread relayed: worker delivery reports, the manager's summaries, and tool output metadata (titles, message counts, creation times).
- Timing: the thread is 2026-09-27 14:27 to 2026-09-28 06:08 UTC, only about 9 days before 2026-10-06. If "pre-Claude-coordinated" was meant as a much earlier era, this may not be what the owner remembered. Guess: it is the immediate predecessor of the current evaluation (the manager here was Amp's own agent, model not stated in the page text).
- Model names for Amp agents are not shown in the extracted text. Workers were "Medium" mode, the suite builder "High", the later manager asked for a "Large orb" (bigger sandbox) after a memory error.
- Numbers below (times, pass counts, rubric scores) are the manager agent's claims, not independently verified. Some candidate numbers were the manager's own words ("session judgments").

## When

- Root thread start: 2026-09-27 14:27 UTC. Last owner activity: 2026-09-28 ~06:08 UTC (archiving all threads). About 16 hours wall clock, with a long gap (~09-27 23:00 to 09-28 00:40 UTC, owner away).
- Child workers launched 2026-09-28 01:21 UTC; manager "Large orb" thread 02:49 UTC.

## The goal

Owner's own words: "build a framework that would allow us to build an ERP application, and we started off with to-do lists to keep the scope very minimal." (also: "The long-term goal is a framework that lets coding agents declare repetitive CRUD behavior" and extract it "from real applications, not design it upfront"). A fresh empty branch of Featherbase (orphan branch `benchmark/todo-stacks`, only OpenSpec installed), PR #362 in the featherbase repo. Not calmdo; not a Frappe clone as such, though Featherbase's Table metadata idea is referenced.

Six candidate stacks were fixed in the first prompt: (1) React/Vite + Elysia/Bun, (2) React/Vite + Fastify/Node, (3) React/Vite + Hono (run on Node), (4) React/Vite + Axum, (5) Leptos + Axum, (6) React/Vite + Encore.ts. Seven gated stages were prescribed (spec, rubric, shared Playwright suite, parallel release-1 builds, release-2 Projects, extraction proposals, framework extraction). Only gates 1-4 ran.

## Process actually run

1. Gate 1: stack-neutral Todo spec in OpenSpec. Owner found it too verbose and asked for simplification (2,579 to 1,611 words); also had Gate 2 shortened (4,050 to 999 words).
2. Gate 2: ten-category weighted rubric (correctness/guardrails 22%, agent success 15%, contract 10%, migration 10%, a11y 10%, custom-code clarity 8%, operations 8%, complexity 7%, iteration speed 5%, extraction suitability 5%). Raw throughput deliberately not scored.
3. Gate 3: a High-mode thread built a manager-owned black-box Playwright suite (85 cases; later 87, then 93 as gaps were found). Self-tested with 18 deliberately faulty controls (11/11 selftests). Opened as PR #362; owner waived review.
4. Gate 4: six identical Medium-mode worker threads (one per stack), same frozen contract commit. Independently run by the manager, then a second "Large orb" manager thread because of memory errors on the first.
5. Owner also asked for a side-by-side Hono vs Elysia code walkthrough thread.

## Per stack

"Built" = full release-1 Todo app with tests, retained Postgres DB, committed locally on its own branch (none pushed or deployed).

| Stack | Done | First delivery (incl. setup/debug) | Manager-triggered repair rounds | Final suite |
|---|---|---|---|---|
| React + Elysia/Bun | Built | ~30m | 2 | 93/93 |
| React + Hono (Node) | Built | ~35m | 2 | 93/93 |
| React + Encore.ts | Built, then rebuilt on native typed APIs | ~41m | 3 + native-feature refactor | 93/93 |
| Leptos + Axum | **Built** (native + WASM, cargo-leptos) | ~44m | 5 | **91/93** |
| React + Fastify/Node | Built | ~47m | 4 | 93/93 |
| React + Axum | Built | ~49m | 3 | 93/93 |

Rubric totals reported by the manager: Elysia/Fastify/Hono tied 68.75, React/Axum 65.75, Encore 62, Leptos 58.25. The manager stressed these are session judgments, not statistical rankings, and "do not establish an ERP-framework winner".

### Leptos + Axum (built, not just discussed)
- Worker built a full app: `check.sh` (fmt/clippy native+WASM), unit tests, production build. Delivery commit fcff10b, final fix a2f1ac3 on `benchmark/r1-leptos`.
- Cold cargo-leptos install about 9m17s, first release build 2m18s; later builds 17-28s (vs about 1-3s for the TS stacks).
- Problems: toolchain install was heavy; repeated recovery-state bugs (a repair accidentally removed normal "Retry"; a later repair needed a second fix); it was the only stack where Enter-to-create did not work; stale "Saving..." feedback; most repair rounds (5).
- Failed 2 frozen checks (rename-then-immediate-focus assertions). Manager's diagnostic: old code left focus on BODY, revised code restored focus by next animation frame. Recorded as 91/93, not adjusted. Earlier 85/87 on the original 87-case suite for keyboard focus.
- Manager's read: "most implementation friction here, but this is evidence about one implementation, not proof against Rust frontends."
- Owner never commented specifically on Leptos beyond treating Rust/Axum as a separate question.

### React + Axum (built)
- Rust backend with React frontend, dual toolchain. First suite run 76/85; candidate failures were React checkbox/list semantics and axe issues, not Rust ones. 3 repair rounds. Final 93/93. Manager: extra cost "more justified if a Rust backend is a deliberate long-term requirement"; Rust did not prevent React-side recovery bugs and does not keep a handwritten OpenAPI in sync.

### Elysia/Bun (built)
- Fastest feedback loop (build ~1.2s, checks ~0.7s). Only stack with Enter-to-save-rename working. Problem found by walkthrough: mutation handlers return `Response.json`, which bypasses Elysia's response validation (invalid output gives 422 as a normal object but 200 as a raw Response, per a pinned probe). Owner picks it as the leader (below).

### Hono (Node)
- Compact; OpenAPI and types hand-maintained, so contract duplication that would recur per resource (the manager said this was this implementation's choice; Hono RPC or zod-openapi could avoid it).

### Fastify/Node
- Needed config for input coercion, idle DB pool errors, lost-response reconciliation (4 repair rounds, one optional). Minor visual issue (checkbox alignment). Pinned probe: serializer missing required field gave 500, `minimum:0` accepted, extra fields stripped.

### Encore.ts
- First worker chose raw HTTP handlers and a handwritten API contract, bypassing Encore's typed endpoints; manager recorded this as an agent design detour, not a framework limit. Revised to typed APIs plus `SQLDatabase`.
- Genuine friction: the one built image cannot adapt to an injected per-test DATABASE_URL (infra config fixes host/db/user, only password via env), no documented standalone migration command, slow production-image build (~68s), and a Docker container-name release race on restart (86/87 on the original suite; fixed later).
- Manager clarified Encore.ts is TypeScript business logic on a Rust infrastructure runtime, not an all-Rust app.

### Stacks only researched/discussed, never run
- **Loco** (Rust, Rails-inspired), **SeaORM/Seaography**, **AdonisJS**, **Phoenix** (Elixir), plus Svelte vs SvelteKit (owner asked for it as a seventh comparison; manager recorded it but explicitly never started it). All discussed from docs/knowledge, "documentation-based candidates, not independently tested". Rails was mentioned only via the owner's DHH remark. No Amp thread tried Svelte.

## Findings across all stacks (the useful, stack-independent ones)
- Uncertain-create recovery bugs occurred in all six (draft overwritten by recovery, idempotency key reuse, "Check status" lost after an unrelated action). Manager: "agents struggle with asynchronous UI state", not a backend-language issue.
- Passing acceptance tests did not mean polish: Enter-to-create worked everywhere but Leptos; Enter-to-save-rename only in Elysia (owner noticed this by hand first); all six lost focus after create/conflict review and kept stale success feedback.
- Harness errors caused rework too (missing idempotency key in outage test, disappearing-checkbox assertion, incomplete Docker termination check, undersized orb, missing browsers). Manager kept those out of candidates' defect counts.
- First-submission test totals were "polluted" and cannot rank initial quality.

## Outcome
- No final winner; the six-way judgment stopped at "Gate 4" with the contract frozen (PR #362 never merged).
- Owner leaning, after seeing results: "more inclined to Elysia... and your loco looks quite inspiring to me" (also worried about Fastify's older ecosystem versus "code is cheap, rewrite from scratch?"). Manager advised against rewriting commodity infrastructure and to look at AdonisJS and Loco.
- Owner redirected: "Our objective is not to build a to-do list... a framework that would allow us to build an ERP." and asked about Rust safety/performance (DHH's Rails-to-Rust claim), wanting "safe web frameworks... on the Rust side rather than starting everything from scratch."
- Next round chosen: three contenders, **AdonisJS, Encore, Elysia**, with the same React/Vite frontend. Leptos, Axum, Hono, Fastify were dropped from round 2.
- Contract rewritten into five product phases (basic Todo, evolved fields/migrations, Projects + reliable editing, usable UI, declarative framework with named extension points, then Milestones). Owner rejected mixing manager/benchmark instructions into the spec: "The fact that we are trying multiple things should all be completely kept out of those requirements." Users/guests/permissions deferred. Old comparison contract and harness moved to branch `archive/todo-comparison-2026-09-28`; PR #362 final commit a32c359. A copyable manager prompt for an Opus thread on a Large orb was produced; whether it was launched is not in this thread.
- Owner then asked to archive all threads (done, including the root).

Reasons given by the manager for the leaning, as claims: Elysia had the best combination of fast delivery, fewer repairs and keyboard finish; but "Elysia itself did not supply" the keyboard behaviour (the agent wrote it in React).

## Per-thread index

| Thread id | Decoded start (UTC) | Title (from root's tool output) | Summary |
|---|---|---|---|
| T-01a0e343-28c4-7766-a26d-d0ecb1f5dfd0 | 2026-09-27 14:27 | Benchmark featherbase stack (root; first message: "start this from empty folder of featherbase...") | Manager thread: six-stack Todo benchmark, gates 1-4, follow-up strategy talks, five-phase contract rewrite, archive. |
| T-01a0e577-2b37-768b-a049-be11a1338831 | 2026-09-28 00:43 | Build manager-owned Todo benchmark conformance suite | High-mode thread; delivered 85-case Playwright suite, 11/11 selftests, 112 messages. Private, not readable. |
| T-01a0e59a-7699-765f-b323-5687603f3c09 | 2026-09-28 01:21 | Todo benchmark R1 - React/Vite + Elysia/Bun | Worker; built, 312 messages, branch benchmark/r1-elysia. |
| T-01a0e59a-7d76-762e-8973-ad3171ef72c0 | 2026-09-28 01:21 | Todo benchmark R1 - React/Vite + Fastify/Node | Worker; built, 335 messages, branch benchmark/r1-fastify. |
| T-01a0e59a-946a-74f4-95c1-f1705225966f | 2026-09-28 01:21 | Todo benchmark R1 - React/Vite + Hono/Node | Worker; built, 270 messages, branch benchmark/r1-hono. |
| T-01a0e59a-9bec-768b-9014-aa56da94f63d | 2026-09-28 01:21 | Todo benchmark R1 - React/Vite + Axum | Worker; built, 356 messages, branch benchmark/r1-react-axum. |
| T-01a0e59a-a269-722d-bd76-9e5dbac06b65 | 2026-09-28 01:21 | Todo benchmark R1 - Leptos + Axum | Worker; built, 598 messages (most), branch benchmark/r1-leptos. |
| T-01a0e59a-a86f-7381-a938-8f51d42806c3 | 2026-09-28 01:21 | Todo benchmark R1 - React/Vite + Encore.ts | Worker; built then refactored to typed APIs, 534 messages, branch benchmark/r1-encore. |
| T-01a0e5ea-cf02-759f-a2e1-50b89dc86a00 | 2026-09-28 02:49 | Todo benchmark manager - Large orb | Second manager on bigger sandbox; ran final 87 then 93-case suites, wrote gate4-large-comparison.md; 550 messages. |
| T-01a0e5f0-59a0-76ae-8783-c38431290308 | 2026-09-28 02:55 | Side-by-side code walkthrough - React + Hono vs Elysia | Read-only walkthrough; 143 messages; found Hono header-key vs Elysia body-key, manual Zod vs route schemas, `Response.json` bypass. |

Thread ids decoded from UUIDv7 prefix; the child ids' decoded times match the "Created" values reported in the root (to within seconds).

## Gaps and uncertainties
- No child transcripts (private). Worker internals, error messages and exact prompts beyond the first ~350 characters are unseen. The worker prompt text itself was truncated in the root.
- The detailed Gate 4 report `gate4-large-comparison.md` and polish JSON were files in the Amp sandbox (/home/user/workspace/...), not retrievable here; only the manager's summary tables are captured.
- Repair-round counts, times and rubric scores are manager estimates; the manager admitted it had "not a reliable coding-hours ledger".
- Not tested anywhere: Loco, AdonisJS, Phoenix, Rails, Svelte/SvelteKit, SeaORM, ERP-scale behaviour, real screen readers/devices, release 2 and framework extraction. No calmdo or Frappe-clone discussion in the root thread.
- Whether the phase-based three-way (Adonis/Encore/Elysia) round was ever launched in Amp is unknown from these threads.
- The owner's "Leptos" wording: Leptos was one of the six fixed stacks and was actually built, so the memory matches.
