# Progress

One entry per change, written after its commit.

## Change 02 — Users (commit 17a79e2, 2026-09-29)

**Built.** Sign up, sign in and sign out with email and password; every todo
endpoint requires sign-in; each todo shows "Created by" and "Last changed
by" (emails); todos from before accounts show neither. Encore's
`authHandler` + `Gateway` read a typed `Cookie<"session">`; hashing (Node
`scrypt`) and the session table are hand-rolled because Encore has neither.
Accounts live in the `todo` service and database, since attribution joins
them and change 03 migrates one real database.

**Change 01 leftovers, folded in.** "Built beyond the spec" in 01's
design.md now lists field clearing after add, rename autofocus and opening
on All. A browser test ("A database failure shows nothing about the
database") renames the `todos` table through a superuser connection and
fails if the hiding middleware is removed (checked by removing it). Filter
views are pinned both ways. The request said "marking a todo done in the
Done view"; a done todo can only be marked *not* done there, so I read it
as "a changed todo leaves the current view at once" and tested Open→done
and Done→not done.

**Spec gaps logged** (docs/spec-changes-for-upstream.md, items 5–8):
password/email rules (chose: valid email, 8+ characters, case-insensitive),
"last changed by" for a new todo (chose: its creator), no sign-out
scenario (tested anyway), session lifetime (chose: 30 days).

**Surprising about Encore.**
- Direct calls to an endpoint in `encore test` skip the runtime entirely: no
  request validation, no auth check, no middleware. A NUL title went
  straight to Postgres. Calls through `~encore/clients` do run it, but drop
  response cookies, and an in-process caller only ever sees Encore's generic
  "internal" message, so neither shows whether the middleware ran. Hence an
  HTTP-level test for it.
- The test database role can't run DDL; the e2e namespace's superuser can
  (`encore db conn-uri --superuser`).
- `encore run`'s hot reload did not apply a new migration; a restart did.
- The generated client parses every typed response as JSON, so a response
  holding only a cookie (sign-out) threw; sign-out now also returns
  `{ "signedOut": true }`.
- Encore's parser reads browser `.ts` files too: on a fresh clone, a `.ts`
  file importing the not-yet-generated client broke `encore gen client`.
  `npm run gen` now writes a placeholder first. `~encore/auth` types come
  from `encore.gen/`, which only `encore run`/`test` or `encore gen wrappers`
  write, so `gen` runs `encore gen wrappers` too. Both were caught only by
  the fresh-clone check.
- `typeof todo.create` on a service client is rejected by Encore's parser
  ("invalid service client usage").

**Encore's agent tooling.**
- Helped: `call_endpoint` + `get_trace_spans` found the missing-migration
  500 in one step (the trace shows the failing SQL and error, which the
  response rightly hides). `query_database` confirmed passwords are stored
  only as scrypt hashes and showed `schema_migrations`. `search_docs` /
  `get_docs` found the typed `Cookie` support in auth params and responses.
- Didn't: once an auth handler exists, `call_endpoint` fails with "encode
  auth params: invalid payload" unless `auth_payload` is passed (even `{}`),
  and its `payload` is the flat body, not `{ "body": … }`. `get_docs`
  returned 404 for the TypeScript self-hosting pages
  (`/docs/ts/self-host/*`), and `search_docs` found nothing for
  "self-host docker database migrations"; I read `llms-full.txt` instead.
  The encore-auth skill's cookie example parses a raw `Cookie` header; the
  docs' typed `Cookie<"name">` is simpler. The Playwright MCP writes
  snapshots into the repo (`.playwright-mcp/`, now ignored).

**Checklist.** 1 fresh copy: pass after the two `gen` fixes. 2 dev UI: signed
in and added a todo at :5202. 3 production start: none yet (change 03).
4 scenarios: all tested by name; walked sign-in, wrong password, email
taken, sign-out, add in a real browser. 5 broke four (middleware, auth on
list, last changer, taken message): each test failed. 6 bad input: 4xx, no
internals. 7 double submit: one sign-up (new test). 8 real data: not yet
(no production start; `db.env` untouched and empty). 9 records: done.
10 cleanup: temp copies and their containers removed.

## Change 03 — Priority and API contracts (commit 90d77fa, 2026-09-29)

**Built.** Priority (low/normal/high, default normal; migration 3 makes
existing todos normal). An OpenAPI 3.1 contract served at `/openapi.json`,
enforced both ways: Encore's own request validation, plus a middleware that
validates every typed response with Ajv and turns a mismatch into a logged
500. A production start (`npm run build:prod` → `encore build docker`;
`npm start` runs the image with an infra config written from
`DATABASE_URL`) and a separate `npm run migrate`. The real database
(`db.env`) is migrated and holds a user and todos added through the
production start: some done, one renamed, one deleted, one high
(docs/real-data.md).

**Decisions.** The contract is Encore's generated document plus a
finishing script with a table of what Encore can't know (auth, errors,
cookies, validation rules); committed so it is identical in every clone,
and `npm run check` fails when it is stale. Requests stay open (unknown
fields ignored, as Encore does); responses are strict. The migration
runner is custom but uses Encore's files and Encore's `schema_migrations`
table; I chose it over golang-migrate because a failed golang-migrate run
leaves the database "dirty" until forced by hand, and the spec asks for a
plain retry. Browser types still come from `encore gen client` (the same
app model as the document); `check` regenerates it first, so a server field
rename fails the browser's type check (verified).

**Spec gaps logged** (items 9–11): choosing a priority when adding (yes),
unknown request fields (ignored; responses strict), "upgraded" means
migrate, then start.

**Surprising about Encore.**
- `encore gen client --lang=openapi` is experimental and emits OpenAPI
  3.0.0 with `T | null` encoded as `anyOf [T, nullable boolean]`, no
  security, one generic error, no validators, and the local app id in the
  title. Literal unions do become proper enums.
- The self-hosted image doesn't run migrations on start, and Encore has no
  migrate command for self-hosting.
- `encore build docker` hangs forever inside a `git worktree` (the CLI
  spins in `cmdutil.WorkspaceRoot`; found with `sample`). It works in an
  ordinary clone, so production checks run from temp clones.
- The infra-config schema says only passwords can come from the
  environment; host, user and database name are fixed strings, so the start
  script writes the file at start time. `--skip-config` builds need
  `hosted_services`, `hosted_gateways` and `cors: {}` in that file, none of
  which are in the published schema; without `cors` the runtime refuses to
  start ("missing CORS configuration for gateway").
- The hiding middleware also hid causes from the production logs; it now
  logs the original error first.
- JSON imports (`with { type: "json" }`) bundle fine; Node's type stripping
  needs explicit `.ts` import extensions for the scripts.

**Encore's agent tooling.**
- Helped: `call_endpoint`/traces for the new endpoints; `search_docs` for
  cookies.
- Didn't: `query_database` is read-only (no DDL, not even `INSERT`), so
  breaking the dev database on purpose went through `encore db conn-uri
  --superuser` + `psql`. No MCP tool or skill covers self-hosting,
  `encore build docker` or infra config; `get_docs` 404s on those pages and
  the answers came from `llms-full.txt`, the published JSON schema and
  probing the image. `get_metadata` wasn't needed: the source was faster.

**Checklist.** 1 fresh copy: pass (after fixing three lint errors the first
run caught). 2 dev UI: signed in, added "Call Sam" (normal), set a todo
High, reloaded. 3 production start: built from a clone, migrated a
throwaway database twice (second a no-op), started on a free port, walked
the README's API flow with curl, UI and `/openapi.json` served, clean
shutdown. 4 scenarios: all tested by name; priority walked in a real
browser. 5 broke four (no response check, wrong migration default, any
priority accepted, server field rename): each caught. 6 bad input: 4xx.
7 one action, one effect: unchanged (priority is a single select event).
8 real data: migrated, identical to the baseline. 9 records: done.
10 cleanup: temp copies, their containers and throwaway databases removed.

## Change 04 — Projects and reliable editing (commit 7916844, 2026-09-29)

**Built.** Projects (create, rename, delete; delete refused while it has
todos), moving todos, viewing by project with the filters and counts. Title
rules for todos and projects (1–200 code points after trimming, no line
breaks), with older breaking titles listed under "Titles to fix". Competing
edits via a required `version` (`409 aborted` with the current todo; "Save
mine anyway"). Retry with the same `Idempotency-Key` for every save, so a
lost reply never doubles anything. A fast database-outage answer (`503`)
and `GET /ready` (database reachable and at `SCHEMA_VERSION`).

**Scope change mid-change.** A coordinator session wrote, on Siraj's
behalf, that production hardening is deferred (no more production start or
migration-step work) and asked me to `git merge impl/encore` for the
updated ENGINEERING.md and change 03 wording. The merge was refused by the
permission check, so it is **not merged**; Siraj can merge it. The spec
files for 04 and 05 are identical on that branch. I followed the relaxed
checklist as it now reads in `encore-harness/CHECKLIST.md`: step 3 used
the README's API against a fresh development server. The change 03
production start is kept but not extended; `npm run migrate` still worked
unchanged for the real-data step.

**Decisions.** Conflicts cover every field change, not only renames; delete
isn't version-checked. Keys live on the rows (`create_key`, `change_key`),
so a retried change whose first attempt landed returns the todo instead of
a conflict. Titles count code points (Postgres's `char_length`). A todo
added while a project is chosen goes into it.

**Spec gaps logged** (items 12–17): code points vs graphemes, which changes
conflict, `failed_precondition` for a busy project, unique project titles
and where new todos go, `/ready`'s address and answer, the first second of
an outage.

**Surprising about Encore.**
- With the database container stopped, every request **hung 30 seconds**
  in Encore's connection pool, then failed with `500`. That `500` came from
  the **auth handler**, which runs outside service middleware, and its
  `internal_message` ("timeout establishing connection") leaked. The auth
  handler now does its own outage check and hides its own errors.
- `encore run` reconnects by itself when its Postgres container restarts
  on a new port (a few seconds).
- `MaxLen` and friends run before trimming and can't express "characters
  after trimming", so the title rules are custom.
- `APIError.aborted(...).withDetails({ current })` carries the current todo
  to the client untouched; the generated client exposes it as `err.details`.
- `projectId?: number | null` keeps `null` and "absent" apart, so one
  field can both move a todo out of its project and leave it alone.
- The daemon tracks apps by folder: a fresh copy re-created at the same
  path kept its old app id for containers while `.encore/manifest.json` got
  a new one. Tests find the e2e database container by the namespace id
  from `encore namespace list` instead.
- Contexts created in a Playwright worker inherit the config's
  `storageState`, so a "plain" readiness probe carried a session cookie and
  ran the auth handler; the tests now ask `/ready` explicitly signed out,
  like a load balancer.

**Encore's agent tooling.**
- Helped: the response-contract middleware immediately refused every new
  endpoint until the contract described it. `query_database` (read-only)
  confirmed the development data kept its rows through migration 4.
  `get_traces` / the run log showed the pool errors during the outage.
- Didn't: nothing in the MCP or skills covers database outages, pool
  timeouts or readiness; `query_database` can't stop or break anything, so
  outage tests use `docker stop` on Encore's container. The skills' auth
  guidance doesn't mention that auth handlers bypass service middleware.

**Checklist.** 1 fresh copy: pass (after two fixes it caught: migration
tests that assumed version 3 was the newest, and the e2e container lookup).
2 dev UI: created "Errands", moved "Buy milk", viewed Errands + Open,
busy delete refused, a 201-character title refused with the text kept.
3 API by hand: the README's curl lines, verbatim, against a fresh
development server. 4 scenarios: all tested by name. 5 broke four
(version check, idempotent create, 200-character limit, outage
pre-check): each caught. 6 bad input: 4xx. 7 double submit: one project
(new test). 8 real data: `db.env` migrated to 4, baseline rows identical,
new columns as specified; the development database kept its rows too.
9 records: done. 10 cleanup: temp copies, their containers and throwaway
databases removed.

## Change 05 — Everyday usability (commit 848df8d, 2026-09-29)

**Built.** Focus lands on a sensible, enabled control after every action
(add → the add field; save, cancel or resolve a rename → that todo's
Rename; delete or toggle out of view → the neighbour's same control).
Visible focus everywhere. One feedback slot: "Saving…" / "Saved." in a
persistent live region, errors next to their field as `role="alert"`,
tied with `aria-describedby` / `aria-invalid`; anything newer replaces
the rest. Controls sit under each title, so long titles get the full
width, and nothing scrolls sideways from 320 to 1440 px. Each todo's
controls are described by its title. README says which checks were
automated and which weren't done (no screen reader, no real zoom or
devices).

**Decisions.** Busy todo controls ignore input instead of becoming
disabled: Chrome drops focus from a control that becomes disabled. 200%
zoom is emulated as a 640 px viewport. "Announced once" is measured by
counting `role="alert"` insertions, not heard.

**Spec gaps logged** (items 18–20): where "Saving"/"Saved" go, which
screens and browsers count as "any screen", "announced once" measured
rather than heard.

**Surprising.** Nothing Encore-specific: this change is browser-only.
axe-core caught two real contrast failures: done titles in gray-400, and
the primary button's hover colour, which only showed because the mouse was
still over the spot where Save appeared after clicking Rename. The first
layout passed every automated check at 1440 px but squeezed long titles
into a narrow column; only looking at the screenshot showed it.

**Encore's agent tooling.** Not needed for this change (no endpoints or
data changed). The Playwright MCP drove the by-hand keyboard walk-through.

**Checklist.** 1 fresh copy: pass (36 server, 4 migration, 73 browser
tests; clean). 2 dev UI: added, renamed, cancelled and deleted using only
the keyboard at :5202, checking focus after each. 3 API by hand: the
README's twelve curl lines, all 200, against a fresh development server.
4 scenarios: all tested by name; walked by keyboard in a real browser.
5 broke four (focus after delete, "Saved." outliving a failure, error not
tied to its field, controls not wrapping): each caught. 6/7 unchanged
(no API change; double-submit tests still pass). 8 real data: nothing to
migrate, rows identical. 9 records: done. 10 cleanup: done.

## Verifier findings on 03–05 (commit dcf02f9, 2026-09-29)

**Fixed.**
1. 03: the contract carried `allowEmptyValue` on seven path/header
   parameters (Encore emits it; 3.1 allows it only on query parameters).
   `scripts/contract.ts` drops it; "Use the API from the document alone"
   now also validates against the official 3.1 schema
   (`@hyperjump/json-schema/openapi-3-1`), not only swagger-parser.
2. 04: `version` 1.5, 1e30 or ≥ 2^31 gave a Postgres 500. Now
   `Min<1> & Max<2147483647>` plus a whole-number check → `400
   invalid_argument`; the contract says `integer` with bounds. A test
   sends every numeric input (versions, project ids in bodies, ids in
   paths) out of range: all 4xx.
3. 04: after a lost rename reply, a new title reused the old key; the
   server kept the old title and the UI said "Saved.". Save, Enter and
   Retry now save what the field holds; a new title gets a new key, an
   earlier title reuses its own key and version. If the conflict is my own
   landed save, the new title is saved on top of it. "Saved." only when
   the returned title is the one sent.
4. 05: Create project, Save project, Sign in and Create account were
   disabled while busy, so a keyboard press dropped focus to BODY. They
   are `aria-disabled` while busy (a ref still ignores a second press);
   after a refusal focus lands on the field (projects) or stays on the
   pressed button (sign-in).
5. 05: focus after cancelling a rename of a deleted todo is pinned (next
   todo's Delete; "New todo title" when none).

**Checklist.** 1 fresh clone, README in order: 37 server, 4 migration, 83
browser tests pass; `git status` clean. 2 dev UI: signed in, added a todo,
refused Create account by keyboard kept focus on it. 3/6 bad input by
curl: malformed JSON, unknown route, impossible ids, bad versions and
project ids → 400/404, no internals. 4 each finding has a test named after
it. 5 broke all five fixes in the clone: each test failed; restored.
7 double-submit tests still pass. 8 no schema change; development data
identical across a restart. 9 design.md (03, 04, 05), FRAMEWORK-USAGE.md
updated. 10 clone, its containers and servers removed.

**Gotcha.** A break that doesn't compile leaves the old `web/dist` in
place, so browser tests pass against the unbroken UI: check `npm run
build` succeeded before trusting a "break it" run.

## Two follow-ups on 02/04 (commit f443219, 2026-09-29)

- After signing in or creating an account, focus is on "New todo title"
  (it was left on nothing when the form went away).
- After an add whose reply was lost, adding the same title, priority and
  project again (Enter or Retry) reuses its idempotency key: one todo.
- Tests: "After creating an account, focus is on the new todo title", "The
  reply is lost and I press Enter again: one todo"; both failed before the
  fix.

## Change 06 — App layout (commits dbbdfee, 5286e48, 2026-09-29)

**Built.** Full-height sidebar (My tasks, All tasks, Projects, every project
with open counts, stars), top bar over the body with the account menu
(initials; email, Light/Dark, Sign out), starred projects as tabs (per
person, migration 5 + `GET/PUT/DELETE /stars`), Projects page with open and
done counts and New project, filters above every list, priority badges that
cycle, open high-priority rows with a red bar, one round done check per
row with a select box on hover/focus, task actions in one menu, moving by
menu, by dragging onto the sidebar and several at once, and a phone layout
with "Open menu". Screenshots at 1440 and 390, light and dark, in
`docs/screenshots/`.

**Decisions.** shadcn/ui through its CLI, which needs Tailwind CSS 4 and
React 19 (with React 18 its components lose their refs and menus open off
screen). Views in the URL hash. Theme in a cookie, applied by an inline
script before the first paint. Dropdown menus are non-modal (the modal ones
hid the page with `aria-hidden` while it still had focusable controls,
which axe flags). Details and "Built beyond the spec" in the change's
design.md; spec gaps 21–26 logged.

**Surprising.** Vite looked for a PostCSS config above the checkout and
found the parent repository's Tailwind 3 one; inline empty PostCSS configs
stop that. axe measured contrast while rows were still fading in; the
check now waits for animations. Radix menus move focus a moment after an
arrow key, so tests wait for the focused item rather than reading focus at
once. One test's sign-out ended the session every later test shared; it
now signs in on its own.

**Encore's agent tooling.** Not needed beyond `encore test`, `encore gen`
and the contract; the change is mostly browser-side.

**Checklist.** 1 fresh clone, README in order: 42 server, 4 migration, 102
browser tests pass; `git status` clean. 2 dev UI: `npm run serve` (created
Garden, starred it, added, cycled priority, moved, deleted, dark, phone
menu, all by accessible names) and `npm run dev` (added and deleted a
todo). 3/6 API by hand: the stars endpoints and bad ids → 400/404, no
session → 401. 4 every scenario has a test named after it. 5 broke four
(badge order, stars shared between people, drop ignored, My tasks showing
everything): each caught. 7 double-submit tests still pass. 8 `db.env`
migrated to 5 with `npm run migrate` (then again: nothing to do); the
migration only adds the `stars` table. My before-snapshot query had a
quoting error, so there is no before/after comparison of the rows; after
the migration there are 1 user, 4 todos and 0 projects. The development
database kept its data and moved to 5. 9 records done. 10 the clone, its
containers and my servers are stopped and removed.

## Change 06 verifier findings (commit ab77e5d, 2026-09-29)

**Fixed**, each with a test that failed before the fix:
- F1 focus: closing a starred tab by keyboard → the next tab's close
  button, else the view's main control ("New todo title", or "New project"
  on the Projects page); a failed Move to → that todo's "Task actions"; a
  failed Move selected to → "Move selected to"; signing in onto
  `#/projects` → "New project".
- F2 target size: sidebar stars and tab close buttons are 24 × 24. The axe
  test now runs with the WCAG 2.2 AA tags (it used axe's defaults, which
  leave target-size off).
- F3 Back: redirects from a gone project, and deleting the project you're
  viewing, replace the history entry instead of pushing one.
- A lost add followed by a changed title or priority is the same add,
  corrected: its key is resent and the todo changed to match. One todo,
  and the list matches the server.
- My tasks' subtitle: "Tasks in no project, from everyone who shares this
  list".
- README product table copied from the canonical spec README.

**Checklist.** Fresh clone, README in order: 42 server, 4 migration, 112
browser tests pass; git status clean. The new tests were run red against
the unfixed build first (11 failures, including axe target-size). No
schema change. Screenshots retaken. Clone, containers and dev server
removed.

## F4 and the pending add (commit a97032c, 2026-09-29)

An add that gets no reply at all now waits as an **Unsaved todo** card under
the add box, with its editable title and priority and its own **Retry**.
Retry resends the add's key, then applies any correction. A correction that
fails, or breaks a title rule, keeps the text, shows the reason (the rule's
own message) and keeps Retry. The add box stays free, and anything added
there is a new todo, so a different todo never overwrites the pending one.
A definite refusal (a title rule, 503) keeps the text in the box as before.

Tests (red before): "The reply is lost" and "…press Enter again: one todo"
moved to the card; the two correction tests; "A lost add whose correction
can't be saved keeps the correction and offers Retry"; "A lost add
corrected to a title that breaks the rules says which rule and keeps the
text"; "A different todo added while one is unsaved is a new todo; the
unsaved one waits".

Checklist: fresh clone, README in order: 42 server, 4 migration, 115
browser tests pass; git status clean. No schema change. Clone and its
containers removed; no servers left running.

## F5 and F6, the Unsaved todo card (commit b2147fe, 2026-09-29)

- F5: the card sits on the plain card background with a red left edge, so
  its error text keeps 4.5:1 in light mode. The axe test checks a screen
  with a pending card, light and dark.
- F6: a card I didn't change only resends the add, so someone else's later
  rename stays. A correction is saved against the version my add created,
  with a key that Retry reuses: a correction that landed but lost its reply
  is recognised as mine, and a change someone else made is a conflict. The
  card then shows their title and offers Save mine anyway, as the rename
  editor does.
- Tests: "Retrying an unsaved todo I didn't change keeps someone else's
  later rename", "Someone renamed the unsaved todo I corrected: I see their
  title and can save mine anyway", "A correction whose reply was lost is
  recognised as mine on Retry", plus the axe screens. All four failed
  against the previous UI.

Checklist: fresh clone, README in order: 42 server, 4 migration, 118
browser tests pass; git status clean. No schema change. Clones and their
containers removed; no servers running.

## F7 and the lost-correction test gap (commit 0afc01f, 2026-09-29)

- F7: deleting a todo keeps its add key (migration 6, `deleted_todo_keys`).
  Resending that add is `404` "That todo was deleted." instead of a new
  todo. The Unsaved todo card keeps the text, says someone deleted it, and
  offers **Add it again** (a new add with a new key). The contract lists the
  404 for adding.
- Test gap: "A lost correction, then a different title: Retry saves it on
  top of mine" retypes a different title after a correction whose reply was
  lost. With the recognise-my-own-correction logic switched off, it fails.
- Tests: server "Resending an add after its todo was deleted doesn't
  recreate it", browser "Someone deleted the unsaved todo: Retry doesn't
  recreate it, and I can add it again". Both failed before the fix.

Checklist: fresh clone, README in order: 43 server, 4 migration, 120
browser tests pass; git status clean. Break-it in the clone: switching off
the own-correction logic, and not keeping add keys on delete, each fail
their test. Real data: `db.env` migrated 5 → 6 (again: nothing to do);
users, todos and projects byte-identical (row hashes before and after).
Clone and containers removed; no servers running.
