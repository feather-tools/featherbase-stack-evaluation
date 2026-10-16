# Phase 3: Postgres and Featherbase v1 (June to July 2026)

Phase 3 moved to Postgres, ported the testing library to it, and built the
first Featherbase. Nothing of it is copied here; the work lives in the
owner's public GitHub repositories.

## The move to Postgres

After talking to users, the owner left Convex for **Postgres**, because more
people already knew and used it. The no-mock testing library came with
him:

| Created | Repository | What it is |
|---|---|---|
| 17 Jul 2026 | [feather-testing-postgres](https://github.com/siraj-samsudeen/feather-testing-postgres) | Phoenix-style SQL Sandbox testing for React and Postgres stacks: every test runs in a transaction that is rolled back, with in-process server fixtures and full-stack component tests. The sibling of feather-testing-convex. |

## Featherbase v1

| Created | Repository | What it is |
|---|---|---|
| 8 Jul 2026 | [featherbase](https://github.com/siraj-samsudeen/featherbase) | A metadata-driven app platform in the spirit of Frappe, on **React, Hono and Postgres**, tested with feather-testing-postgres against a real database |

- **How the stack was chosen.** The owner let an agent choose, with one
  rule: it had to be JavaScript. It chose Hono.
- **How it was built.** He focused on the spec and on what the app did, not
  on reviewing the code.

## Why it is being rewritten

Once the owner used v1 for real needs, he found many bugs, and it became
"too difficult to modify and too difficult … to understand"
([`../HISTORY.md`](../HISTORY.md)). So Featherbase is being redone
properly, on a stack chosen on purpose. Choosing that stack is
[phase 4](../phase-4-backend-bake-off/).

Around this time the owner also gave the same task, informally, to Loco and
one or two other Rust frameworks. "They didn't do a good job." Nothing of
that attempt survives.
