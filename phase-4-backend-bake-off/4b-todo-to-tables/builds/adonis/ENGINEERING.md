# Engineering requirements

These constraints support the product behavior; they do not prescribe a particular backend framework, ORM, route layout or error envelope.

## From the initial Todo application

A reviewer checks each section. Each rule is here because an agent broke it,
misread it or flagged it as missing, or it proved useful; its reason follows.
Rules that are testable from outside and felt by users live in the
`technical` spec instead.

### Framework

- Use what the framework and its official ecosystem provide (migrations,
  typed requests and responses, validation) before writing your own; record
  each capability as native or custom in FRAMEWORK-USAGE.md.
  *Why: agents in earlier projects hand-rolled migrations and skipped the
  framework's typed contracts.*

### UI

- Controls carry these accessible names, so tests (and screen readers) can
  find them: "New todo title", "Add", "Done", "Rename", "Todo title",
  "Save", "Cancel", "Delete", and filters "All", "Open", "Done" (the filters
  may include their count).
  *Why: the owner drives verification the way a screen reader would; names
  keep the checks identical across stacks.*

## From the app layout

- Add tasteful polish where it helps people use the app: hover and focus
  states, mild transitions (for example rows appearing or moving, menus
  opening, a saved check fading in). Keep them quick and subtle, and switch
  them off when the system asks for reduced motion.
  *Why: owner, after seeing the first built layout — the UI should feel
  pleasant, not just correct.*
- Build the browser UI with shadcn/ui components and Tailwind CSS.
  *Why: change 05 — the owner found every stack's UI plain and inconsistent;
  one shared library gives all three the same professional look, so the
  comparison stays about the backends.*
- Accessible names for the shell: "My tasks", "All tasks", "Projects", each
  project by its name, "New project", "Star <project>" / "Unstar <project>",
  "Task actions", "Priority: <level>", "Select", "Move selected to", and
  "Open menu" for the phone sidebar button.
  *Why: every stack invented its own names for these in changes 02–05.*

### Setup

- The README's steps work in order on a fresh checkout. Prove it from a fresh
  clone, not your working copy.
  *Why: AdonisJS change 01 — `npm test` failed on a fresh clone because a test
  needed a build the README hadn't run yet; it passed only in the agent's own
  worktree.*
- The README's development commands work too, not only the production path.
  *Why: Elysia change 01 — `bun run dev:web` showed a blank page (the dev
  proxy's `/api` prefix also caught the UI's own `/api.ts` module); tests and
  the production build were unaffected, so nothing caught it.*
- Following the README leaves the checkout clean: no committed file is
  rewritten by install, build, dev or tests.
  *Why: change 01 — AdonisJS key generation rewrote `.env.example`; Encore's
  build rewrote the committed generated client.*
- No fixed ports in code or tests: ports come from configuration, and tests
  pick a free one.
  *Why: change 01 — Encore's hard-coded 8102 made its own e2e tests fail while
  its dev server ran; two verifiers collided on a fixed port.*

### Design record

- Name each test after the spec scenario it proves, and assert exact values
  (not "contains"). Don't build or test behaviour the spec doesn't ask for
  without listing it (below).
  *Why: change 01 — every stack had untested scenarios; Elysia's
  contains-match title checks passed with Escape broken.*
- The change's design.md lists "Built beyond the spec": anything built or
  tested that the spec doesn't ask for, each marked with the later change it
  belongs to, or "polish".
  *Why: change 01 — extras (theme toggle, URL filters, keyboard shortcuts)
  appeared unannounced; Encore had no such list at all.*

## From users

- Sign-in uses the framework's own authentication and session facilities
  where it has them (see Framework).
  *Why: framework-first; the AdonisJS starter already ships sign-in.*

## From priority and API contracts

> Production hardening (a self-hosted production start, a migration step
> separate from starting the app) is deferred until a framework is chosen;
> the evaluation runs in a development setup. (Owner, 2026-09-29)


- Browser code takes its API types from the server's contract, never from
  hand-written copies; an incompatible server change breaks the browser's
  type check.
  *Why: owner's reason for the evaluation — agents skip the framework's typed
  contracts.*

## From everyday usability

- Automated accessibility checks don't prove screen-reader use, real zoom or
  real devices. Say in the README which checks were done by hand and which
  weren't; never claim certification.
  *Why: original engineering requirement; keeps reports honest.*

## From rebuilding on tables (change 8)

- Keep definitions, extensions and the engine separate. The engine has no
  branches on resource names ("if todo…") and no copied per-resource
  handlers, forms or lists.
  *Why: the change's purpose — moving copied code into a "framework" folder
  doesn't make it generic.*
- Add Milestones only through the table engine and named extensions.
  *Why: it is the proof that the framework works for a new resource.*
- Say which extension points run inside the save's transaction and which
  don't; never claim an outside side effect is transactional.
  *Why: original engineering requirement; validators must leave nothing
  half-saved.*
