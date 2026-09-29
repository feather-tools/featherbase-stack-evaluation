# Spec conventions

A reusable standard for writing, building and verifying product specs with
OpenSpec, proved on the three-stack Todo evaluation. It is amended as the
evaluation teaches us; each amendment is dated in the log at the end.

## 1. Three layers

| Layer | Holds | Checked by |
|---|---|---|
| **User capabilities** (`openspec/changes/<change>/specs/<feature>/`) | What a person can do, feature by feature | Tests named after scenarios |
| **Cross-cutting capabilities** (same OpenSpec mechanism, from the catalog below) | Observable conventions every feature shares: UI, security, data safety, operations… | Tests named after scenarios |
| **ENGINEERING.md** | Code-level rules no outside test can prove: framework first, migration tool, lockfiles, credentials out of source, reproducible commands | Code review; the audit reports them as "checked by review" |

Rule of thumb: if someone outside the code (a user, an API client, an
operator) can observe it, it is a spec requirement. If you can only see it by
reading the code, it goes in ENGINEERING.md.

Visual style (colours, spacing) is not specified as requirements; if
sameness matters, use a shared design-token file instead.

## 1a. The evidence rule

A line belongs in a spec, a cross-cutting capability or a guideline only if
an agent broke it, misread it or flagged it as missing, or it proved useful
in practice. Each such line cites its incident (in the guideline itself, or
in the spec changelog). No speculative rules. Rules that can only be seen by
reading code are review items, not spec requirements.

## 2. Capability catalog

Create a capability only when its first evidenced requirement appears. Keep the
catalog so omissions are conscious.

| Capability | Covers (observable only) | Typically first needed |
|---|---|---|
| `ui` | Accessible names, empty/loading/error states, basic keyboard, which polish is in or out | First UI change |
| `data-safety` | Saved means stored; startup never resets; upgrades keep data; backup and restore | First persisted change |
| `security` | Errors never leak internals; input cannot inject; auth, sessions, sign-in on the API | First change (auth when users arrive) |
| `operations` | Starts from documented commands; stops cleanly; restarts safely; config from environment; health/readiness | First runnable change |
| `api` | JSON conventions, error shape, not-found vs invalid, published contract, validation | When the API becomes a contract |
| `reliability` | Conflicting edits, lost replies, retry without duplicates, outages | When concurrency or failure handling arrives |
| `accessibility` | Screen-reader naming, focus, zoom, contrast, small screens | When usability is addressed |
| `performance` | Response times, large data sets | Only when a target exists |

Why these boundaries: each capability maps to its own way of testing
(accessibility → keyboard and screen-reader tooling; reliability → fault
injection; data-safety → restart and upgrade runs). Split a capability when
part of it starts needing a different kind of test; merge two when their
tests are always the same.

## 3. Writing style

- Plain user language, brief. One sentence per requirement carrying one MUST
  (keeps `openspec validate --strict` passing without machine wording).
- Scenarios of one or two lines, concrete values ("Buy milk").
- No implementation words in user capabilities (routes, tables, frameworks).
- No requirement that only restates what other scenarios already prove.
- Technical detail belongs in the change's design.md, agreed in discussion.

## 4. Traceability

- Every scenario, and every MUST no scenario covers, has at least one test
  named after it. Every test names the scenario it proves.
- Extras (behaviour built beyond the spec) are kept, not removed. Each is
  classified: belongs to a later change ("built early"), or polish, or
  adopted into the current spec. Only behaviour that contradicts the spec is
  a defect. Agents raise extras in the design discussion rather than just
  building them.
- Every verification runs a two-way audit: spec → tests, tests → spec, and
  implemented-but-unspecified.

## 5. Lifecycle of a change

1. **Propose** — plain proposal and spec; cross-cutting requirements added
   where the change first needs them.
2. **Discuss** — the builder walks the owner through the design (framework
   facilities, anything hand-rolled, trade-offs); agreed design goes into
   design.md.
3. **Edit the spec** — the builder proposes wording; the owner agrees; the
   agreed edit is logged and carried to the shared spec. Every rewrite is
   diffed against the previous version so nothing is dropped silently.
4. **Build with tests** named after scenarios.
5. **Verify independently** — fresh clone, documented commands, every
   scenario exercised, two-way traceability audit.
6. **Archive** — once accepted, the change is archived so `openspec/specs/`
   holds the current truth.

## 6. Review cadence

At the end of every round (a change accepted across the stacks in play):
- Revisit the catalog: does any requirement sit awkwardly? Split, merge or
  add capabilities as needed.
- Revisit these conventions: amend anything the round contradicted.
- Record the outcome below, even if it is "no change".

## 7. Amendment log

- 2026-09-29 — First version, from change 01 on AdonisJS (two runs) and the
  owner's decisions D32–D52 (see DECISIONS.md).
- 2026-09-29 — Change 01 gains `ui`, `data-safety`, `security`, `operations`
  (S11). Two candidate requirements deferred to `reliability` / `ui` in later
  changes: keep typed text on failure; tell me when the database is unreachable.
- 2026-09-29 — Don't write requirements that restate what other scenarios
  already prove (dropped "extras don't change what's specified", S12).
- 2026-09-29 — `data-safety` removed from change 01 (S13): nothing there beyond
  "Keep my todos". A cross-cutting capability must add something the user
  specs don't already prove.
- 2026-09-29 — Evidence rule added (§1a). `operations` removed from change 01;
  ENGINEERING's change-01 section cut to two evidenced rules (S15).
