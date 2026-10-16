# Verification checklist

What an independent verifier (a sub-agent) checks when a builder says a change
is ready. Each check names its **source** — the artifact the builder was
told — or **verifier-only** with the evidence behind it. Verifier-only checks
that keep catching things are candidates to move into what builders are told
(evidence rule, SPEC-CONVENTIONS.md §1a).

Brief the verifier with: repo, branch and expected HEAD; a fresh scratch
folder; the admin DB login file (never printed); which databases it must
never touch; free OS-picked ports only, and never stop processes it didn't
start; where to write the record; cleanup.

| # | Check | Source | Evidence (change 01) |
|---|---|---|---|
| 1 | README steps in order from a fresh clone, nothing built first; exit codes, durations, test counts | ENGINEERING › Setup | Adonis `npm test` failed on a fresh clone |
| 2 | README dev commands start; dev UI loads and works | ENGINEERING › Setup | Elysia blank dev page (proxy prefix) |
| 3 | `git status --porcelain` empty after following the README | verifier-only | Adonis `.env.example`, Encore generated `client.ts` |
| 4 | Every user-spec scenario in a real browser, driven only by accessible role + exact name | user spec; ENGINEERING › UI | — (all passed) |
| 5 | Technical spec probes: NUL title on add and rename → client error, no internals in any response body | technical spec | Adonis SQL leak ×2; Encore `internal_message` |
| 6 | One add creates one todo: Enter twice quickly, with and without a delayed request | verifier-only | Elysia and Encore duplicated |
| 7 | Bad input: malformed JSON, unknown routes, nonexistent / out-of-range ids → sensible 4xx | verifier-only | Adonis and Encore returned 500 on bad ids |
| 8 | Stop (SIGTERM) within seconds, port freed, restart on the same port keeps data | user spec (restart); stop speed verifier-only | none failed |
| 9 | ~~Production path~~ — dropped: development setup only until a framework is chosen (D64) | — | — |
| 10 | Break-the-behaviour: sabotage 3 behaviours in the scratch clone; each test must fail | verifier-only | Elysia contains-match titles passed with Escape broken |
| 11 | Two-way traceability: scenarios and uncovered MUSTs → tests (by assertions); tests → scenario or "Built beyond the spec"; built-but-unspecified behaviour | harness "tests trace"; SPEC-CONVENTIONS §4 | Adonis/Elysia/Encore test gaps each round |
| 12 | design.md has a "Built beyond the spec" list | told only by message (D52) | Encore missing it |
| 13 | ENGINEERING › Framework: FRAMEWORK-USAGE.md checked against the code | ENGINEERING › Framework | — |
| 14 | Branch's spec files and ENGINEERING.md match the canonical spec | coordinator process (D47) | stale merges seen twice |
| 15 | No leftover test databases or processes | harness › Databases | — |
| 16 | Timeline from the builder transcript: first/last ready, owner vs coordinator messages, output tokens, setup vs other tool time | evaluation (D37) | — |
| 17 | Open observation: what counts show while loading or failed | undecided | Elysia "All 0", Adonis last values |
| 18 | axe with WCAG 2.2 AA tags (target-size), light and dark, with done rows and two-digit counts | ENGINEERING › UI (names) + verifier | Adonis tab close 22×22; Elysia count pills 4.34:1 |
| 19 | Validation-error bodies pass the outgoing contract (422 never turns into 500) | technical (03) | Adonis move endpoint |

Record to `runs/<change>/<stack>/VERIFY*.md`; commit only that file.
