# Phase 4: the backend bake-off (27 September to 16 October 2026)

With React settled, the open question was the backend for the Featherbase
rewrite. AI agents built the same thing on several backends, and other
agents checked every result independently from a fresh clone. Phase 4 ran
in four steps:

| Step | When | What was built | Result |
|---|---|---|---|
| [4a: the Amp round](4a-amp-six-stacks/) | 27–28 Sep | One Todo app on six stacks, run by an Amp manager agent | Elysia and Encore carried forward; AdonisJS added from its docs. No independent checks. |
| [4b: to-dos to tables](4b-todo-to-tables/) | 28 Sep – 1 Oct | One product on AdonisJS, Elysia and Encore, change by change, up to runtime tables with a grid | Encore stopped after change 06. Elysia got furthest. |
| [4c: the paper assessment](4c-assessment/) | 1 Oct | A scored comparison of Elysia and AdonisJS, and Rust on paper | Elysia recommended, then questioned the same day. The owner chose to settle it by building. |
| [4d: the v2 Import bake-off](4d-v2-import/) | 2–16 Oct | One hard feature, Import from Excel or CSV, from scratch on Elysia, AdonisJS, Loco and Django | All four accepted. Elysia recommended; Elysia, AdonisJS and Django go to a grid tie-break; Loco dropped. |

## The working record

[`coordination/`](coordination/) is the coordinating agent's record for the
whole phase, kept as it was written:

- `DECISIONS.md`: every decision, D1 onward, with its date, who decided and
  why;
- `LOG.md`: the raw, timestamped log;
- `STATE.md`: the handoff snapshot of 29 September;
- the checklists, spec conventions, prompt templates, drafts, review
  material and research briefs.

The decisions specific to the Import spec (V1 onward) are in
[`4d-v2-import/decisions/`](4d-v2-import/decisions/).

## How the work was checked

- **One spec for every stack.** OpenSpec changes with plain, user-facing
  scenarios. Tests are named after the scenarios they prove.
- **Independent verification from a fresh clone.** A separate agent clones
  the build, follows its README, walks every scenario, probes races and
  crashes, and breaks the code on purpose to see the tests catch it.
- **A report is a claim, not evidence.** Nothing was accepted until the
  coordinator ran the build's own commands itself.
