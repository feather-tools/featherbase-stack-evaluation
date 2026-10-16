# Stack assessment: AdonisJS 7 or Elysia on Bun for the Featherbase rewrite

2026-10-01. Written for the owner, who makes the call. Evidence is the
verifier records in `runs/`, `LOG.md`, `DECISIONS.md`, and a read of both
codebases at their latest commits:
- **AdonisJS** `claude/adonis-tables` at **de69124**;
- **Elysia** `claude/elysia-change-tables` at **c26fa85**.

Both test suites were re-run during this assessment on throwaway databases, and both passed. Neither implementation was changed.

## Recommendation

**Choose Elysia on Bun, and carry its tables engine (not the todo app) into
v2-rewrite after a short hardening pass.**

On the decisive requirement, runtime tables with real database tables that
can then be changed safely, Elysia is the only stack with verified evidence:
- **Change 07 was accepted** after 5 checks (runs/07/elysia/VERIFY-5.md).
- **Change 08 is built** and its 13 first-check failures were fixed in a single round (runs/08/elysia/VERIFY-2.md). Change 08 covers:
  - renaming a label or a database name;
  - rehearsed type changes;
  - the trash;
  - the key column;
  - refusing saves made against an old design.
- **AdonisJS is still NOT YET on 07** after 8 checks (runs/07/adonis/VERIFY-8.md). Its open failures are all in the grid, and the worst writes a person's typing into a different record.

The grid's stale-data problem is in both stacks, but Elysia's grid is further along:
- its editors are already bound to the record;
- its remaining failures (N1–N4) are narrower, with root causes found in the code;
- it passes six of the verifier's eight stale-editor probes (failing only N3 and N4), while Adonis fails five cases of the same family (O–S).

Elysia is also faster to build on and was faster in every comparable change:
- full suite about 167 s vs 212 s;
- its API tests alone run in 10 s, in-process.

The case is not one-sided:
- **AdonisJS gives more out of the box:** auth, file storage (Drive), CSRF and a strong test runner. Its server has a cleaner reusable save path, which the v2 Needs fixing list wants.
- **Elysia's own selling point (one route schema drives validation, docs and typed calls) mostly doesn't apply to runtime tables.** Both stacks hand-built the engine.
- **The main risks with Elysia are ecosystem risks:**
  - one maintainer;
  - a breaking 2.0 in beta;
  - a recent critical advisory about schemas built from data;
  - Bun freshly rewritten in Rust under a single owner;
  - Bun runtime quirks seen in this build;
  - an OpenAPI plugin whose output needed repair.

  On ecosystem alone AdonisJS wins. These risks are manageable because the engine uses little of Elysia, but they're real (see Risks and Sensitivity).

Confidence: **moderate.** Elysia is the better base for the engine today. AdonisJS is the safer ecosystem. This is **not** a claim that AdonisJS can't do the job.

## Scores

Scale 1–5 (5 = best). The weight shows how much each dimension counts for
Featherbase. Dimension 4 is the deciding one.

| # | Dimension | Weight | AdonisJS | Elysia | Evidence |
|---|---|---|---|---|---|
| 1 | Correct first time | ×2 | **3** | **3.5** | 01–06: Adonis had fewer FAIL-level defects (6 vs 10; runs/02-05/*/VERIFY.md, runs/06/*/VERIFY.md). 07: both opened with 7 FAILs ([adonis](../phase-1-todo-tables/runs/07/adonis/VERIFY.md), [elysia](../phase-1-todo-tables/runs/07/elysia/VERIFY.md)). Elysia was accepted at round 5 ([VERIFY-5](../phase-1-todo-tables/runs/07/elysia/VERIFY-5.md)); Adonis is still open after 8 ([VERIFY-8](../phase-1-todo-tables/runs/07/adonis/VERIFY-8.md)). Caveat: Adonis rounds carried more probes, inherited from Elysia's findings |
| 2 | Speed and effort | ×1 | **3** | **4** | Time to first ready: 02–05 60 vs 99 min ([elysia §8](../phase-1-todo-tables/runs/02-05/elysia/VERIFY.md), [adonis §8](../phase-1-todo-tables/runs/02-05/adonis/VERIFY.md)); 06 38 vs 61 min; 07 78 vs 84 min. Builder commit time on 07 was the same (~3h54m to ACCEPT vs ~3h51m to an 8th NOT YET). Elysia 08 (a larger change) took 55 min to ready and 44 min for its fix round ([VERIFY-2 timeline](../phase-1-todo-tables/runs/08/elysia/VERIFY-2.md)) |
| 3 | Framework leverage | ×1 | **4** | **2.5** | Adonis uses VineJS, Lucid, @adonisjs/auth, Shield, Drive, Inertia, Tuyau and Japa nearly everywhere (FRAMEWORK-USAGE.md, adonis-tables). Elysia hand-rolled sessions (Better Auth rejected), repairs the plugin's OpenAPI output (`src/server/api-docs.ts`) and uses Drizzle only as a SQL template for runtime tables. For the engine itself, both hand-rolled DDL, the per-value checks, the grid and import (~12.5k lines each) |
| 4 | **Fit for a metadata engine** | **×3** | **3** | **4** | Both: one generic records route, DDL in transactions, a shared field-type registry, and per-table API docs generated on every request. Elysia **has built and verified schema changes at run time**: advisory lock per table, `schemaVersion` with 409 `design-changed`, rehearsal = the real change rolled back (`columns.ts:42-53`), trash, rename label vs database name, key column; 40k rows retyped under 8 writers with no 500s (VERIFY-2, earlier FAIL 4). Adonis has the 07 basics only, no metadata cache (3+ queries per request, N×3 for the doc, `catalog.ts:29-49`), and a retype that doesn't bump record versions (`designer.ts:691-699`) |
| 5 | API contract and typing | ×1 | **3** | **3.5** | Both documents are valid 3.1 and list a new table at once (runs/07/*/VERIFY.md "Use a new table through the API"). Adonis's is hand-built (`app/contract` 1,769 lines) and its filters were undocumented until fixed (07 FAIL 7). Elysia's comes from the plugin for static routes plus 337 lines of repair and per-table code, and the plugin once emitted invalid 3.1 (02–05 F1). Typed calls: Eden covers static routes; Tuyau needed `as never` for the list query. Neither types per-table values |
| 6 | What users see and feel | ×2 | **3** | **3** | Both have an accessible DOM grid (TanStack Virtual, ARIA); axe is clean apart from the noted contrast items. Adonis passed Elysia's 07 F2/F3/F7 first time. Elysia has the richer 08 surfaces (key-column dialog with "Show them in the grid", rehearsals). The owner's own walkthrough verdicts are **not recorded** (see What I could not verify) |
| 7 | Reliability | ×2 | **2** | **3** | Adonis open: O writes into another record, P a form becomes "Create record" and makes an empty record, Q overwrites another person, R silently drops saves, S eats the start of new-row typing ([VERIFY-8](../phase-1-todo-tables/runs/07/adonis/VERIFY-8.md)). Elysia open: N1 wrong link record, N3 an editor overwrites another person, N4 a late search reply wins, N7 SIGTERM under load gives 500s ([VERIFY-2](../phase-1-todo-tables/runs/08/elysia/VERIFY-2.md)). Bun's pool has stalled on bursts twice (08 FAIL 8, N7) |
| 8 | Developer experience | ×1 | **3** | **4** | Elysia: install 1.4 s, API suite 143 tests in **10 s** (no HTTP listener, Eden `treaty(app)`), full suite about **167 s** (VERIFY-2). Adonis: check 15 s, full `npm test` 299 in **212 s** (VERIFY-8); its functional suite can be run alone, but wasn't timed separately. Surprises on both sides. Adonis: body parser trims every string, `ace serve` ignores SIGTERM, stale Tuyau registry, IPv6-only. Bun: pool stalls, chunked-body hang, `DROP DATABASE … FORCE` retries |
| 9 | How well AI agents work with it | ×1 | **3** | **3** | Elysia has an official skill, a Bun docs MCP and llms.txt; AdonisJS has llms.txt only (D60). In practice neither was used much: Elysia's builder read the skill once and made 0 docs-MCP calls; Adonis's made 4 docs fetches. Both learned mostly from `node_modules` source (27 vs 22 reads). Idiom drift is lower in Adonis |
| 10 | Ecosystem and future | ×1 | **3.5** | **2** | Adonis: slow-moving majors, Node, bus factor 1–2. Elysia: bus factor 1, a breaking 2.0 in beta, 6 advisories in 10 months (one critical, on schemas built from data), Bun just rewritten in Rust. See [Ecosystem](#ecosystem-and-future) |
| | **Weighted total (out of 75)** | | **44.5** | **50** | |

**Sensitivity.** The weights are my judgement:
- **Ecosystem ×3:** the totals become 51.5 vs 54, still Elysia.
- **Ecosystem ×3 and reliability ×1:** 49.5 vs 51, still Elysia.
- **Ecosystem ×5:** AdonisJS edges ahead, 58.5 vs 58.

So the recommendation depends on valuing **demonstrated fit and progress on the hard part** over **framework maturity**. If the owner weighs long-term ecosystem risk above everything else, AdonisJS becomes the defensible choice. The engine would then have to be finished there: change 08 and the grid store, roughly what Elysia has already done.

## Correct first time and speed: detail

| Change | AdonisJS rounds → result | Elysia rounds → result |
|---|---|---|
| 01 (guided, effort medium) | 3 → ACCEPT (+2 spec follow-ups) | 4 → ACCEPT (incl. a post-accept test-quality round) |
| 02–05 (unsupervised, effort high) | 02–04 1, 05 2 → ACCEPT | 02, 05 1; 03, 04 2 → ACCEPT |
| 06 | 1 recorded NOT YET → accepted (re-check unrecorded) | 2 recorded NOT YET → accepted (re-check unrecorded) |
| 07 | **8, still NOT YET** (FAILs 7, 4, 4, 2, 2, 1, 2, 5) | **5 → ACCEPT** (FAILs 7, 3, 1, 3, 0) |
| 08 | not started | 2, NOT YET (FAILs 13, 6); not sent back, by the owner's choice (LOG.md) |

Defect classes, as distinct FAIL-level defects (01–08):

| Class | AdonisJS | Elysia |
|---|---|---|
| Silent value change (import, export, numbers, dates) | 11 | 12 |
| Editor writes the wrong value | 3 | 2 |
| Concurrency, conflict, stale data, lost saves | 8 | 7 |
| Keyboard, focus, contrast, target size | 5 | 7 |
| Error handling (500s, NUL) | 3 | 5 |
| API contract | 1 | 1 |
| Ops (stalls, shutdown) | 1 | 1 (+N7) |

The defect kinds are the same in both stacks: nearly every 07/08 FAIL sits in
hand-rolled engine code (the type registry, the grid, import/export), not in
framework code (verifiers' "Hand-rolled vs framework" sections). One pattern
differs. In 07, Adonis's fix rounds were quick (7–15 min) but often fixed only
the tested path, and the next probe found the neighbouring case:
- K → M → N;
- the J fix let a bare CR in, giving L;
- the O fix opened P–S.

Elysia's fix rounds were slower but tended to close a whole class:
- one round fixed all 13 08 FAILs;
- the editor-to-record binding closed every O-shaped probe (VERIFY-2 probes A, B, C, E, G, H).

## Code quality, as a base to continue from

**AdonisJS (de69124).**
- **Strengths:**
  - Clear modules: registry, catalog, designer, records, imports, contract.
  - Each file opens with a comment explaining why.
  - Good type safety: 0 `as unknown`, 5 `as never`, no `@ts-ignore`.
  - The best piece is the save path. `createRecord` / `updateRecord` (`app/tables/records.ts:470-596`) take an optional transaction, keep values that don't fit as flagged, check `version` and write history. The importer already calls them row by row in a savepoint.
- **Weak spots:**
  - **The grid's client state.** The selection is a row position (`grid.tsx:86`). The version sent is read from the live row at send time (`use_records.ts:143-148`). Writes go only to visible rows (`setCells`, `flush`'s `if (!row) return`). The form looks its record up in the grid's rows (`record_sheet.tsx:64-66`).
  - **Server gaps:** no metadata cache; `version` optional on PATCH; delete unversioned.
  - **Duplication:** the per-table schema is built twice (VineJS and JSON Schema); "parse, else match a link title" exists three times.
  - **A stale design note:** design.md promises per-table VineJS validators the code doesn't have.

**Elysia (c26fa85).**
- **Strengths:**
  - The server engine is the stronger design: schema-version checks, advisory locks, rehearsal by rollback, trash, key column, and constraint names that map database errors back to columns.
  - The grid binds editors to the record (`EditTarget`, `rowOfTarget`), and the form already sends the version it opened on (`RecordSheet.tsx:121-145`).
  - 0 `@ts-` suppressions.
- **Weak spots:**
  - **Three record-write paths:** records, import, and bulk fill/convert. The import fails a whole row instead of keeping its value flagged (`import.ts:136-146`), writes empty history for added rows, and takes no version on update.
  - **Large files:** `Grid.tsx` (1,090 lines, a dozen refs) and `routes.ts` (one 1,044-line chain) are big.
  - **Casts:** about 240 `as` casts, clustered on raw SQL rows.
  - **OpenAPI component names can collide** (`sales_x`+`y` vs `sales`+`x_y`).
  - **History is incomplete:** a retype or fill writes no per-record history.

**Verdict.** Both servers are good enough to build on. Elysia's has more of what Featherbase needs, and Adonis's has the tidier save path. Both grids need the same client-side redesign before they can be trusted; Elysia's is closer.

## How each would carry the v2 Import spec

The spec is `featherbase/v2-rewrite: openspec/changes/import-excel-or-csv`
(proposal, data-model, needs-fixing, values, import). It depends on the table
designer, the key and display columns, the trash, record versions and
comments, permissions and (later) automations.

| v2 need | AdonisJS today | Elysia today |
|---|---|---|
| **Needs fixing list:** rows held with original cells, problems, status, assignee, comments; fixed rows join "through the normal save" | Best seam: `createRecord(definition, write, userId, trx)` already accepts flagged values and a transaction, so a fixed row can call it unchanged | Pieces exist (`resolveWrite`, `requiredMissing`, version check, history) but they're private to `records.ts`, which opens its own transaction. Needs a `writeRecordInTx(tx, …, {expectedVersion})` extraction (~100–150 lines), and the importer must be moved onto it |
| **Held vs shown values** (held rounded as Excel does, 15 digits, ms; display from format; decimal places per column) | Shared registry with parse and format; D77/D78 behaviour verified (VERIFY-8 E–J). No decimal-places setting yet | Same shape: shared registry, exact-JSON parser, D77/D78 verified (07 VERIFY-5). No decimal-places setting yet |
| **History kept forever, original file kept** | Drive is already configured for uploads (`config/drive.ts`); `import_sessions` table exists | No file storage yet (Bun's built-in S3 or file API would do); history rows exist |
| **Undo an import** (new table to the trash; added rows removed) | No trash yet | **Trash built and verified** (08: remove, restore, delete forever, hourly clear) |
| **Key column as the default match** | Not built | **Built** (D81; VERIFY-2 "Import defaults to it: PASS") |
| **Normal save path with versions; table changed since the preview** | Version checks exist but are optional; no design version | `schemaVersion` plus 409 `design-changed` already refuses writes against an old design. That is exactly "checked again at import if the table changed after the preview" |
| **Permissions** (who can import, fix, undo) | None (no authorization model; Bouncer is available but unused) | None |
| **Large files, interrupted imports** | One run at a time (`FOR UPDATE NOWAIT`); dry run = real run rolled back | Table and rows in one transaction; 50k rows in 1.5 s (07 VERIFY-5) |

**Net.** Elysia already has the prerequisites the import spec depends on:
- the trash;
- the key column;
- design versions;
- schema changes.

AdonisJS has the better save seam and file storage. The prerequisites are the bigger job: they are change 08 itself, which took Elysia two rounds and a day. Extracting one save function is small. Elysia carries v2 more cheaply.

## The shared grid stale-data class: easier in one stack?

The cause is the same in both, and it isn't a framework problem. It is React
client state in a hand-rolled grid. Both grids lack a record store that keeps, per
record, the server snapshot, the pending local edits and the version each edit
started from. Neither framework helps: Inertia isn't involved in the reloads,
and Eden or Tuyau only make the HTTP call.

- **Elysia is closer.** Editors and undo are keyed by record id. The form keeps its base version. The remaining faults have small, located fixes, about 2 days in total for N1–N6:
  - **N3:** capture `baseVersion` and `baseCell` when the editor opens (`Grid.tsx:186-189`, `:306`, `:432`).
  - **N4:** add a generation counter to `loadFrom` (`TablePage.tsx:88-104`).
  - **N1:** tag picker results with their search text (`cells.tsx:168-176`, `:358-369`).
  - **N2:** carry the id in the grid's own copy.

  A proper record store is 3–5 days.
- **AdonisJS is further away.** The selection itself is positional, writes are tied to visible rows, and the form depends on the grid's rows. Fixing O–S means rewriting `use_records.ts` and the grid's selection model: 2–4 days by the code reader's estimate, and more failures to clear.

Either way, do it once, properly: a keyed record store (or TanStack Query with
per-record cache entries), selection anchored to (record id, column), base
versions captured at edit start, cancellable keyed loads, and `version` made
required on the server. Add browser tests that inject delayed and out-of-order replies.

## Risks of choosing Elysia, and how to manage them

| Risk | Management |
|---|---|
| **Elysia 2.0 is coming** with broad breaking changes (hooks, errors, TypeBox 1.x, AOT only) | Stay on 1.4.x until 2.0 is stable and the codemod has been tried on a branch. The engine uses few Elysia features (one generic route set, a few hooks, `t` for envelopes), so the migration surface is small. Check that parametric routes behave the same under AOT |
| **Security advisories on schemas built from data** (critical RCE, fixed in 1.4.30) | Never build TypeBox (or VineJS) schemas from table or column names. Validate values through the registry, as today. Whitelist names (`[a-z_][a-z0-9_]*`) at the designer. Subscribe to Elysia and Bun advisories, and keep `bun.lock` updates prompt |
| **Small maintainer base** for Elysia (see Ecosystem) | Keep the engine framework-light. Today it already lives in plain TypeScript modules (`meta`, `ddl`, `columns`, `records`, the shared registry) behind one generic route set, so a move to Hono or Fastify would touch routes and hooks, not the engine. Pin versions; upgrade deliberately |
| **Bun runtime maturity:**<br>• the pool stalls on query bursts (08 FAIL 8, N7)<br>• large chunked bodies hang (411 workaround)<br>• SIGTERM drains badly<br>• the build runs on Bun 1.3.9, while 1.4 is a fresh Rust rewrite<br>• `Bun.SQL` has open jsonb bugs ([bun#28819](https://github.com/oven-sh/bun/issues/28819)) | Bound the pool; drain in-flight requests on shutdown; add a burst and shutdown test to CI. Move to Bun 1.4 only after the suite passes on it. Keep a Node fallback viable: Elysia 2 runs on Node, Drizzle has a `postgres`/`pg` driver, and only `Bun.sql`/`Bun.password` would need swapping |
| **Drizzle doesn't do runtime tables** | Already the case: runtime SQL goes through `sql`/`sql.identifier`. If that grows unwieldy, Kysely (`Kysely<any>`, runtime schema builder) fits beside Drizzle |
| **The OpenAPI plugin emits invalid 3.1;** per-table docs are hand-made and not tied to response validation | Keep the validator tests (hyperjump plus readme-parser) as a hard gate. Generate per-table schemas from the same registry function the server validates with. Fix the component-name collision |
| **Fewer batteries:** no first-party auth library fits (sessions hand-rolled), no file storage, no jobs or mail | Decide each one explicitly in v2 design.md before the change needs it (Bun S3 for originals; a job runner when automations arrive) |
| **Three write paths** drift apart (the import already behaves differently) | First v2 task: one `writeRecordInTx` used by grid, form, import, Needs fixing and bulk fills, with history and versions |
| **The stale-data class reappears in new screens** (Needs fixing is a grid too) | Build the record store once and reuse it for every grid-like screen |
| **Process discipline:** the builder migrated the real DB from uncommitted work and the dev DB by mistake (VERIFY-2) | Keep the evaluation's harness rules (separate DBs, verify from a fresh clone) in v2 |

## Continue the existing code, or start fresh on v2-rewrite?

**Carry the engine forward; don't carry the app.** Concretely:
1. **Finish Elysia 08 first** (N1–N7, about 2–3 days), so what moves is verified. The owner has paused builder work until the spec is final (LOG.md). That's fine: the fixes are spec-neutral.
2. **Seed v2-rewrite with a curated import**, not a squash of the whole branch. Take the tables engine (server `tables/*`, the shared field-type registry, exact-JSON, migrations 0005–0007), the grid and form, and the test harness (throwaway DBs, delay hooks). Leave out todos, projects, stars and the change-01–06 product, which v2 doesn't specify. Link each moved piece to its verification record, as D83 asks.
3. **Write the specs v2's import depends on before building import:** the designer, key and display columns, trash, record versions, comments and permissions. Then the code being carried in has scenarios to trace against.
4. **First build tasks:** the single write path and the grid record store (above), then the import change.

Starting from a blank Elysia project would throw away about 13k lines that took five verify rounds to get right, including the hardest-won part (value fidelity in import and export). Continuing on the whole branch would drag a todo app into a platform repo.

## Ecosystem and future

Desk research on 2026-10-01. GitHub figures come from `gh api`, and npm figures are for the week of 09-23 to 09-29.

| | AdonisJS 7 | Elysia + Bun + Drizzle |
|---|---|---|
| **Releases** | v7.0 2026-02-25, "minimal breaking changes" ([v7 post](https://adonisjs.com/blog/v7-feature-complete-update)). Core 7.5.2, about monthly. A Lucid rewrite is a stated focus ([funding.json](https://github.com/adonisjs/core/blob/main/funding.json)), so expect an ORM major | Elysia 1.4.30 is stable. **2.0 is in beta** (2.0.0-beta.19) with broad breaking changes: hook names, error handling, TypeBox 1.x, AOT only; a codemod covers about 95% ([2.0 post](https://elysiajs.com/blog/elysia-20)). Breaking changes have also shipped in minors and patches ([CHANGELOG](https://github.com/elysiajs/elysia/blob/main/CHANGELOG.md)). Drizzle is still 0.45 with 1.0 at RC |
| **Who maintains it** | Harminder Virk full-time, plus a small core team ([FAQ](https://docs.adonisjs.com/faqs), [team](https://adonisjs.com/team)). He wrote about 75% of core commits in 12 months. Bus factor 1–2, but 10 years of continuity | Elysia: SaltyAom is the **only org member** and wrote about 67% of commits. Bus factor 1. Sponsors include Jarred Sumner. **Bun joined Anthropic** on 2025-12-02 and stays MIT ([Bun blog](https://bun.com/blog/bun-joins-anthropic)). RedMonk reports a thinner original team and a heavy bot-commit share ([RedMonk](https://redmonk.com/sogrady/2026/06/04/bun-two-lessons/)). **Bun 1.4 (Aug 2026) is a Zig→Rust rewrite** and has had fresh regressions, one of which broke Elysia builds ([bun#41351](https://github.com/oven-sh/bun/issues/41351)). Drizzle's team joined PlanetScale ([post](https://planetscale.com/blog/drizzle-joins-planetscale)) |
| **Reach** | `@adonisjs/core` 19.1k stars, about 202k downloads a week; Lucid about 174k a week. The FAQ itself warns hiring is harder | `elysia` 19.2k stars, about 1.36M a week; Bun 96k stars; Drizzle about 29.5M a week. State of JS 2025 puts Elysia in the top 3 for satisfaction ([SoJS](https://2025.stateofjs.com/en-US/libraries/back-end-frameworks/)) |
| **Security, 2026** | Several bodyparser/multipart advisories, fixed ([advisories](https://github.com/adonisjs/core/security/advisories)) | Six Elysia advisories in 10 months. One is **critical and matches this platform's pattern: code execution via schemas built from database or user data**, fixed in 1.4.30 ([GHSA-gmm9-qwx3-2m3h](https://github.com/elysiajs/elysia/security/advisories/GHSA-gmm9-qwx3-2m3h)). The implementation resolves to 1.4.30 and builds no TypeBox schemas from metadata, so it is not exposed today |
| **OpenAPI** | No first-party generator. Community options are decorator-based or stale (`@foadonis/openapi`, `adonis-autoswagger`) | The plugin's 3.1 output arrived in 1.4.16 and still has open validity bugs (#357, #308, #178) ([issues](https://github.com/elysiajs/elysia-openapi/issues)) |
| **Agent tooling** | llms.txt and llms-full.txt; no official MCP or skills | Elysia: llms.txt plus an official skill (untouched since Jan 2026, [elysiajs/skills](https://github.com/elysiajs/skills)). Bun: llms.txt plus an official docs MCP |
| **Runtime schemas** | The Lucid schema builder is documented only for migrations; runtime DDL means Knex or raw SQL | Drizzle has no runtime-table support (issues [#423](https://github.com/drizzle-team/drizzle-orm/issues/423) and [#5696](https://github.com/drizzle-team/drizzle-orm/issues/5696) are open); its `sql` template or Kysely is needed |
| **Deployment** | Docker, VPS, Railway, Render, Fly; not serverless | Docker, Railway (first-party Bun guide), Vercel Bun runtime (beta). Elysia 2 also runs on Node via srvx, which lowers lock-in to Bun |

**Signal from the products that do this already:** NocoDB, Directus and Teable all use Knex for runtime tables, on Express or NestJS; Baserow uses Django. None uses Bun, Elysia or Drizzle ([NocoDB](https://github.com/nocodb/nocodb), [Directus](https://github.com/directus/directus), [Teable](https://github.com/teableio/teable)). Both of our builds independently ended at the same shape: raw SQL DDL plus a generic route. So the framework matters less to the engine than its marketing suggests.

**For both stacks:** VineJS's compiler appears to embed field names into generated code. That is unverified, but Adonis builds VineJS objects from column metadata at run time (`app/tables/contract.ts:51`). So whichever stack wins, whitelist column and table names strictly before they reach any schema compiler. Excel parsing relies on SheetJS from its CDN (the npm `xlsx` package is frozen at 0.18.5, and `exceljs` is unmaintained) in either stack.

**Verdict:** AdonisJS is the steadier ecosystem bet: Node, a slow-moving major and a long track record. Elysia is the riskier one: bus factor 1, a 2.0 rewrite, recent critical advisories, and Bun fresh from a rewrite under a single owner.

## What I could not verify

- **The owner's hands-on walkthrough** (review/07-walkthrough.md) has no recorded verdicts. The review board holds two sample notes. Dimension 6 rests on the verifier records only.
- **AdonisJS on change 08.** It never reached it, so its schema-change fit is inferred from the code (`designer.ts` retype, Lucid transactions), not shown.
- **Builder tokens and tool time for 06–08.** These were sub-agents with no timing recorded; speed rests on commit times. Effort levels differed between phases (01 medium, 02–05 high, 06+ unrecorded).
- **Unrecorded acceptance re-checks.** The 06 acceptances of both stacks have no re-check file.
- **Unequal probe load.** Adonis 07 started 42 minutes after Elysia and inherited Elysia's probes, so its rounds were harder. This narrows, but doesn't erase, the 5-vs-8+ gap.
- **The fix estimates** (days) come from code reading, not from doing the work.
- **Agent tooling** comparisons are unequal: sub-agents had no MCP servers (D61), so Elysia's docs MCP was never reachable in 06–08.
- **Production behaviour** (deploy, memory over days, real network latency) was out of scope (D64).
- **Test re-runs.** Both suites were re-run once by this assessment's readers: Adonis 299/299 in 216 s, Elysia 143 API in 10.2 s and 163 browser in 2.7 min. They were not stress-tested beyond what the verifiers did.
