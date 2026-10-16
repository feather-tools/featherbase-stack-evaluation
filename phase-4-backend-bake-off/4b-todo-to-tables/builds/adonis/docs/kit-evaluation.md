# Starter kits and ecosystem: what to pick from each

Why this file exists: the Todo app is a proving ground for a CRUD framework
meant to build larger systems, including an ERP. The community kits and
AdonisJS Plus below come from the framework's creator, a core team member
and an experienced outside user (who is who is noted per kit). Each one
answers a need real projects have. This records what each offers, what we
take now, and what we keep in reserve for later changes, so none of it is
lost just because change 01 doesn't need it.

Checked on 2026-09-29 (GitHub stars / last push / licence at that date).

## Base: official `react` kit (`create-adonisjs --kit=react`)

Source: [adonisjs/starter-kits/inertia-react](https://github.com/adonisjs/starter-kits),
maintained by the core team, last push 2026-09-27. Everything else layers on
this.

What it ships: AdonisJS 7 core, Lucid (SQLite by default), VineJS, session,
shield (CSRF), auth with sign-up/sign-in pages, Inertia 3 + React 19, Vite
inside the Adonis server, Tuyau typed client, transformers, Japa with a
Playwright browser client, hand-written CSS (no Tailwind), lucide icons,
sonner toasts.

## thetutlage/adonisjs-coss — Harminder Virk (creator of AdonisJS)

[Repo](https://github.com/thetutlage/adonisjs-coss) · 28★ · last push
2026-04-02 · **no licence file** (the kit's own glue code can't be copied
verbatim; the COSS components it installs are MIT, see below).

It is the official React kit plus:

- Tailwind 4 via `@tailwindcss/vite`.
- shadcn CLI configured for Inertia (`components.json` pointing at
  `inertia/css/app.css`, `~/components/ui` aliases) with the
  `@coss` registry (`https://coss.com/ui/r/{name}.json`).
- ~50 COSS UI components built on **Base UI** (the headless library shadcn
  made its default in July 2026): field, fieldset, form, input, number-field,
  select, combobox, autocomplete, checkbox-group, radio-group, switch, table,
  pagination, dialog, alert-dialog, sheet, menu, popover, tabs, toast,
  toolbar, sidebar, calendar, kbd, empty, skeleton, spinner, …
- A `<Form>` that bridges Inertia forms (submission, processing state,
  server validation errors) into Base UI's form/field primitives, so VineJS
  errors land on the right field with accessible error association.
- Layouts (dashboard with sidebar, default, minimal), `use_flash`,
  `use_theme`, `use_mobile` hooks.

| Pick                                                                   | When                                              | Why                                                                                        |
| ---------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Tailwind 4 + shadcn CLI + `@coss` registry setup                       | Change 01                                         | ERP-grade accessible component library from day one; same setup the framework author chose |
| Inertia ↔ Base UI form/field error bridge (re-implemented, not copied) | Change 01 (rename editor errors), then everywhere | Server validation errors attached to fields — the core of every CRUD form                  |
| Sidebar dashboard layout                                               | Change 04 (Projects)                              | Navigation between resources                                                               |
| number-field, combobox, calendar, pagination, table                    | Changes 03–06                                     | Priority select, Project picker, Milestones, long lists                                    |

## filipebraida/adonisjs-starter-kit — Filipe Braida (professor, UFRRJ, Brazil)

[Repo](https://github.com/filipebraida/adonisjs-starter-kit) · 96★ (most
starred v7 kit) · last push 2026-08-10 · MIT · pnpm + Turborepo monorepo.

Who and when: Braida is an outside contributor, not on the AdonisJS team
(the org's public members are thetutlage, Julien-R44, RomainLanz, targos).
He has filed Lucid issues since 2022 and sent small PRs to
`adonisjs/inertia` and the v7 docs in Jul–Aug 2026. The kit started on
2025-02-25 (AdonisJS v6) with sign-in, simple roles and email. It then added
i18n (Jun 2025), a server-paginated table (Oct 2025) and the v7 upgrade
(Apr 2026). On 2026-07-03/04 it added typed-permission RBAC, the
actions + queries refactor (the commit says "agencia-inovacao style", i.e.
taken from another of his own projects) and the agent skills, including
`crud`.

Relation to AdonisJS Plus: none that the evidence supports. Plus is by
Harminder Virk and launched `permission` (RBAC) and Flow AI skills on
2026-03-18, three and a half months _before_ this kit added RBAC and skills.
Neither project mentions the other. Both follow the same 2026 needs (RBAC,
auth flows, agent skills), but they differ where it matters for us: Plus
sells auth/permission building blocks and says nothing about CRUD. The
CRUD recipe exists only here.

What it offers:

- **Module-per-feature layout** (`app/users/{actions,controllers,policies,queries,transformers,validators,ui/pages,tests,database}`), each module owning its routes, migrations and pages.
- **A CRUD recipe** (its `crud` agent skill): resource route → thin controller
  (authorize → validate → action → render) → one VineJS validator per
  mutation → Bouncer policy → single-purpose action class → transformer
  variants (`forList`, `forEdit`) → read-only `queries/` → Inertia pages,
  create/edit as modals over the index.
- **RBAC**: typed permission catalog + roles, enforced with `@adonisjs/bouncer`
  policies; `useCan()` hook in React; user impersonation.
- **i18n**: `@adonisjs/i18n` + react-i18next, en/fr/pt, locale stored on user.
- **Notifications**: persisted in Postgres, pushed live over Server-Sent
  Events (`@adonisjs/transmit`, `@facteurjs/adonisjs`), bell with unread badge.
- **Other packages**: `@adonisjs/limiter` (rate limiting), `@adonisjs/mail` +
  MJML, `@adonisjs/drive` + `@jrmc/adonis-attachment` (uploads with image
  variants), `@adonisjs/ally` (social login), `adonis-inertia-modal`.
- **UI package** (shadcn on Radix + Tailwind): data-table on
  `@tanstack/react-table` with checkbox/radio filters, command palette
  (cmdk), charts (recharts), sidebar, sheet, field-error-bag.
- **Testing**: 166 Japa tests on real Postgres, each test wrapped in a global
  transaction, factories, mandatory fakes for mail/drive/events.
- **Agent skills** for Claude Code (crud, migrations, queries, testing, …).

| Pick                                                                                                                      | When                                                   | Why                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Per-test global transaction on real Postgres                                                                              | Change 01                                              | Clean slate per test without re-migrating                                                                                                          |
| Transformer variants (`forList`/`forEdit`)                                                                                | Change 01 onwards                                      | One model, several response shapes                                                                                                                 |
| The CRUD recipe as a whole (route → thin controller → validator → policy → action → transformer variants → query → pages) | Change 06 (declarative framework) — the main reference | It is a hand-written version of what change 06 must make generic: every step is a slot a resource declaration fills or a named extension overrides |
| Thin controller + action class + `queries/` split                                                                         | When a second resource arrives (change 04)             | Keeps Todo and Project controllers the same shape, so change 06 has uniform code to extract                                                        |
| Module-per-feature folders                                                                                                | Change 04 (Projects)                                   | Scales to many ERP modules; premature for one resource                                                                                             |
| Data table (TanStack Table) with filters                                                                                  | Change 04 or 05                                        | ERP lists: sort, filter, paginate, column visibility                                                                                               |
| Bouncer RBAC + `useCan()`                                                                                                 | After change 02 (Users), before any ERP work           | Permissions are out of scope for changes 01–06 but essential for ERP                                                                               |
| i18n, notifications/SSE, mail, drive/attachments, limiter, ally                                                           | ERP phase                                              | Real needs, no current spec requirement                                                                                                            |
| Agent skills (crud, migrations, testing)                                                                                  | Now, as reading material                               | Written-down conventions for AI-driven work                                                                                                        |

## Julien-R44/adonis-starter-kit — Julien Ripouteau (AdonisJS core team, author of Tuyau)

[Repo](https://github.com/Julien-R44/adonis-starter-kit) · 23★ · last push
2026-03-18 · **no licence** · built on the v7 beta, "shared as-is".

A separate React single-page app instead of Inertia: `apps/api` (AdonisJS)
and `apps/app` (Vite + TanStack Router + TanStack Query, port 5173), talking
through `@tuyau/react-query` (typed React Query hooks generated from the API
routes). Also: `with_uuid_pk` and `with_timestamps` model mixins, a health
check controller, `ts-pattern`, Postgres 18 in Docker, oxlint/oxfmt,
lefthook.

| Pick                                               | When                                                  | Why                                                                                            |
| -------------------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `@tuyau/react-query` for JSON API calls from React | Change 04 (reliable editing: retry, reconcile, cache) | Typed queries/mutations with retry and cache invalidation built in                             |
| Health check controller (AdonisJS `healthChecks`)  | Change 04 (readiness)                                 | Readiness must reflect the database                                                            |
| Model mixins (`with_uuid_pk`, `with_timestamps`)   | Change 06 (declarative framework)                     | Reusable column sets for generated resources                                                   |
| Separate SPA + TanStack Router                     | Not planned                                           | Inertia gives server-driven routing in one process; revisit if a mobile/offline client appears |

## AdonisJS Plus — paid, by the core team

[plus.adonisjs.com](https://plus.adonisjs.com/) · $149/yr early price,
$79/yr India price, commercial use on unlimited projects, no
redistribution.

- `@adonisplus/persona`: email verification, password reset, two-factor
  (TOTP, recovery codes), passkeys, as independent Lucid model mixins.
- `@adonisplus/permission`: type-safe RBAC (resource:action permissions,
  roles, scoping) with Bouncer integration.
- Feature Packs: full-stack copy-in flows (sign-up/login, social auth,
  forgot password, 2FA, passkeys) with unstyled React/Vue/Edge templates.
- Flow AI: AdonisJS-aware agent skills.

| Pick                                 | When                                                            | Why                                                                                                          |
| ------------------------------------ | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Persona + sign-up/login Feature Pack | Change 02 (Users) — to evaluate against the kit's dormant auth  | Production-grade account flows; the spec excludes password reset/verification, so only if we want to test it |
| Permission                           | ERP phase (alongside or instead of filipebraida's Bouncer RBAC) | Maintained by the core team                                                                                  |

Requires a subscription; it is a purchase decision for the owner, not
something this repository installs.
