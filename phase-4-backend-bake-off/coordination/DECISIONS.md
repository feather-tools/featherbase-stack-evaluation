# Stack evaluation — design decisions

Management record for comparing AdonisJS/Node, Encore.ts and Elysia/Bun
implementations of the project-management product
(`siraj-samsudeen/featherbase` @ `a32c359` on `benchmark/todo-stacks`).
Never shown to implementation workers.

## Settled

- **D1 — Framework-native first (principle, wording TBD).** Implementations
  may differ in architecture; what must not happen is a worker hand-rolling a
  capability its framework (or official ecosystem) already provides —
  migrations, typed requests/responses, validation, etc. Hand-rolling needs a
  written reason. (2026-09-28)
- **D2 — Management location.** This folder, local git repo, no remote.
  First submissions, failures and corrections are committed here. (2026-09-28)

- **D3 — Isolation.** Three separate local clones holding only `a32c359`,
  one branch each (`impl/adonis`, `impl/encore`, `impl/elysia`), in the
  sibling folder `../featherbase-stack-implementations/{adonis,encore,elysia}/`
  — nothing hidden sits above or beside a worker. No push until owner review,
  and only with owner approval. Worker transcripts are audited for any read
  outside the worker's own clone; any access is recorded as a finding.
  (2026-09-28)

- **D4 — Workers.** Three separate Claude Code desktop sessions, one per
  clone, launched by the coordinator. Model Opus 5.5 for all; identical
  effort and permission mode. Correction rounds go to the same session.
  Timestamps come from transcripts. (2026-09-28)

- **D5 — Frontend baseline = pinned versions; each worker scaffolds its own.**
  Frontend pins: react 19.3.0, react-dom 19.3.0, vite 8.3.1,
  @vitejs/plugin-react 6.1.1, typescript 7.0.2 (frontend only — backends use
  whatever TypeScript their framework supports; a framework needing an older
  TS is recorded as a finding). No starter is committed; frontend scaffolding
  time counts as implementation time. (2026-09-28)

- **D6 — Acceptance suite is visible to workers.** Owner's intent
  (2026-09-28): state expectations as precisely as possible, as in real work,
  and let workers' contact with the suite expose mistakes in the acceptance
  criteria. Workers may run it and iterate. A worker challenge to a test
  (contradicts the spec, ambiguous, over-specified) is logged as a finding
  against the suite; if upheld, the fix is a harness correction applied to all
  three stacks equally. The coordinator's independent rerun always uses the
  master copy kept here, never the worker's copy. "First runnable delivery" =
  the worker's first reported delivery, whatever its own suite result.

- **D7 — Fixed HTTP contract (harness constraint).** Overrides change 01's
  "routes are implementation choices" so one suite runs unchanged on all
  three. Adds no behaviour beyond the spec.

  | Operation | Request | Success | Missing record |
  |---|---|---|---|
  | Health | `GET /api/health` | 200 | – |
  | List | `GET /api/todos` | 200 `[{id, title}]` | – |
  | Create | `POST /api/todos {title}` | 201 `{id, title}` | – |
  | Read | `GET /api/todos/:id` | 200 `{id, title}` | 404 |
  | Rename | `PATCH /api/todos/:id {title}` | 200 `{id, title}` | 404 |
  | Delete | `DELETE /api/todos/:id` | 204 | 404 |

  Id type is the worker's choice (suite treats it as opaque). Error body
  shape is not prescribed (ENGINEERING: no mandated error envelope); the
  suite checks status codes only. (2026-09-28)

- **D8 — Browser contract = accessible roles and names.** Suite uses
  Playwright `getByRole` only:
  - textbox "New todo title" + button "Add"
  - a `list` with one `listitem` per Todo, title rendered as text
  - per item: buttons "Rename" and "Delete"
  - rename mode: textbox "Todo title" + buttons "Save" and "Cancel"

  Keyboard submission (Enter/Escape) is change 04 scope and is not tested in
  01; the suite clicks buttons. (2026-09-28)

- **D9 — Each stack on its framework's official database path.** Encore:
  Docker-managed Postgres in dev, Docker image for production start (Encore
  self-hosted builds do not apply migrations — recorded as a finding, not a
  penalty). Adonis and Elysia: shared Homebrew Postgres 17 directly. Docker
  runs before assignment; Docker/image time is setup, not implementation.
  Follows from D1. (2026-09-28)

- **D10 — Ports and databases.**

  | Stack | API | Web | Retained DB | Disposable DBs |
  |---|---|---|---|---|
  | Adonis | 8101 | 5201 | `todo_adonis` on :5432 | `todo_adonis_t_*` |
  | Encore | 8102 | 5202 | Encore-managed (Docker; Encore names it) | Encore's test DBs |
  | Elysia | 8103 | 5203 | `todo_elysia` on :5432 | `todo_elysia_t_*` |

  Adonis and Elysia each get their own Postgres login with CREATEDB, owning
  only their databases, created by the coordinator before assignment and
  handed over as `DATABASE_URL` (never committed). The retained DB persists
  across changes 01→05; destructive tests only ever use disposable DBs.
  (2026-09-28)

- **D11 — Timing and corrections.** Timestamps from transcripts and the
  coordinator log, never worker self-report: (1) assigned — first prompt
  sent; (2) first runnable delivery — first "done" message with commands;
  (3) first independent result — coordinator rerun + suite finished;
  (4) accepted — passing rerun signed off. Spans between (1) and (4) are
  classified from tool calls as implementation (code, own tests), setup
  (package/CLI installs, DB/Docker provisioning, image builds) or waiting
  (permission prompts, waiting on coordinator, coordinator reruns).
  Correction causes: spec misread, contract miss (D7/D8), genuine bug,
  hand-rolled framework facility (D1), environment, suite defect (charged to
  the harness). Token usage per worker is recorded as a secondary measure.
  (2026-09-28)

- **D12 — Enforcing D1.** Worker prompt rule: "Before building any
  capability, use what your framework or its official ecosystem provides;
  hand-roll only when it doesn't, and say why." Each worker maintains
  `FRAMEWORK-USAGE.md` listing every capability the app needs (routing,
  request parsing, typing, DB access, schema creation, config, serving the
  frontend, tests) as native (which facility) or custom (why). The
  coordinator verifies it against the code; it is the evidence for the
  framework-provided vs custom assessment. No per-stack facility list is
  given. (2026-09-28)

- **D13 — Framework migrations from change 01.** Where the framework ships a
  migration tool, 01's schema is created with it. Startup
  `CREATE TABLE IF NOT EXISTS` in that case is hand-rolling under D1 and a
  correction cause. Using one framework feature is not "building the
  framework early". (2026-09-28)

- **D14 — Suite validation.** Before any worker sees the suite: a throwaway
  reference implementation (plain Node + `postgres` + bare Vite page, meeting
  D7/D8) kept only in this folder must pass it, and each injected fault must
  be caught — id changes on rename, wrong row deleted, title rendered as
  HTML, in-memory storage, startup wipes data, wrong status codes, missing
  labels. (2026-09-28)

- **D15 — Command contract.** Root `package.json` scripts with fixed names,
  run by the stack's own runner (`npm run` / `bun run`): `setup` (lockfile
  install), `migrate` (apply schema, never resets data), `build`, `check`
  (typecheck + lint), `test` (worker's own tests), `start` (production, D10
  ports, foreground, clean stop on SIGTERM; Encore wraps its Docker image),
  `dev`. Also documented in the README. (2026-09-28)
- **D16 — Correction messages are behaviour-only.** Failing check name, exact
  commands run, observed output (HTTP exchange / screenshot / log excerpt),
  and the spec or contract line violated. No diagnosis or fix hints.
  (2026-09-28)

- **D17 — One origin in production.** `start` serves the API and the built
  frontend (at `/`) from the API port (8101/8102/8103). Web ports are for
  `dev` only. The suite and owner previews use one URL per stack. How the
  frontend is served is a D12 native-vs-custom line. (2026-09-28)
- **D18 — 01 suite scope.** Graded: full lifecycle with duplicate titles;
  rename keeps id; delete removes only its target; 404 on missing id; `<script>`
  / `<b>` titles render literally; SQL-ish titles stored verbatim; persistence
  across reload, a second browser context and a `start` restart; startup never
  reseeds; malformed JSON → 4xx, no write, server stays usable. Not graded
  (observed and reported only): missing or non-string title, empty title —
  these belong to changes 02/03. (2026-09-28)

- **D19 — Harness delivery outside the product repo.** Per stack:
  `../featherbase-stack-implementations/<stack>-harness/` holding
  `CONTRACT.md` (D7, D8, D12, D13, D15, D17 and only that stack's D10 row)
  and an identical copy of the suite. The worker prompt points to it; nothing
  harness-related is committed to product clones except the worker-written
  `FRAMEWORK-USAGE.md`. Master copies live in this folder. (2026-09-28)
- **D20 — Framework pins** (npm `latest` dist-tags, 2026-09-28):
  - AdonisJS: @adonisjs/core 7.5.2, create-adonisjs 3.4.0, @adonisjs/lucid 22.4.2
  - Elysia 1.4.30 on Bun 1.3.9 (2.0 is beta only — not used)
  - Encore.ts: encore.dev 1.58.6 with CLI v1.58.6
  Other libraries: the worker's choice of latest stable, locked by lockfile
  and recorded in `FRAMEWORK-USAGE.md`. (2026-09-28)

- **D21 — Workers see only the current change.** Each clone uses a sparse
  checkout omitting later `openspec/changes/0N-*` folders; widened by the
  coordinator when the next change is assigned. No product-repo commits for
  this. ENGINEERING.md stays whole (already staged by change). Reason: 02 and
  05 measure how each stack absorbs unforeseen change; foresight would erase
  that signal and invite building the framework early. Digging later changes
  out of git history is recorded by the transcript audit. (Delegated to
  coordinator, 2026-09-28)
- **D22 — Review gates (supersedes the brief's "stop before change 2").**
  Owner reviews after change 04 (functionally complete) and after change 05
  (final). Coordinator gates 01, 02 and 03: each change's suite is built and
  validated (reference app + injected faults) before workers see the change,
  and a stack advances only when its suite passes on the coordinator's rerun.
  Coordinator escalates, rather than settles, anything that changes what is
  graded, suite challenges it cannot resolve from the spec, and requirement
  ambiguities. Changes 02–04 are approved in advance on that basis. Report at
  each owner gate: private artifact page + `REPORT-0N.md` here; per-change
  records for 01–03 are kept here as they happen. (Owner, 2026-09-28)

- **D23 — Fresh worker session per change.** Each change gets a new Opus 5.5
  session per stack that learns the existing code from the repo, its README
  and `FRAMEWORK-USAGE.md`. Correction rounds within a change stay in that
  change's session. Orientation time at the start of each change is recorded
  as a measure of how understandable the codebase is. (2026-09-28)
- **D24 — Lockstep.** No stack starts change N+1 until all three pass change
  N on the coordinator's rerun. Harness corrections land for all stacks at
  once. Time between changes counts toward no stack. (2026-09-28)

- **D25 — Mid-change ambiguity.** Product-requirement ambiguity: the
  coordinator answers only from spec text; if the spec does not settle it,
  the worker chooses, records it under "Interpretations" in its README, and
  the coordinator logs it as an open question for the next owner gate. Not
  graded. Pause all stacks only if the ambiguity blocks the graded scope.
  Harness-contract ambiguity (routes, labels, commands): the coordinator
  rules, applies the ruling to all three at once, logs a harness correction.
  (2026-09-28)
- **D26 — Failure cap.** Per change: 5 correction rounds or 3 hours of
  implementation time, whichever first. Then the stack is recorded as
  "failed at change N" with full evidence, and everything pauses for the
  owner (continue, drop the stack, or accept partial). (2026-09-28)
- **D27 — Carrying data forward.** Before each change, the coordinator loads
  a fixed dataset into each retained DB through the stack's API (duplicates,
  markup titles, deletions; later priorities/Projects), takes a `pg_dump`
  (Encore via `encore db conn-uri`), and after upgrade verifies identities,
  values and deletions survived. Dumps are kept here. (2026-09-28)

- **D28 — Headless workers (amends D4).** No tool can open desktop sessions
  unattended and changes 02–05 run while the owner is away, so every worker
  session (3 stacks × 5 changes) is a headless Claude Code CLI session:
  `claude -p --model claude-opus-5-5 --effort high --permission-mode auto
  --output-format stream-json --verbose`, working directory = the stack's
  clone, `--add-dir` = its harness folder. Correction rounds use
  `--resume <session-id>`. Session ids are logged in `runs/`; the owner can
  open any with `claude --resume <id>`. Permission denials by the auto
  classifier are logged as waiting/blocked events. (Owner, 2026-09-28)

- **D29 — Suite owns the app lifecycle on a disposable DB (refines D9, D10,
  D15; pre-launch).** The suite creates a disposable database
  (`todo_<stack>_t_<timestamp>`) with the stack's own login, runs the app's
  `migrate` then `start` with `DATABASE_URL` pointing at it, stops it with
  SIGTERM to the process group and restarts it for persistence checks, then
  drops the database. So `migrate` and `start` must honour `DATABASE_URL`.
  Encore keeps its Docker-managed database for `dev` (D9); its production
  image uses the host Postgres like the others, so Encore also gets a host
  login `todo_encore` and retained DB `todo_encore`. The retained DBs are
  only touched by the coordinator's carry-forward dataset (D27) and by owner
  previews. (2026-09-28)

- **D30 — Docker client config for everyone (environment).** Docker
  Desktop's credential helper blocks on a Keychain prompt on this machine, so
  every pull hung. Public images are pulled anonymously through a separate
  client config (`secrets/docker-anon`, no credential store); the user's own
  Docker config and Keychain are untouched. All three workers and all suite
  runs get the same `DOCKER_CONFIG`/`DOCKER_HOST`, so no stack is told
  anything the others aren't. Pre-pulled: `encoredotdev/postgres:18`
  (Encore 1.58.6's dev DB image), `node:slim`. Encore verified locally with
  no encore.dev login: `encore run`, DB write, `encore db conn-uri`,
  namespaces. (2026-09-28)

- **D31 — Sequential, one stack end to end (supersedes D24 lockstep, D22
  gates and the launch mechanics of D28).** Owner is present and watching.
  Order: Adonis 01→05 (pathfinder), then Elysia 01→05, then Encore 01→05.
  Per change: coordinator writes and validates that change's suite (reused
  unchanged by later stacks), loads/snapshots carry-forward data, opens a
  chip → fresh desktop session in its own git worktree of the stack's clone
  (sparse checkout verified to carry over); owner watches; coordinator reruns
  independently; owner reviews after every change and approves the next.
  Corrections caused by suite defects are tagged and excluded from the
  stack's count; every later suite fix is rerun on stacks already done and
  each result records the suite version that graded it. Worker model is
  confirmed as Opus 5.5 on the session before real work. Reason: owner wants
  to learn how each framework copes with evolution, not only compare.
  (Owner, 2026-09-28)

- **D32 — Behaviour-only harness (supersedes D5 and D20 pins, D7, D15 fixed
  names, D17; revises D18/D29).** Each framework chooses versions, packages,
  API shape, status codes, project layout and serving. Still required
  because the product requires it: a JSON HTTP API (change 01 spec) and
  documented reproducible commands (ENGINEERING.md). The worker's README
  documents API operations and how to migrate/start/stop against a given
  database; the coordinator writes a per-stack adapter from those docs, so
  the same behavioural checks run everywhere. Graded 01 checks: create/list/
  read; spec scenario (duplicates, rename keeps id, delete only target,
  unrelated untouched); delete removes exactly one; missing record → any 4xx,
  not recreated; titles verbatim (markup, SQL, quotes, emoji); malformed JSON
  → 4xx, no write, server usable; browser scenario; cancel saves nothing;
  literal rendering; reload + second session; restart ×2 preserves exactly,
  no reseed. Dropped from grading (reported as pluses/minuses): health
  endpoint, exact status codes, bare bodies, JSON content-type, script
  names, single origin. The Adonis 01 run continues under the old contract
  and is graded through an adapter like the others. (Owner, 2026-09-28)
- **D33 — Accessible names kept (D8 stands).** The only UI convention: "New
  todo title", "Add", list items, "Rename", "Todo title", "Save", "Cancel",
  "Delete". (Owner, 2026-09-28)
- **D34 — Guided, follow-along evaluation (supersedes D25; revises D6/D16).**
  The owner follows each session live; workers may stop and discuss
  decisions with the owner. Not a blind independent test. Owner discussion
  time is recorded as its own span. (Owner, 2026-09-28)

- **D35 — Spec revisions are owner-approved and shared.** Agents propose
  spec clarifications; the owner approves; approved changes go into a
  canonical spec (`spec/` here) that later stacks start from; earlier stacks
  are checked against it. (Owner, 2026-09-28)
- **D36 — Realistic guided project (supersedes D21, D23, D28; revises D14).**
  All five change proposals are visible to the agent from the start; the
  agent works one change at a time in one desktop session per stack,
  `/clear` between changes, re-prompted with the generic per-change prompt
  (`templates/CHANGE-PROMPT.md`). The agent discusses design with the owner,
  fills `design.md`, writes its own tests and code, and proposes spec edits.
  The coordinator coordinates and helps: after each change it runs
  independent checks for misses and returns misses to the agent as
  behaviour; the suite grows through the Adonis run and is reused for Elysia
  and Encore. No headless workers. Adonis 01 (already running with only
  change 01 visible) continues; changes 02–05 become visible from its next
  change. (Owner, 2026-09-28)

- **D37 — Timing kept (revises D11).** Derived afterwards from each
  session's transcript, split into implementation, setup, waiting and
  discussion with the owner (owner messages and the replies to them). Report
  compares implementation time; raw totals shown alongside. (Owner,
  2026-09-28)

- **D38 — Spec S1 approved.** Change 01 titles must be valid Unicode with no
  NUL; otherwise client error, no internals exposed, nothing saved; success
  reports the stored title. Recorded in `spec/CHANGELOG.md`. (Owner,
  2026-09-28)

- **D39 — Coordinator decides peripheral edge cases.** The owner is asked only
  about key user-facing behaviour. Whitespace around titles in 01:
  unspecified; each stack's behaviour recorded, not graded. Empty titles in
  01: allowed (interpretation). (Owner, 2026-09-28)
- **D40 — JSON HTTP API stays a product requirement** from change 01 (spec
  as written); change 02 hardens it. (Owner, 2026-09-28)
- **D41 — Spec S2 approved; fresh Adonis run.** S2: newest first, add
  unavailable while empty, one rename at a time, failed save keeps text.
  Adonis run 1 is archived as pathfinder evidence (`runs/01/adonis/`); a new
  Adonis worker starts from the canonical spec with all five proposals
  visible, a behaviour-only harness note and a separate dev database.
  (Owner, 2026-09-28)

- **D42 — Plain user-facing specs (supersedes S1, S2 wording).** Specs say
  what a user does, briefly; technical constraints stay in ENGINEERING.md.
  Change 01 = add, rename, delete, mark done/not done, filter all/open/done,
  keep todos across reload/restart. Completion and filtering moved from
  change 03 into 01. One "MUST" per requirement keeps strict OpenSpec
  validation passing. (Owner, 2026-09-28)

- **D43 — Later changes rewritten just in time.** Changes 02–05 are
  rewritten in the plain style before each one starts, using what the
  previous change taught; until then workers see them as they stand.
  Change 01 filters show a count each (TodoMVC-like). (Owner, 2026-09-28)

- **D44 — No bulk actions in 01** ("Clear done", "Mark all" left out).
  Accessible names extended: per-item checkbox "Done"; filters "All",
  "Open", "Done" with counts. (Owner, 2026-09-28)

- **D45 — Keep starter sign-in scaffolding, dormant.** Users are planned
  after the current changes. Where a framework's starter ships sign-in
  (Adonis API kit), keep it as shipped; todos don't depend on it (no login,
  no user on todos). Stacks whose starters have none add nothing; the
  difference is a finding. README scope line updated (S4). (Owner,
  2026-09-28)

- **D46 — Users as change 02 (renumbers old 02–05 to 03–06).** Shared list
  with attribution (creator, last changer); sign-in required; personal lists
  planned as a final change after Milestones. Change 01 keeps any starter
  sign-in dormant (D45); change 02 turns it on. (Owner, 2026-09-28)

- **D47 — Coordinator edits the spec; agents pull it.** Agents propose spec
  wording; the owner passes it to the coordinator, who edits the canonical
  spec and `impl/<stack>`; the agent then merges `impl/<stack>` into its
  branch. Agents don't edit spec files themselves. S6 applied this way.
  (Owner, 2026-09-28)

- **D48 — Breadth-first from here (revises D31).** Elysia and Encore do
  change 01 (guided, sequential) before any stack starts change 02; change
  02 is refined with what all three taught, then run across the stacks.
  (Owner, 2026-09-29)
- **D49 — Spec rewrites are diffed.** Every rewrite is compared with the
  previous version and anything dropped is listed for the owner (S3 lost
  "Add unavailable while blank"; restored as S9). (Coordinator, 2026-09-29)

- **D50 — Tests trace to the spec.** Agents name each test after the spec
  scenario it proves and don't build or test unspecified behaviour; extras
  become spec proposals. Every verification includes a two-way traceability
  audit (spec→tests, tests→spec, implemented-but-unspecified). (Owner,
  2026-09-29)

- **D51 — One new session per stack per change, all kept (replaces D36's
  /clear).** Each change starts in a fresh chip session, branched from
  `impl/<stack>` after the previous change is accepted and merged there. No
  session is cleared or archived, so each change's conversation and code
  can be compared across stacks later. The coordinator messages worker
  sessions directly (fixes, rules, spec updates to merge). Change 01
  sessions: Adonis local_cd7b1a2e-741d-41d9-aba7-58c86636aab2, Elysia
  local_862980aa-5fa5-4ef5-9d3d-1baf149f4b55. (Owner, 2026-09-29)

- **D52 — Extras: keep, classify, adopt the useful ones.** Nothing working is
  removed. Extras belonging to a later change are recorded as "built early"
  and confirmed by that change's check; polish with no home is allowed but
  unspecified; only behaviour contradicting the spec is a defect. Useful
  extras are adopted into the current spec (S10: Enter, Escape, Cancel,
  empty-list message). Agents raise extras in the design discussion rather
  than just building them. (Owner, 2026-09-29)

- **D53 — Spec standard with a capability catalog.** Observable conventions
  become OpenSpec cross-cutting capabilities (catalog: ui, data-safety,
  security, operations, api, reliability, accessibility, performance),
  created when first needed; code-level rules stay in an ENGINEERING.md
  review checklist; accepted changes are archived. The standard and its
  rationale live in SPEC-CONVENTIONS.md; the catalog and conventions are
  revisited at the end of every round (ROUND-CHECKLIST.md). (Owner,
  2026-09-29)

- **D54 — Evidence rule for specs and guidelines.** A line exists only if an
  agent broke it, misread it or flagged it as missing, or it proved useful;
  it cites the incident. Applied: `operations` dropped; ENGINEERING change-01
  section cut to two rules (S15). Later ENGINEERING sections are reviewed
  the same way when their change starts. (Owner, 2026-09-29)

- **D55 — Cross-cutting rules live in ENGINEERING.md sections, not OpenSpec
  (supersedes D53's capabilities).** One ENGINEERING.md with reviewed
  sections (Framework, Security, UI, Setup, later Data, API, Reliability,
  Accessibility), each rule evidenced; the user spec holds only user
  behaviour. SPEC-CONVENTIONS.md §1–2 and ROUND-CHECKLIST.md updated.
  (Owner, 2026-09-29)

- **D56 — `technical` spec capability.** Rules with evidence, testable from
  outside and felt by users go into one OpenSpec capability, `technical`;
  everything else stays an ENGINEERING.md review item. Change 01: "Errors
  don't reveal internals" (S17). (Owner, 2026-09-29)

- **D57 — Unsupervised runs through change 05.** After the change-01 round:
  changes 02–05 rewritten plainly (S22); the verify checklist ships to the
  agents; one new session per stack runs 02→05 without clearing, self-verifies
  and commits after each change, logs spec gaps instead of asking, and stops
  after 05 for the owner to test. Coordinator verifies at the stop point;
  change 06 (framework extraction) runs later in a separate session per
  stack. No review of the rewrite before launch (owner). (Owner, 2026-09-29)

- **D58 — Sub-agents, not chips, for the rest of the build (amends D57).**
  The owner doesn't want to manage sessions. The coordinator runs one builder
  sub-agent per stack and talks to it directly (continue, fix, stop). Chips
  already running (Adonis, Elysia 02–05) finish change 02, commit and stop;
  a sub-agent takes over from that commit in a new worktree. Encore's
  change-01 session died mid follow-up (exit 143); a sub-agent took over its
  worktree. Builders report after each change; the coordinator verifies at
  05, reports to the owner, then the same builders do change 06; the owner
  then adds tasks to test which framework scales. (Owner, 2026-09-29)

- **D59 — Official agent tooling for every builder.** Each builder gets its
  framework's official agent material — docs for agents (llms.txt), rules
  files, skills and any MCP server — because that is how the owner will work
  for real. Configuration changes and restarting the coordinator session are
  approved if needed to connect MCP servers. Evidence prompting it: the
  framework-ai-test-2026 study (Encore 6m19s vs Express 30m, single prompt,
  Claude Code) credits Encore's MCP feedback loop first. (Owner, 2026-09-29)

- **D60 — Builders run as sessions in their own repos, with official agent
  tooling committed (Q60a).** Encore: `encore llm-rules init` .claude/CLAUDE.md,
  17 TypeScript skills from encoredev/skills, `.mcp.json` encore-local
  (`encore mcp run`). Elysia: official skill (elysiajs/skills), Bun docs MCP
  (http), llms.txt pointers (Elysia, Drizzle, Bun). AdonisJS: llms.txt pointer
  only (no official MCP, rules or skills). Owner clicks chips and approves
  project MCP servers once; coordinator drives by message. Adonis and Elysia
  02–05 ran without the tooling (it arrived after); Encore 02–05 is the first
  run with it — a finding in itself. (Owner, 2026-09-29)

- **D61 — Change 06 by sub-agents, per stack as it's ready.** As each stack
  finishes 05 and passes the coordinator's verification, a builder sub-agent
  (not a chip) starts its change 06 immediately. Sub-agents read the repo's
  official rules, skills and llms.txt; MCP servers are not connected to
  sub-agents unless the coordinator session is reconfigured and restarted —
  recorded as a known difference. Owner keeps Elysia's 02–05 as built.
  (Owner, 2026-09-29)

- **D62 — Adonis real database reset (owner-approved exception).** `todo_adonis`
  held only leftovers of the abandoned run 1 (an empty `todos` table, 0 rows,
  and migration records for a file no longer in the code), which blocked the
  current migrations; the builder's permission guard refused to move them.
  Owner approved dropping them; the coordinator re-checked 0 rows and dropped
  todos, adonis_schema, adonis_schema_versions; a sub-agent then migrated with
  cae9b8f and seeded users, projects and todos through the app (baseline in
  runs/02-05/adonis/REAL-DB-BASELINE.md). (Owner, 2026-09-29)

- **D63 — Layout before the framework (Q63a–Q69).** New change 06 "App
  layout and look" designed with the owner via prototypes; framework moves to
  07. Sidebar (My tasks, All tasks, Projects + each project), starred projects
  as top-bar tabs (starred only, per person), filter chips above lists,
  clickable cycling priority badge, move via menu / drag / multi-select,
  shadcn/ui + Tailwind for all stacks. Elysia's paused framework WIP
  (claude/elysia-06 @ 30f9f9a) resumes as change 07 later. (Owner,
  2026-09-29)

- **D64 — Development setup only; production hardening deferred.** No
  self-hosted production start or separate migration step is required until
  a framework is chosen (S25). (Owner, 2026-09-29)

- **D65 — Data block and Rules at a glance per change.** Adopted from the
  framework-ai-test-2026 prompt after comparing it with ours (theirs:
  backend-only, one shot, no tests or verification, Encore-primitive
  features). Added to 06 and 07 now; 01–05 at the spec-gap reconciliation.
  Not adopted: fixed endpoint paths (fought the frameworks, D7) and dropping
  tests/verification. (Owner, 2026-09-29)

- **D66 — Owner away; no chips.** Owner checks in by phone (Remote Control on
  the coordinator session). Every new builder or verifier is a sub-agent the
  coordinator manages; no chips. The running Encore 02–05 chip is left to
  finish (already running on the relaxed rules); later Encore work goes to a
  sub-agent. (Owner, 2026-09-29)

- **D67 — The generic CRUD generator becomes change 07; rebuilding the
  product on it becomes 08.** The evaluation's real purpose is choosing the
  stack to rewrite Featherbase (Frappe-like: declare tables, get CRUD and
  utilities free, with much better UX). 07: tables from an Excel upload or an
  on-screen designer, in a chosen module (= database schema), as real tables,
  with an Excel-like grid and type-appropriate forms. 08: rebuild project
  management (todos, projects, milestones) through it. Replaces the earlier
  07 "declarative framework + Milestones"; Elysia's paused WIP folds in.
  Launch after the current changes finish. Spec and prototypes drafted first,
  from a research brief. (Owner, 2026-09-29)

- **D68 — Change 07 approved as drafted (Q73a).** "Get it working, tweak
  later." Synced to all stacks; each stack starts 07 when its change-06
  layout passes verification. (Owner, 2026-09-29)

- **D69 — Layout feedback and UI polish.** S28 (full-height sidebar, top bar
  over the body, tabs inside the body above the filters, one round done check
  per row) and ENGINEERING: builders may add tasteful hover effects and mild
  animations that help usability, respecting reduced motion. (Owner,
  2026-09-29)

- **D70 — Encore stops after change 06.** From change 07 onward (tables, then
  rebuild on tables) only Elysia and AdonisJS continue. Encore finishes its
  two open items from the 03–05 re-check and change 06, gets verified, and
  its 01–06 record stands in the final report. (Owner, 2026-09-29)

- **D71 — Changes 08/09/10 re-planned.** 08 = changing a table after it
  exists (add with default/backfill, rename, retype strategies, remove,
  choice options, table-level); 09 = schema history of every 07/08 change;
  the old 08 (rebuild project management on tables) becomes 10. Options in
  research/schema-changes.md. (Owner, 2026-09-29)

- **D72 — Rename = label now, database name on request (Q75 → 3).** Renaming
  a column or table changes its label only; the settings show the database/API
  name with a separate "Rename in database and API" action that warns what it
  breaks. Everything inside the app refers to a stable column id. (Owner,
  2026-09-29)

- **D73 — Adding a required column to a table with rows (Q76 → 1).** Offer
  all three: one value for every existing row; copy from another column
  (converted by type); or required from now on (new and edited rows must fill
  it, existing blanks listed with a count until filled, then fully enforced).
  (Owner, 2026-09-29)

- **D74 — Removing a column (Q77 → 3).** Dependents listed first; the title
  column can't be removed. Removal goes to the table's trash (hidden from
  grid, form and API, data kept, restorable; cleared after 30 days or when
  emptied), and the trash offers "Delete permanently" with the count of
  values lost. (Owner, 2026-09-29)

- **D75 — Type change strategy (Q78 → 1).** Safe widenings apply directly.
  Converting changes are rehearsed (N convert, M don't, failures listed, the
  settings a conversion needs asked). Default is in place with non-fitting
  values kept flagged; a checkbox "Keep the original column (hidden) until I
  remove it" converts side by side instead. The title column can be removed
  only after another is chosen. (Owner, 2026-09-29)

- **D76 — Remaining 08/09 choices taken on the coordinator's recommendation
  (owner: "go with all your recommendations").** The smaller changes as drafted
  (default change offers to fill blanks; required uses D73's choices; unique
  shows duplicates first; choice option rename, merge and remove; table
  rename, move, title column, delete to trash). A save against an old design
  is refused with an explanation, the grid picks up the new design, and the
  typed value is kept (flagged if it no longer fits). 09: history per table,
  module and all; design changes shown in record history; undo for reversible
  changes, recorded as new entries. Deferred: replaying or exporting history as
  migrations (belongs with change 10's definition files). Owner will review the
  built result rather than the prototype. **Open for the owner:** they'd call
  the title column a "key column". Kept "title column" for now, because the
  hidden auto-generated id is the real key and the title needn't be unique.
  (Owner, 2026-09-29)

- **D77 — Too many decimals for a currency (coordinator, under the owner's
  delegation in D76).** A Currency value with more decimals than the currency
  allows (12.345 in rupees) is kept and flagged, not rounded. The same holds
  for any value a type can't hold exactly (Number beyond 15 significant digits,
  whether sent as text or as a JSON number). Reason: Rules at a glance, "Never
  lose or silently change a value". Raised by Elysia gap #10 and the 07
  re-check. Applies to both stacks.

- **D78 — Exports keep exact values (coordinator, under D76's delegation).**
  CSV and .xlsx exports hold each value exactly as stored. Display formatting
  (currency symbol, grouping) may go into .xlsx cell formats but never rounds
  the value, and CSV holds the exact number. Reason: an export feeds another
  tool or a re-import, and a rounded export silently changes values (Adonis
  gap 43; VERIFY-2 FAIL B). Applies to both stacks.

- **D79 — Import date order and CSV formulas (coordinator, under D76).**
  A column's date order (day/month or month/day) is chosen once for the whole
  column: inferred from its values, shown on the review screen, changeable,
  and cells that don't fit that order are flagged, never read the other way
  (Elysia VERIFY-5: 12/25/2020 and 12/02/2020 read inconsistently). CSV
  exports guard against spreadsheet formulas: text starting with = + - @ is
  exported so Excel treats it as text, and re-import restores it exactly.

- **D80 — Line endings (coordinator, under D76).** Stored text uses \n for
  line breaks. CRLF and a bare CR are turned into \n on every write path (API,
  grid, paste, form, import), so every path agrees and round trips are exact.
  CSV export quotes any field with a line break. The formula guard applies to
  the start of the field. (Adonis 07 VERIFY-5 FAIL L.)

- **D81 — Display column and key column (owner, Q79).** "Title column" is
  renamed **display column**: what a record shows as, which needn't be unique.
  New optional **key column**, the owner's term used with everyone: one per
  table, required and unique, the default match for imports and what links
  match when a value is pasted or typed. The hidden id stays the real key.
  Added to change 08 (S31). The owner chose the proposed review order: hands-on
  spec review at 07, side by side, first; the comparison report after.
  (Owner, 2026-09-30)

- **D82 — How we think about requirements (owner, 2026-09-30).** The levels
  are area → feature → requirement → scenario. Traditional function points map
  onto them: a screen, big action, report or business rule becomes a
  requirement. Requirement text is a summary for people; only scenarios are
  enforced. CSV and Excel import are one feature. A change folder may hold
  research.md, prototype.html and data-model.md. The data model uses plain
  words, or standard database types, never ORM syntax. Tasks are vertical
  slices, each ending with "Try it:". No requirement tags for now. The rules
  for agents live in spec/openspec/config.yaml; SPEC-CONVENTIONS.md explains
  them. Draft is pending the owner's review.

- **D83 — The v2-rewrite branch (owner, 2026-09-30).** The featherbase repo
  gets an orphan branch, `v2-rewrite`, that grows only with matured, approved
  artifacts:
  1. install OpenSpec;
  2. the spec conventions;
  3. then, per approved change: its spec, the chosen stack's accepted
     implementation as one squashed commit linking its verification record,
     and an archive step;
  4. an ADR for the stack choice.

  `main` stays today's Featherbase until v2-rewrite replaces it; the old main
  is then kept as an archive. For now the branch is local only, in
  featherbase/.claude/worktrees/v2-rewrite; pushing is the owner's call.
  Commits so far: 50de11e (install OpenSpec 1.13.2) and 0f9f939 (how we write
  specs). The top level is named domain (also called area or module).

- **D84 — V2 builds from scratch (owner, 2026-10-02).** Elysia and AdonisJS
  each build the v2-rewrite Import change from scratch, in parallel:
  - the checkouts are featherbase-stack-implementations/v2-elysia (branch
    v2/elysia) and v2-adonis (branch v2/adonis), from e6c0fd4, with push
    disabled;
  - each has its own database (fb2_elysia, fb2_adonis);
  - the builders are Opus sub-agents;
  - scope: the Import change plus a thin foundation, with no grid editing;
  - framework-native, deep modules, design.md first;
  - the coordinator reviews each design, with Fable or Opus reviewers
    depending on quota (the owner's weekly quota resets at 15:30 IST);
  - independent verifiers check after slices 1, 4 and 7.

  The shared brief is templates/V2-BUILD-PROMPT.md. Encore is stopped.

- **D85: The coordinator decides v2 spec questions (owner, 2026-10-02).**
  "If you feel something is the right choice, go ahead … I want to get this
  completed and not have it stopped for any approval from me." While the v2
  Import builds run, the coordinator decides every spec question the
  builders raise and records it in review/import-decisions-2026-10-01.md.
  The amendments are applied to the v2-rewrite spec, and building continues
  without waiting for the owner. Verifier checkpoints stay as a quality gate.
  The provisional answers of V2 are now final.

- **D86: No more Fable (owner, 2026-10-02).** From now on, every reviewer,
  verifier and builder runs on Opus, never Fable. Supersedes D84's Fable or
  Opus choice. The running agents are already Opus builders and finish as
  they are.

- **D87: Loco (Rust) joins the v2 builds (owner, 2026-10-03).** A third
  builder builds the same Import change on Loco 1.2.0, in parallel with the
  other two:
  - the checkout is featherbase-stack-implementations/v2-loco (branch
    v2/loco), from the v2-rewrite commit that folds in the build decisions,
    with push disabled;
  - its database is fb2_loco, with test prefix fb2_loco_t_;
  - the front end is Loco's own client-side option (React + Vite in
    frontend/, types from ts-rs) with shadcn added;
  - it is an Opus builder, with the same brief, design review and
    checkpoints.

  Fairness note: Loco starts from a spec already refined by the other two
  builds' questions. Rust 1.99 was installed with Homebrew rustup, and
  ~/.zshrc puts rustup and ~/.cargo/bin on PATH.

- **D88: Django (Python) joins the v2 builds (owner, 2026-10-13).** "We have not considered any Python stack." A fourth builder builds the same Import change on Django with a React front end, set up exactly as Loco was (D87):
  - the checkout is featherbase-stack-implementations/v2-django (branch v2/django), from v2-rewrite 2c1d679, with push disabled;
  - its database is fb2_django, with test prefix fb2_django_t_;
  - it is an Opus builder, with the same brief and checkpoints;
  - the design review draws on the other three builds' reports.

  Fairness note: Django starts from the final spec (V1–V16), as Loco did, and its design review knows every earlier build's bugs.

## Shared prerequisites (pinned)

- Node v24.12.0, npm 11.6.2, pnpm 10.33.0, Bun 1.3.9
- PostgreSQL 17.9 (Homebrew) on localhost:5432
- Docker server 24.0.5 (6 CPU / 8 GB VM)
- Encore CLI v1.58.6 (brew encoredev/tap) — works locally without login
- Playwright 1.63.0 with Chromium headless shell v1243 (acceptance suite)

- **D89: One private repo for everything, with its test credentials (owner, 2026-10-16).** All the evaluation work goes into one repo, `featherbase-stack-evaluation`, pushed as a private GitHub repo:
  - the four phases;
  - every build with its history;
  - the coordination records.

  `secrets/` is committed on purpose, "as this would allow anyone to test". The coordinator checked it holds only local-only test credentials: localhost Postgres logins and seeded @example.com users. `previews/` stays ignored.
