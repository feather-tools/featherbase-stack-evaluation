# Canonical spec — approved clarifications

Baseline: `a32c359` on `benchmark/todo-stacks`. Every stack starts from this
folder; each entry is owner-approved (D35).

## S1 — 01: titles must be storable Unicode text (2026-09-28)

Found in: Adonis 01 verification (NUL → 500 leaking SQL; lone surrogate
stored as U+FFFD while the reply echoed the input).
Change: `01-basic-todos/specs/basic-todos/spec.md` — titles must be valid
Unicode with no NUL; otherwise a client error with no internal details and
nothing saved; a success reports the title exactly as stored. New scenario
"Reject a title that is not storable text".

## S2 — 01: browser list behaviour (2026-09-28)

Found in: Adonis 01 run 1, where the worker chose these on its own.
Change: new requirement "Use the list in the browser" — newest first with the
add control above the list; add unavailable while the title is empty; one
rename at a time (starting another ends the current one without saving); a
failed create or rename keeps the typed text. Two scenarios. Owner chose
newest first.

## S3 — Plain rewrite of change 01; done and filter moved from 03 (2026-09-28)

Owner: specs should be simple, user-facing and brief. Change 01 rewritten as
six plain requirements (add, rename, delete, done/not done, filter, keep).
S1 (Unicode/NUL) and S2 (UI details) are superseded; "newest at the top"
survives in the Add scenario. Completion and filtering removed from change 03.

## S4 — README: users planned; keep starter sign-in scaffolding (2026-09-28)

Owner: users will come later. Where a starter kit ships sign-in, keep it dormant; the list stays shared, no sign-in, no user on todos.

## S5 — New change 02 Users; old 02–05 renumbered 03–06 (2026-09-28)

Owner: users come early; shared list with attribution for now; personal lists as a final change after Milestones. Change 02: sign up / in / out, sign-in required, each todo shows creator and last changer; pre-account todos show no creator. Cross-references and README table updated.

## S6 — 01: blank titles and order (2026-09-28)

Proposed by the Adonis run-2 agent, simplified by the coordinator, approved by the owner. "Add a todo": titles are trimmed and cannot be blank; newest first; rename/done does not move a todo. Two scenarios. Editor behaviour for a blank rename is left to design.md.

## S7 — 01: rename by double-click (2026-09-29)

Proposed by the Adonis run-2 agent (TodoMVC convention), approved by the owner after trying it in the UI. "Rename a todo": Rename button or double-click the title; two scenarios.

## S8 — ENGINEERING: errors never expose internals (2026-09-29)

Found in: Adonis run-2 verification (NUL in a title → 500 whose body shows the SQL). Coordinator call (D39): engineering constraint, not a user-facing spec rule.

## S9 — 01: Add unavailable while blank (2026-09-29)

Restores a rule from S2 that the plain rewrite (S3) dropped by mistake; owner confirmed. New scenario "Add is unavailable while blank".

## S10 — 01: Enter, Escape, Cancel, empty list (2026-09-29)

Adopted from the Adonis run-2 extras (owner: keep and classify extras, adopt the useful ones). "Add a todo": Add or Enter. "Rename a todo": Save/Enter saves, Cancel/Escape leaves unchanged; new scenario "Cancel a rename". New requirement "Show an empty list clearly" (whole list or current filter). Change 05 still owns focus, feedback, accessibility and layout; its Enter/Escape lines now restate 01 and will be trimmed when 05 is rewritten.

## S11 — 01: cross-cutting capabilities; ENGINEERING trimmed (2026-09-29)

Change 01 adds `ui` (plain control names; polish never changes specified behaviour), `data-safety` (saved means stored; starting never resets), `security` (text shown as text; errors do not reveal internals) and `operations` (runs from documented commands; stops cleanly; configured from the environment). "Shown as text" restores a rule the plain rewrite (S3) dropped. Owner left "keep typed text on failure" and "database unreachable" for changes 04/05. ENGINEERING change-01 section trimmed to review-only rules (framework first, Postgres via server with parameterized queries, migration tool, lockfile and docs, credentials, no generic extraction).

## S12 — 01: drop "Extras don't change what's specified" (2026-09-29)

Owner: it is obvious — any such break already fails the specified scenarios. The rule stays in SPEC-CONVENTIONS §4 as process, not as a requirement.

## S13 — 01: drop `data-safety` (2026-09-29)

Owner: its two requirements only restated "Keep my todos". The capability stays in the catalog, first needed when upgrades must keep existing data (change 03).

## S14 — 01: drop "Text is shown as text" (2026-09-29)

Owner decision. `security` keeps only "Errors don't reveal internals".

## S15 — Evidence rule; drop `operations`; ENGINEERING change-01 section cut to evidence (2026-09-29)

Owner: a line exists in a spec or guideline only if an agent broke it, misread it, flagged it as missing, or it proved useful — and it cites that incident. `operations` removed (not testable from outside; no agent broke it). ENGINEERING change-01 section keeps two rules: framework first (owner experience: hand-rolled migrations, skipped typed contracts) and README works on a fresh checkout (Adonis 01 fresh-clone test failure). Evidence for the remaining specs: `ui` names — owner choice for driving tests like a screen reader; `security` errors — Adonis runs 1 and 2 leaked SQL on a NUL title.

## S16 — Cross-cutting specs withdrawn into ENGINEERING.md sections (2026-09-29)

Owner: `ui` and `security` removed from OpenSpec. Their rules (accessible names; errors never reveal internals) are now ENGINEERING.md change-01 sections UI and Security, beside Framework and Setup, each with its reason. Change 01 specs = `basic-todos` only.

## S17 — 01: `technical` spec (2026-09-29)

New capability `technical` for rules with evidence, testable from outside and felt by users. Change 01: "Errors don't reveal internals" (NUL-title scenario) moved from ENGINEERING Security section. Evidence: Adonis runs 1 and 2 leaked SQL on a NUL title.

## S18 — 01: edits from the Elysia session (2026-09-29)

Agreed by the owner in the Elysia change-01 session, carried from its docs/spec-changes-for-upstream.md: Save unavailable while the rename title is blank; "whitespace" (not "spaces") trimmed at either end; the list is shared and changes made elsewhere appear on reload; proposal names what is not included (TodoMVC clear completed, toggle all, filters kept in the URL) and that the list opens on All; new scenario "No todos yet". Its edit 5 (titles shown as typed) was withdrawn in-session.

## S19 — 01: loading and failure are not "empty" (2026-09-29)

Evidence: Elysia verification — "No todos yet" showed while loading, and a failed load looked empty. Restores a rule the original spec had ("empty results distinguishable from loading and failure"), lost when completion and filtering moved from change 03 into 01. Owner approved. "Show an empty list clearly" extended; new scenario "Loading or failed, not empty".

## S20 — ENGINEERING Setup: dev commands work too (2026-09-29)

Evidence: Elysia dev page blank because the Vite proxy prefix `/api` also matched `/api.ts`; the owner found it by hand. Verification briefs now also start the dev servers.

## S21 — 01: "Blank title" wording (2026-09-29)

Agreed by the owner in the Encore session: THEN reads "nothing is saved, and a todo being renamed keeps its old title" (a new todo has no old title). Also logged there, no spec text: acting on a todo deleted elsewhere is left to change 04.

## S22 — Plain rewrite of changes 02–05, lessons from change 01 (2026-09-29)

Owner: apply the round's learnings, keep spec and guidance minimal, launch
unsupervised runs through change 05.

Added (evidence):
- 01 `basic-todos`: scenario "One add, one todo" (Elysia and Encore both
  duplicated on double-Enter).
- 01 `technical`: "Everything is available as a JSON API" — restores D40,
  lost in the S3 rewrite.
- 02 `users`: scenario "Email already used". 02 `technical`: the API needs
  sign-in; passwords never exposed.
- 03 `technical`: published OpenAPI 3.1 contract; contract enforced on
  requests and responses; upgrades keep data, separate repeatable migration.
- 04 `reliable-editing` brings back two change-01 deferrals: keep typed text
  when a save fails; say so when the database is unavailable.
- ENGINEERING: Setup — clean checkout after the README; no fixed ports.
  Design record — "Built beyond the spec" list. From users / priority /
  usability sections cut to evidenced or review-only rules.

Dropped from the original 02–05 text (reinstate at the stop-point review if
wanted):
- 03: the two-step priority upgrade (nullable release, then backfill +
  NOT NULL) — now one step, existing todos become normal; explicit-null
  rejection; concurrent-migration serialisation; "failed migration not
  marked applied" (retry kept); backups and restore before schema changes;
  separate documentation of business rules; the optional browser response
  validation note; the client-compile-failure demonstration moved to an
  ENGINEERING review item.
- 04: API-level "missing project reference rejected"; the detailed title
  rule (Unicode White_Space, internal spacing/case/composition, the five
  line-break code points) — now "1–200 characters after trimming, no line
  breaks"; read-failure retry (writes kept); the "block or keep independent"
  detail for unrelated edits during recovery; shutdown stopping the real
  listener and daemon-owned resources.
- 05: Enter/Escape (already in change 01); no focus trap; render-frame
  settling; consistent spacing, typography and action hierarchy;
  non-colour-only meaning and contrast (not covered by any requirement now).

## S23 — Plain rewrite of change 06 (2026-09-29)

Owner-approved flow (rewrite just in time, no review before launch). Change 06
now: `milestones` (manage per project, project with milestones can't be
deleted, title unique within a project — the example custom validator) and
`technical` (nothing changes for users after the rebuild; add a resource by
definition without engine changes or rebuild; a bad definition or unknown
extension is refused and the running app keeps working; named extensions —
at least a validator and a field presenter). ENGINEERING change-6 section cut
to three review rules (separation / no resource-name branches; Milestones only
via the public mechanism; transaction boundaries of extensions).

Dropped from the original 06 text: "inspectable declarations covering …
filters and list/form presentation" as an enumerated list (now "fields, rules,
relations, lists and forms"); typed inputs/outputs and invocation order per
extension point as spec text (now asked for in design.md); "static types cover
the generic protocol without fabricated compile-time types"; explicit
"ordinary requests never trigger incidental schema changes"; "trusted
extension code registered at build or startup; no hot-loading or untrusted
code" (implied); backups before schema transitions; "do not assume rollback
can discard new user data".

## S24 — New change 06 "App layout and look"; framework becomes 07 (2026-09-29)

Evidence: owner testing of changes 01–05 — no project-management shell, plain
UI, priority not visible. Designed with the owner through interactive
prototypes (saved as 06-app-layout/prototype.html). Spec `app-layout`: shell
(top bar with starred-project tabs; sidebar My tasks, All tasks, Projects with
each project and open counts), My tasks = tasks without a project, All tasks
labelled by project, Projects page with New project, stars per person as tabs,
filter chips above every list, priority badge with icon+word that cycles on
click and makes open high-priority tasks stand out, move via actions menu /
drag to sidebar / move several, actions menu with double-click rename, phone
layout. MODIFIES `projects` "View by project" (My tasks, All tasks, one
project). ENGINEERING: shadcn/ui + Tailwind; accessible names for the shell.
Scope note: "tasks assigned to me" needs assignments, not in the product yet.

## S25 — Production hardening deferred (2026-09-29)

Owner: the evaluation runs in a development setup; production hardening waits
until a framework is chosen. Removed: ENGINEERING "production start against
the real database and a separate migration command"; change 03 `technical`
"Upgrades keep existing data" no longer requires a separate step that never
runs as a side effect of starting (it still requires data kept and reruns
harmless). CHECKLIST steps 3 and 8 relaxed accordingly. Evidence: Encore spent
most of change 03 on self-hosting (Docker image, undocumented infra config).

## S26 — Data and Rules at a glance in proposals (2026-09-29)

Changes 06 and 07 gain a Data block and Rules at a glance. Changes 01–05 get theirs at the spec-gap reconciliation, from the builders' logs.

## S27 — change 07 "Tables from Excel or on screen"; 08 "Rebuild on tables" (2026-09-29)

Drafted from research/crud-generator-brief.md for owner review (D67); approved by the owner. Old 07 (declarative framework + Milestones) becomes 08, rebuilt around the table engine.

## S28 — 06: shell placement and one checkbox per row (2026-09-29)

Owner, from Elysia screenshots: two checkboxes per row looked ugly; starred tabs sat above the sidebar. Now: full-height sidebar with the app name; top bar over the body only; tabs at the top of the body, then title and filters, then add box and list; one round done check per row, the select box only on hover/focus or while selecting. Prototype updated.

## S29 — 06: account menu and theme (2026-09-29)

Owner: round avatar with initials opens a menu (email, light/dark switch, Sign out). Theme follows what AdonisJS built: light by default, a toggle, remembered per browser in a cookie, rendered server-side without a flash.

## S30 — 08 "Change a table after it exists", 09 "Table history"; rebuild becomes 10 (2026-09-29)

Owner: design the experience after a table is created — adding columns with defaults or a backfill (as Django and Rails ask), rename, retype, remove — then a history of every design change. Options in the evaluation's research/schema-changes.md; decisions D71–D76. 08 adds to `tables` (defaults, three fill choices for required columns, label vs database name, rehearsed type changes with an optional kept original, trash, choice options, table rename/move/delete, saves against an old design) and `technical` (a change applies whole; the database and API follow — evidence Featherbase #250, #251). 09 adds `table-history` (every change recorded, per table/module/all, in record history, undo for reversible changes). The old 08 (rebuild on tables, Milestones) is renumbered 10. Prototype: 08-change-tables/prototype.html.

## S31 — Display column and key column (2026-09-30)

Owner: "title column" becomes **display column** (what a record shows as; need not be unique). New optional **key column** per table — the owner's everyday term for the value people identify a record by — always required and unique, the default import match, and what links match on paste or typing. The hidden id stays the real key. Renamed in 07, 08 and 09; 08 gains "Choose a key column" (D81).
