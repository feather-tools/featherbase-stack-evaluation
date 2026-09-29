# Spec conventions

A reusable standard for writing, building and verifying product specs with
OpenSpec, proved on the three-stack Todo evaluation. It is amended as the
evaluation teaches us; each amendment is dated in the log at the end.

## 1. Where a rule goes

| Layer | Holds | Checked by |
|---|---|---|
| **User spec** (`openspec/…/specs/<feature>/`) | What a person can do, feature by feature | Tests named after scenarios |
| **Technical spec** (`openspec/…/specs/technical/`) | Technical behaviour users feel but wouldn't ask for | Tests named after scenarios |
| **ENGINEERING.md**, in sections | Everything else that must hold: framework use, UI test conventions, setup, … | A reviewer, section by section |

A rule goes in the **technical spec** only if all three hold:
1. **Evidence** — an agent got it wrong or flagged it.
2. **Testable from outside** — a request, a browser, a restart can prove it.
3. **Users feel it** — even though they wouldn't think to ask for it.

Failing any of the three, it is an ENGINEERING.md review item.

History: cross-cutting rules were first tried as several OpenSpec
capabilities (`ui`, `security`, `data-safety`, `operations`) and withdrawn —
they restated the user spec or weren't testable from outside (S11–S16). One
`technical` capability with the three-part test replaced them (S17).

Visual style (colours, spacing) is not specified; if sameness matters, use a
shared design-token file instead.

## 1a. The evidence rule

A line belongs in a spec, a cross-cutting capability or a guideline only if
an agent broke it, misread it or flagged it as missing, or it proved useful
in practice. Each such line cites its incident (in the guideline itself, or
in the spec changelog). No speculative rules. Rules that can only be seen by
reading code are review items, not spec requirements.

## 2. Section catalog (ENGINEERING.md)

Add a section only when its first evidenced rule appears. Keep the catalog so
omissions are conscious.

| Section | Covers | Typically first needed |
|---|---|---|
| Framework | Use framework facilities first; FRAMEWORK-USAGE.md | First change |
| Security | Errors hide internals; input handling; later auth and sessions | First change (auth when users arrive) |
| UI | Accessible names; shared interaction conventions | First UI change |
| Setup | README works from a fresh checkout; reproducible commands | First runnable change |
| Data | Upgrades keep data; backups; startup never resets | First schema change on populated data |
| API | JSON conventions, error shape, published contract, validation | When the API becomes a contract |
| Reliability | Conflicts, lost replies, retries, outages | When concurrency or failure handling arrives |
| Accessibility | Screen readers, focus, zoom, contrast, small screens | When usability is addressed |
| Performance | Response times, large data | Only when a target exists |

Split a section when a reviewer needs different expertise for part of it;
merge two when they are always reviewed together.

## 3. Writing style

- Plain user language, brief. One sentence per requirement carrying one MUST
  (keeps `openspec validate --strict` passing without machine wording).
- Scenarios of one or two lines, concrete values ("Buy milk").
- No implementation words in user capabilities (routes, tables, frameworks).
- No requirement that only restates what other scenarios already prove.
- Technical detail belongs in the change's design.md, agreed in discussion.
- Each proposal carries a short **Data** block (every new or changed field with
  its constraints, in one place) and **Rules at a glance** (3–6 lines). Borrowed
  from the framework-ai-test-2026 prompt; answers the questions builders
  otherwise log as spec gaps (password length, email case, what counts as a
  character).

## 4. Traceability

- Every scenario, and every MUST no scenario covers, has at least one test
  named after it. ENGINEERING.md rules are checked by review, and probed by the
  verifier where they can be. Every test names the scenario it proves.
- Extras (behaviour built beyond the spec) are kept, not removed. Each is
  classified: belongs to a later change ("built early"), or polish, or
  adopted into the current spec. Only behaviour that contradicts the spec is
  a defect. Agents raise extras in the design discussion rather than just
  building them.
- Every verification runs a two-way audit: spec → tests, tests → spec, and
  implemented-but-unspecified.

## 5. Lifecycle of a change

1. **Propose** — plain proposal and user spec; ENGINEERING.md sections added
   or amended where the change's evidence calls for it.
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
- 2026-09-29 — Cross-cutting capabilities withdrawn from OpenSpec (S16): two
  layers only; the catalog now lists ENGINEERING.md sections reviewed one by one.
- 2026-09-29 — `technical` spec capability with the three-part test (S17).
  Change 01: "Errors don't reveal internals" moved there from ENGINEERING.
- 2026-09-29 — Data block and Rules at a glance per proposal (D65).
