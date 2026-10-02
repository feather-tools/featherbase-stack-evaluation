# Coordinator log

## 2026-09-28 — harness build

- Clones created (single commit a32c359, no remote, sparse: 02–05 hidden).
- Postgres logins todo_adonis / todo_encore / todo_elysia, retained DBs, CREATEDB.
- Change-01 suite written and validated (validation/README.md): 13/13 clean,
  11/11 injected faults caught; two suite defects fixed pre-launch.
- Per-stack harness folders rendered; suites identical; no cross-stack mentions.
- Docker pulls hung (credential helper → Keychain prompt). Fixed with an
  anonymous client config for everyone (D30). Encore verified without login.
- **BLOCKED before launch:** the Claude Code CLI is signed out ("OAuth session
  expired and could not be refreshed"). Also, CLI 2.1.251 rejects the full id
  `claude-opus-5-5`; launch.sh uses the `opus` alias and its preflight refuses
  to launch unless the alias resolves to Opus 5.5.
  No worker has been assigned; no timing clock has started.

## 2026-09-28T09:37:03Z — Adonis 01 chip offered (task_e591aee1)

Assignment time = when the owner starts the chip (session creation time).

## 2026-09-28 — Adonis 01 running

- Session local_17144bba… created 09:37:01Z (= assigned). Model claude-opus-5-5,
  effort **medium** — Elysia and Encore sessions must match.
- Owner asked the worker one question mid-run ("explain" its Inertia remark) —
  an owner interaction; its span counts as waiting, not implementation.
- Harness friction observed (findings, pathfinder): TS 7 pin forced a second
  compiler (backend on tsc 6.0.3); bare `{id,title}` contract fights Adonis 7
  transformers' `{data:…}` wrapper; kit choice = API kit with auth stripped,
  own Vite+React frontend added; Inertia and api-monorepo not taken.
- Owner decision: let this run finish as is (Q34a). Q33 (strict vs relaxed
  contract for later stacks) still open.

## 2026-09-28 — Adonis run 1 archived; run 2 chip offered (task_bf991340)

Run 1 (local_17144bba…, branch claude/suspicious-wing-e59bb1) kept as pathfinder evidence.
Run 2 starts from impl/adonis @ f8cc3a3 (canonical spec with S1–S2), all five proposals visible.

## 2026-09-29 — guided round, change 01

- Adonis run 2 (Inertia React kit) built change 01 with the owner; verified
  twice (VERIFY.md, VERIFY-FINAL.md) plus a traceability audit; final fixes
  in progress.
- Spec rewritten plain (S3), refined S6–S17; cross-cutting rules tried as
  OpenSpec capabilities and withdrawn; one `technical` spec kept; ENGINEERING
  cut to evidenced rules.
- Elysia change 01 launched (guided). Encore not yet prepared.
- Handoff written to STATE.md before context compaction.

## 2026-09-29 — Adonis change 01 accepted

Acceptance re-check ACCEPT at d1ea8eb (runs/01/adonis-run2/VERIFY-ACCEPT.md); merged into impl/adonis as 40a88a9. S18 follow-up sent to its session.

Adonis S18 follow-up accepted at fba5608 (VERIFY-S18.md); merged into impl/adonis.

## 2026-09-29 — Elysia change 01 accepted

ACCEPT at fbf0a19 (runs/01/elysia/VERIFY-ACCEPT.md); merged into impl/elysia. Round-review finding: counts show "All 0" while loading/failed.

Adonis S19 round accepted at 01a863d (VERIFY-S19.md); merged into impl/adonis, repairing design.md/tasks.md there.

Elysia post-accept fixes accepted at f25293f (VERIFY-EXACT.md); merged into impl/elysia.

## 2026-09-29 — Encore change 01 accepted

ACCEPT at c48b8e9 (runs/01/encore/VERIFY-ACCEPT.md), finished by a sub-agent after the session died; merged into impl/encore. All three stacks have change 01 accepted.

## 2026-09-29 evening — status before second compaction

Elysia 01–06 accepted, 07 built (verifying). AdonisJS 01–06 accepted, 07 building. Encore 01–02 accepted, 03–05 fixes re-checking, then 06. Change 07 = CRUD generator (D67/D68). STATE.md has the current snapshot.

## 2026-09-29 ~20:10 IST — after compaction
- Encore 03–05 fix re-check ACCEPT (runs/02-05/encore/VERIFY-FIXES.md, 647a4a0). impl/encore fast-forwarded fc914db → 6222380.
- Encore builder resumed: two small open items (focus after sign-up; duplicate after lost add reply), then change 06 in encore-fix05.
- Adonis 07 midpoint at 9b48857 (designer, real tables, grid, form; TanStack Virtual + DOM ARIA grid, not Glide). Resumed to finish import/export/checklist.
- Recordings delivered (previews/recordings/*.mp4); phone upload failed with 503.
- Elysia 07 verify: NOT YET (runs/07/elysia/VERIFY.md, 257f386). F1 phone numbers become Whole numbers on import; F2 export writes NaN/#NUM!; F3 choice picker Enter-Enter empties the cell; F4 focus lost after the form; F5 NUL gives 500; F6 silent rounding past about 15 digits; F7 chip contrast 4.34:1. Sent back to the builder with 5 UX fixes; 08 on hold (being redesigned as schema changes).
- Owner: new 08 = schema changes after creation, 09 = schema history; old 08 (rebuild on tables) becomes 10. Options in research/schema-changes.md. Q75 (rename semantics) pending.
- Adonis 07 ready at 0bed47b (252/252 tests on a fresh clone, by the builder's own account; spec gaps 34–46). Verifier launched, told to re-run Elysia's F1–F7 probes too → runs/07/adonis/VERIFY.md.
- Encore 06 + two open items ready at c03109e (its final change, D70). Verifier launched → runs/06/encore/VERIFY.md.
- Encore 06 verify: NOT YET (b7d421b). F1 focus lands on BODY in 4 paths; F2 sidebar stars 20×20 (target-size); F3 Back trapped after a deleted project. Sent back with 3 small extras (duplicate after an edit following a lost add; My tasks subtitle; stale README table).
- Adonis 07 verify: NOT YET (831ed74). Repeats Elysia F1/F5/F6 and F4 more widely; passes F2/F3/F7. New: the conflict cell shows the other person's value twice; the import page loses input; the API document can't filter or sort; npm run dev ignores SIGTERM. Sent back. The verifier's tool output showed the todo_adonis admin password again (rotate). Another session left a database named after a URL, possibly containing a password: ask the owner before dropping it.
- Encore 06 fixes at f3b29a4, re-check running → VERIFY-2.md. Elysia 07 fixes at 484fabd (F6 now refuses >15 digits instead of storing exactly), re-check running → VERIFY-2.md.
- Encore 06 re-check: NOT YET (b95312f). F1–F3 and the duplicate are fixed; new F4: a failed correction after a lost add clears the box with no Retry. Sent back, together with the 'next add replaces the lost one' UX point.
- Elysia 07 re-check: NOT YET (8cf4022). F6 JSON numbers still rounded; F8 Excel 09:15 stored as 09:14:59; F5 NUL in the path segment gives 500; currency 12.345 rounded (D77: keep flagged); timeZone missing from the API doc; 4 keyboard nits. Sent back. D77 also forwarded to Adonis.
- Encore 06 VERIFY-3: NOT YET (75871df). F4 fixed and tests not weakened; the new card adds F5 (contrast 4.36:1) and F6 (Retry overwrites another person's rename; a false conflict message). Sent back. Finding: Encore's lost-reply handling took 3+ rounds, and each fix exposed a new edge.
- Elysia 07 VERIFY-3: NOT YET (a8500ad), with only F9 left: wrong JSON shapes are silently coerced in the records API (present since the first build). Everything else passes. Sent back; the same probe was added to the Adonis re-check.
- Encore 06 VERIFY-4: NOT YET (8127464). F5 and F6 fixed; F7: Retry recreates a todo someone else deleted (add key lost with the row). Test gap: the lost-correction logic is untested. Sent back (round 5).
- Adonis 07 VERIFY-2: NOT YET (3391837). All 7 fixed. New: A 1e-400 silently becomes 0; B CSV export rounds to display precision (D78: exports keep exact values); C dry-run id give-back reuses ids someone else took, causing 500s; D Remove confirm button 1.49:1 contrast in dark mode. Sent back.
- Encore 06 ACCEPT (VERIFY-5, 97e7502) after 5 rounds. impl/encore fast-forwarded to 61008b3. Encore is finished (D70). Real todo_encore at migration 6, rows unchanged.
- Elysia 07 VERIFY-4: NOT YET (42d82dd). F10: Percent ×100 on export→import round trip and with real Excel % cells; F11: >50k-row file leaves empty tables; F12: long zero literal becomes 0. D78 clarified: CSV is the plain number. Sent back; the same probes added to the Adonis check.
- Adonis 07 VERIFY-3: NOT YET (f4a7865). A–D fixed. New from the shared probes: E Whole number rounds decimals given as text; F export→re-import isn't a no-op (false updates, own date-times refused, separator in options); G Excel % ×100 too small; H >50k rows silently dropped, 10 s client timeout, concurrent runs give 500. Sent back.
- Elysia 07 ACCEPT (VERIFY-5, 3e5b094) after 5 rounds. impl/elysia fast-forwarded to a152cb7. Worktree elysia-change-tables created for 08. D79: date order per column; CSV formula guard.
- 2026-09-30: Adonis 07 VERIFY-4: NOT YET (db3db78). E–H and D79 fixed; I: Excel ms hidden by the cell format are dropped; J: Long text trims spaces on typed paths. Sent back (round 5).
- Elysia 08 ready at 274c138 (128 API and 146 browser tests; six 07 follow-ups; spec gaps 08 #1–7). New verifier launched → runs/08/elysia/VERIFY.md.
- Adonis 07 VERIFY-5: NOT YET (bda5a50). I and J fixed; K: typing into a Long text cell moves the first character to the end; L: a bare CR breaks CSV rows and slips past the formula guard. D80: normalise line endings to 
. Sent back; the L probe was added to the Elysia 08 check.
- Elysia 08 VERIFY: NOT YET (2cfb7bd), 13 FAILs. Worst: text→link matches ids first (wrong links); saves lost during a big retype (500); grid shows a stale value; the form ignores design changes; required-from-now-on stuck pending; table list stalls under concurrency; a column named 't' breaks the table. Sent back.
- Adonis 07 VERIFY-6: NOT YET (7782693), with only M left: the choice editors drop typed text and Enter saves null. The choice/link typing rule was sent to both builders.
- Owner: the Adonis password rotation isn't needed (throwaway). Leftover URL-named database dropped with owner approval. Its name held a default local credential (postgres/postgres), which was printed once in an error message.
- Review previews: Elysia 07 on 8123 (a152cb7), Adonis 07 on 8121 (4adee66), throwaway DBs; the old 8113 preview was stopped and its DB dropped. Review files are in previews/review-files/.
- Review board artifact published: https://claude.ai/artifact/W9BMj31ZFbYQL7FvRJhJTs (db: cards 07-01..12, notes; assets for screenshots). Source: review/stack-review.html.
- Adonis 07 VERIFY-7: NOT YET (090b5fa). M fixed; O: an editor opened during a row reload writes the old value into another record (serious, older); N: typing a chosen option plus Enter removes it. Sent back; the stale-editor check was also sent to Elysia.
- Elysia 08 fixes at c26fa85: 13 FAILs, picker rule, editor bound to record, D81 key column (migration 0007 on the real DB, reportedly hash-identical; also migrated the dev DB by mistake). Re-check launched → VERIFY-2. Stopped an orphaned elysia-layout dev server on 56784.
- 2026-09-30: the cut-off verifier runs left servers (5487, 19827) and DBs v07h and v08b*; stopped and dropped. Relaunched Adonis 07 VERIFY-8 (de69124) and Elysia 08 VERIFY-2 (c26fa85) as fresh sub-agents. Leftovers not touched (owner unknown): encore-fix05 node processes, the adonis-fix05 dev server on 18931, DBs todo_adonis_t_1790735601766_58eac6 and todo_elysia_t_31bdb4d33c86.
- 2026-09-30: v2-rewrite orphan branch created in the featherbase repo (local): 50de11e install OpenSpec, 0f9f939 conventions. SPEC-CONVENTIONS.md and spec/openspec/config.yaml here are the evaluation copies; the product copies are in v2-rewrite/openspec/.
- 2026-09-30: Elysia 08 VERIFY-2: NOT YET (e76d886). All 13 earlier FAILs fixed. New: N1 link picker uses the previous search's result; N2 a copied link pastes its display value, matched against the key; N3 an open editor overwrites another person's change with no conflict, every editor type; N4 a late search reply replaces the newer one; N5 flagged key values escape required/unique; N6 dark-mode status contrast; N7 SIGTERM under table-list load. Owner: no builder work until the spec is finalised; not sent.
- 2026-10-02 11:09 IST: V2 builders launched (Opus), phase 1 (design) for Elysia (v2-elysia, v2/elysia) and AdonisJS (v2-adonis, v2/adonis) from e6c0fd4. Encore preview stopped. Next: a Fable or Opus design review per stack, then slice 1.
- 2026-10-02 13:34 IST: Elysia v2 checkpoint 1 (1c58e8d): NOT YET. The core passes (50k rows in 5.2 s, SIGKILL clean, real Excel cells); bad input gives 500s and leaks (F1–F5), F6 duplicate column names kill the job, F7–F14 smaller. Sent to the builder, who continues slices 2–4.
- 2026-10-02 13:48 IST: AdonisJS v2 checkpoint 1 (54984b4): NOT YET.
  - High: F1 cache wrapper hides the spec's error messages (500); F2 a 00000 format loses leading zeros; F3 key/unique/required accepted but not enforced.
  - Medium: F4 leaks SQL on bad ids; F5 long or duplicate headers fail at start; F6 the stalled-import sweep isn't built yet; F7 a fresh clone ends dirty and lint fails.
  - Passed: Try it, 50k progress, SIGKILL clean, a race with the right wording.
  - The verifier accidentally ran an idempotent seed against fb2_adonis and printed its password in its own transcript; rotate the password after the build (local throwaway).
  - Sent to the builder.
- 13:52 IST: Elysia v2 slices 2–4 done at 662755a; 195 tests, 7 e2e, 91/153 traced; checkpoint-1 findings fixed. Checkpoint 2 verification launched.
- 14:20 IST: Elysia v2 checkpoint 2 (662755a): NOT YET, close. 12/14 earlier findings fixed, 12/14 sabotages caught, every value type exact. New: F15 settings accept bad time zones (500), F16 formula without a cached value (openpyxl style) read as blank, F8 62 s stale Importing, F17 two uncaught sabotages, F18–F21 small. Sent; the builder continues slices 5–7.
- 15:04 IST: Elysia v2 slices 5–7 done at f525ed4: 267 tests, 11 e2e, 150/153 traced (3 are automations); F15–F21 fixed; a stale-worker double-commit found and fixed; plan warm in 140–200 ms, 50k import 11.8 s. Final verification launched.
- 15:06 IST: AdonisJS v2 slices 2–4 done at e6e587d (one commit per task, red first): 201 tests in 3/3 runs, 91/153 traced, F1–F11 fixed, the fresh clone clean. Checkpoint 2 verification launched; the builder continues slices 5–7.
- 15:37 IST: AdonisJS v2 checkpoint 2 (e6e587d): PASS. No high findings; F1–F11 closed; 12/14 sabotages caught; every value type exact; the editor survives a reload. Mediums G1–G4 (numbers-plus-n/a suggested as a choice, NUL fails the import, two 500s, two client guards unpinned) sent for slices 5–7.
- 15:43 IST: Elysia v2 final check (f525ed4): NOT YET, code quality 7/10, 'would build on it after F22–F24'. F22 import into a table with a link column gives a 500; F23 regression, the error handler throws on non-numeric ids; F24 undo vs a trashed linking table gives an FK 500; F25–F31 small. Sent for a fix round.
