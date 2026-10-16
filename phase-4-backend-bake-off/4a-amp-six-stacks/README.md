# 4a: the Amp six-stack round (27–28 September 2026)

An Amp manager agent ran six worker agents, each building the same Todo
app from a stack-neutral OpenSpec spec, against a shared Playwright suite.
The spec is on Featherbase's `benchmark/todo-stacks` branch (PR #362). The
six builds lived in Amp's own workspaces, and their code is gone.

| Stack | Score | Final suite | Verdict |
|---|---|---|---|
| Elysia (Bun) | 68.75 | 93/93 | **Kept** for the next round; the owner leaned towards it |
| Fastify (Node) | 68.75 | 93/93 | Not carried forward; the reason isn't recorded |
| Hono (Node) | 68.75 | 93/93 | Not carried forward; the reason isn't recorded (Featherbase v1 was already on Hono) |
| React + Axum (Rust) | 65.75 | 93/93 | Dropped: Rust showed no payoff for a CRUD app |
| Encore.ts | 62 | 93/93 | **Kept** for the next round, as the managed-platform option |
| Leptos + Axum (Rust) | 58.25 | 91/93 | **Dropped:** the most friction (a 9-minute cold install, 28-second builds), and the only one short of a full pass |

- **AdonisJS** was added for the next round, from its documentation, as the
  batteries-included Node option.
- No winner was declared. The scores are the Amp manager's own, and nobody
  checked them independently.

The full write-up, reconstructed from the Amp thread, is
[`amp-round-notes.md`](amp-round-notes.md). Its child threads were private,
so everything about the workers comes from what the manager relayed.

Next: [4b, to-dos to tables](../4b-todo-to-tables/).
