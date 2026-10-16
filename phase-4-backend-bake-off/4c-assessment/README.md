# 4c: the paper assessment (1 October 2026)

Between 4b and 4d the coordinating agent wrote a paper assessment
of the two stacks still running, AdonisJS and Elysia. It is
[`stack-assessment.md`](stack-assessment.md), as committed on 1 October.

## What it said

- It scored ten dimensions with evidence from the 4b reports and a
  read of both codebases. Elysia came out ahead, 50 to 44.5 out of 75, with
  moderate confidence.
- The deciding dimension was fit for a metadata engine. Elysia had built
  and verified schema changes at run time; AdonisJS was still failing
  change 07.
- On ecosystem alone AdonisJS won: Node, slow-moving majors and a long
  track record, against Elysia's single maintainer, a breaking 2.0 in beta
  and a Bun runtime fresh from a rewrite.

The links in the file point into [`../4b-todo-to-tables/runs/`](../4b-todo-to-tables/runs/).
They were adjusted from the original `../runs/` so they work in this
repository. The `runs/`, `LOG.md` and `DECISIONS.md` it names as evidence
are now in `../4b-todo-to-tables/runs/` and `../coordination/`.
Commit ids in it refer to unaccepted branches that are not included here.

## What happened next

The same day, the owner asked for a second look, and four research agents
ran in parallel: Rust options, Elysia 2.0 beta, Bun under its new owner,
and an independent reviewer of the assessment. Their reports were not
saved as files; this summary comes from the coordinating session's
transcript.

- The reviewer showed that much of the round-count gap was timing.
  Elysia's change 07 had been accepted before the probes that AdonisJS
  was failing existed; when those probes reached Elysia, it had the same
  bugs. Both stacks' agents made the same kinds of mistakes, nearly all in
  hand-built code.
- With that, the coordinator changed its recommendation to AdonisJS,
  because it ships the corporate primitives (auth, files, CSRF, testing)
  first-party, and suggested a fresh v2 build from the specs.
- Elysia 2.0 beta was ruled out for a fresh build: no release date, and
  its docs and agent material still taught 1.x.
- The owner chose to settle it by building rather than by judgement. That
  is [4d](../4d-v2-import/): both stacks build the same v2 Import change from scratch
  (D84), and Loco was added two days later (D87).

## Rust, on paper only

The research covered Loco, Axum with sqlx, and SeaORM for runtime tables,
plus Leptos and Dioxus as possible Rust front ends. Its verdict was "not
now for the core":

- the hard parts (runtime DDL, the field-type registry, runtime OpenAPI and
  the grid) are hand-built in any language, and Loco's generators assume
  tables known at build time;
- benchmark evidence on agents writing Rust was mixed: good at fixing
  existing code, weaker at writing new code from scratch;
- scale was not a reason, since every candidate is far above Featherbase's
  plausible load.

Leptos, Dioxus and Axum were never built. A search of the session
transcripts found only mentions. Loco was built later, in 4d. The
owner had also tried Loco and one or two other Rust frameworks informally
before the evaluation; nothing of that attempt survives.
