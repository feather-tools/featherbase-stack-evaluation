# Elysia v2 Import, spec sync to 80c8cec plus F32 and F33: independent verification (VERIFY-5)

Commit **486b12e** on `v2/elysia`, verified 2026-10-03. This round only: `3f616d3..486b12e` (15 commits:
the spec sync, about 41 scenarios built or retagged, F32, F33). I worked from a fresh clone in my own scratch
folder (`/private/tmp/claude-501/v5chk-elysia`) against a throwaway database `fb2_elysia_t_v5chk`. I made
the `.env` as VERIFY-4 did: `cp` of `secrets/fb2-elysia.env`, then sed rewrote only the database name (in
the URL and `DB_DATABASE`), and I appended a fresh `BETTER_AUTH_SECRET`. No credential was printed.
The builder's checkout and `fb2_elysia` were not touched.

People: the seeded Siraj (admin, India), Asha and Sam, plus **Ravi**, whom I signed up through Better Auth
with a generated password kept in my scratch folder. On my table "Suppliers V5" I granted rights with SQL:
Asha view+edit (no add), Sam and Ravi view+add+edit. My files were written with openpyxl (formulas
without saved values, times with milliseconds, clashing names, a 50,000-row file) plus a 60 MB and a
150 MB CSV.

Method:
- the README from scratch;
- HTTP checks against a production build on port 50951;
- my own headless Chromium (Playwright from the clone's `node_modules`, with my API session cookies; not
  the shared MCP browser);
- two `kill -9` runs;
- nine sabotages in a separate copy of the clone (`sab/`), each restored with git and checked clean;
- the spec compared with v2-rewrite `80c8cec` by `git archive` + `diff -r`.

## Verdict: ACCEPT

What the builder claimed holds:
- `openspec/` is byte-identical to 80c8cec;
- 323 pass and 1 skip, 12 e2e, and trace 190 of 194 with 1 not applicable and 3 without (the
  Automations), all exit 0;
- F32 is fixed: Run again left Queued in **0.62 s**, where VERIFY-4 saw 60.7 s;
- F33 is fixed: the e2e test fails when the keep-the-edit branch is removed;
- the three changed expectations are each required by 80c8cec's wording;
- every newly built scenario I tried behaves as the spec says, in the browser as well as over HTTP;
- seven of the nine sabotages were caught by tests named after the scenario.

New findings, all **low**, none losing data:
- **F35:** a file over about 128 MB says "Failed to fetch", not the 50 MB sentence.
- **F36:** "<name> changed this row" names the last person who *edited* the row, not whoever changed it.
  After an assignment it can name me to myself.
- **F37 (test gap):** the double-save guard is no longer guarded. Its e2e check matches a sentence that
  can't appear any more.
- **F38 (test gap):** the F25 retag dropped the record_history assertion, and a sabotage it would have
  caught now passes.

F37 and F38 are the only weakened assertions I found. Neither is expectation laundering, because no
behaviour was changed to make a test pass. But F38's deleted assertion is not justified by the spec.

## Commands and timings (fresh clone, README order, one at a time)

| Step | Result | Time |
|---|---|---|
| `git clone` + `git checkout 486b12e` | clean | — |
| `diff -r` of `openspec/` vs `git archive 80c8cec openspec` (featherbase repo, read-only) | **identical** | — |
| `.env`: `cp`, sed of the database name, `BETTER_AUTH_SECRET` appended; database created as fb2_elysia | ok | — |
| `bun install` | 309 packages | 1.0 s |
| `bun run db:migrate` (from scratch) | "Migrations applied."; 9 rows in `__drizzle_migrations`; `rows_to_fix.updated_by`, `imports.display_column`, `imports.job_id` present | 0.13 s |
| Upgrade path: database migrated with 3f616d3's `drizzle/` (6 applied), then 486b12e's | 6 → 9, the three columns present; that database dropped | <1 s each |
| `bun run seed` | Siraj, Asha, Sam; Purchasing (Products), Sales | 0.40 s |
| `bun run typecheck` | exit 0 | 1.2 s |
| `bun run build` | exit 0 | 2.0 s |
| `bun test` | exit 0; **323 pass, 1 skip, 0 fail**, 624 expect(), 37 files. The stderr output is only the forced-failure and redaction tests' expected errors. | 73.5 s |
| `bun run test:e2e` | exit 0; **12 passed** | 36 s |
| `bun run trace --verbose` | exit 0; **194 scenarios, 190 with a test, 1 not applicable, 3 without** (The preview names the automations / Automations run / An admin turns automations off); 324 tests, 38 technical, 0 naming none | 74 s |
| `git status --porcelain` after all of the above | empty | — |
| Production server `NODE_ENV=production PORT=50951 bun src/server/index.ts` | answering in about 1 s, and after each `kill -9` restart | — |
| 9 sabotage runs (7 full `bun test`, 2 full e2e, plus 2 targeted reruns) | see below | 73–100 s each |
| Databases afterwards | only `fb2_elysia` and mine; no `fb2_elysia_t_…` left by any run (F30 still holds) | — |

### The "not applicable" mechanism (scripts/trace.ts)

`NOT_APPLICABLE` is a literal map with **one** entry: "An .xls file, where .xls isn't read". The reason
given is that this build reads .xls with SheetJS (V9 revised), and that "An .xls file, where .xls is read"
is tested instead. That test exists (`choose-a-file.test.ts:38`). The entry only counts when the scenario
has no test, and it is excluded from "without" but not from the total, and it is printed with its reason.
The 194 scenario names are unique, so `covered.size` is an honest count. A test counts only on an exact
match of its name or of an enclosing describe. Honest.

## Laundering check

The three expectations the builder changed "as the spec authorizes":

| Test | Old expectation (3f616d3) | New | 80c8cec wording | Verdict |
|---|---|---|---|---|
| F6, `bad-input.test.ts:72` | A renamed column that clashes: `canImport false`, "Two columns are called Name. Give each column its own name." | `['NAME (2)', true]` | Requirement "Review the columns of a new table": "A name another column already has … gets " (2)", as repeated headers do"; scenario "Two columns with one name": "saved as "Code (2)"" | **required** |
| F17, `checkpoint-2.test.ts:51` | 409 "Someone else changed this row while you were editing it…" | 409 "Siraj changed this row…" | Scenario "Someone else changed the row": "I see "Asha changed this row while you were editing it. Your change wasn't saved."" | **required** |
| Review, `review-the-columns…test.ts:63` | why "Chosen by you; suggested Whole number" | "Chosen by you" | "The review shows the reason with each suggestion, and "Chosen by you" once I change the type"; scenario "A type I chose": "its reason reads "Chosen by you"" | **required** |

The rest of the test diff (21 files, +557 −62):
- **The type table:** each of the 15 `suggested(...)).toBe(type)` cases became `toEqual([type, reason])`.
  That is a stronger check.
- **Moved, not deleted:** the F11 same-name race moved intact from `bad-input.test.ts` to
  `import-runs.test.ts` as "Someone took the name first". S5 was renamed to "Other rows link to added
  rows" with the same body. F24 is now tagged `[technical]` with the same body.
- **The F25/S2 test was replaced** by "Letter case and spaces in a key", "The stored spelling of the key
  stays" and a `[technical]` V7 test:
  - Kept: the case and space matching, the stored spelling after an unchanged row, and the stored spelling
    after an update (implicitly, through `byCode`, which keys on the stored Code).
  - Lost: the assertion that `record_history` holds **only** the Price change. See **F38**.
- **Wording now unreachable:** `e2e/slice-4.spec.ts` was not touched by the round, but its two checks of
  `getByText('Someone else changed this row')` `toHaveCount(0)` now test wording the app no longer uses
  in that case. See **F37**.
- **Source wording** (`shared/wording.ts`): every removed or changed string traces to 80c8cec:
  - "as most cells show" is dropped once a setting is chosen;
  - the summary leaves out zero counts;
  - the "renamed" and "timeShownTo" notes are new;
  - `bad_character` (null characters) is new.

## Spot checks, as a user would

Browser = my headless Chromium, real clicks and typing. HTTP = my API client with the same sessions.

| # | Scenario | How | Result |
|---|---|---|---|
| 1 | **Only formulas without values** | openpyxl `formulas.xlsx`, Total = `=B2*2`… with no cached values; browser wizard to Columns | Total: **Text**, "**No saved values**", "8 of 8 don't fit"; preview "Total: has no saved value (8)". (VERIFY-4 saw Single choice.) Its samples render as a bare "· ·" (see "Also noted"). |
| 2 | **Two columns with one name** | browser: `names.xlsx` into a new table, rename "Supplier name" to Code | "Saved as “Code (2)”: another column is called Code."; the table was created with columns `Code (2) · Code · City`. A rename to "code " gives "code (2)" with the same note. |
| 3 | A column name that is too long | HTTP plan and start with a 101-character name | Preview `canImport false` with "The column name “NNN…” is longer than 100 characters. Rename it."; **start refused with 422** in the same words. |
| 4 | The display column is chosen / I choose another | browser "Records show as" select | It defaults to the first Text column that isn't the key. I chose City, and `tables.display_column_id` is City; with no key, "Killed3 V5" got Ref. |
| 5 | **A mapped column is gone** | HTTP: Siraj adds Notes to Products (`POST /api/tables/1/columns`), plans `products-notes.xlsx` (Notes mapped), I drop Notes as the builder's test does (physical column, `columns` row, design version), then press Import | **422 "Notes no longer exists in Products; start a new import."**, records unchanged (10). |
| 6 | **Run again after a column is gone** | A real 50,000-row import into Products with Notes mapped, `kill -9` mid-run, restart (Interrupted at +10.15 s), drop Notes, Run again | **422 "Notes no longer exists in Products; start a new import."**, the line stays Interrupted, and t_1 still has 10 rows. |
| 6b | (extra) A column removed while an import waits in Queued | A (50,000 rows, Notes skipped) holds Products, and B (Notes mapped) is Queued. I removed Notes from the design. | B became **Interrupted, "Notes no longer exists in Products; start a new import."** as A finished (6.5 s); its job `completed`, no retries; later imports into Products and Suppliers V5 started and finished in about 125 ms. |
| 7 | **Changing the table during an import** (+ the new route's right) | During the 50,000-row import into Products: Siraj and Sam each `POST /api/tables/1/columns` | Siraj: **423 after 3.16 s, "An import into Products is running; try again in a moment."**; Sam (viewer): **403** at once; Asha (add+edit, no change-columns), outside an import: **403**; Siraj: 200. No "Grade" column was added. |
| 8 | **Editing isn't enough to add** | browser as Asha (view+edit on Suppliers V5): Row 6 Rating "n/a" → typed 3, Enter | The edit is kept (still "3" after a reload; `updated_by` set, version 2), badge "Fits now", **no Save button**, Discard offered on every row, the tab still "Rows to fix (3)", and the table still 17 rows. A group "fill" by Asha saved nothing either. |
| 9 | **Someone else changed the row** | browser as Siraj: typed 5 in Row 11 Rating; Asha PATCHed the row over HTTP; Siraj pressed Enter | Toast "**Asha changed this row while you were editing it. Your change wasn't saved.**"; the field now shows Asha's "x" (the row as it is now). But see F36. |
| 10 | **How precisely times are shown** | browser: `times.xlsx` (7 cells formatted to the minute, one 09:45:07.250) | "Dates with times", samples `14/06/2024 09:45 · …`, "**Shown to the minute, as most cells show**" with **Change** (the minute / the second / the millisecond). |
| 11 | **I show seconds** | browser: chose "the second", imported, opened the table | Samples `14/06/2024 09:45:07 · 01/06/2024 08:30:00 · …`; the note becomes "Shown to the second"; the table shows **`14/06/2024 09:45:07`**; stored `2024-06-14T04:15:07.250Z` (ms kept); column settings `timeShownTo: seconds`. |
| 12 | **A file over 50 MB** | HTTP and browser: a 62.9 MB CSV | 422 "**This file is larger than 50 MB.**"; the page shows it under the file picker with no Next. A 157 MB CSV: see F35. |
| 13 | **Two people edited the rows** / **Three or more** | HTTP update imports into Suppliers V5: Sam 3 rows, then Asha 2, then Ravi 2. Siraj's undo warning on his creating import after each. The browser's undo dialog at the end. | "Sam changed 3 rows since." → "**Sam and Asha changed 5 rows since.**" → "**Sam, Asha and 1 other changed 7 rows since.**". The browser dialog reads "This removes Suppliers V5 and its 17 rows. / Sam, Asha and 1 other changed 7 rows since." (not confirmed). |
| 14 | Mostly numbers | HTTP: openpyxl `mostly.xlsx` (17 whole numbers, n/a ×2, twelve) as a new table | Whole number, "**Mostly whole numbers**", "3 of 20 don't fit". |
| 15 | Summary without zero counts | from the runs above | "3 updated", "3 unchanged", "50,000 added", "17 added · 3 sent to Rows to fix" (no "0 …"). |

### F32 and F33

- **F32 (fixed).** I imported `fifty.xlsx` (50,000 rows) into a new table and killed the server with
  `kill -9` at "10,000 of 50,000 imported", restarting after 1.5 s:
  - the line said **Interrupted, "The server stopped during the import. Nothing was saved." with Run
    again at +10.09 s**, and no table was left behind;
  - Run again was **Queued for 0.62 s**, Importing, then **Done at 5.19 s**: "50,000 added", attempt 2,
    and exactly 50,000 rows in the new table.

  After the first kill (into Products), `pgboss.job` showed the killed attempt's job **`failed`** 17 s after
  it started, which is the sweep's `boss.fail`. Sabotage E (removing that `boss.fail`) is caught by
  "[technical] A worker that dies › a killed server shows its import as stopped within seconds, and Run
  again finishes it". That test took 43 s under the sabotage and failed.
- **F33 (fixed).** Sabotage G removed the `status === 423` condition in `RowsToFix.tsx`. The e2e run
  failed with "Fixing while an import runs: my edit is kept after the 423": `toHaveValue` expected "3" and
  received "n/a". 11 others passed. The test fakes the 423 with `route.fulfill`. The real 423 is covered by
  the API test, and I saw it live in check 7.

## Sabotages (separate copy, one at a time, full suite, restored with git and checked clean after each)

| # | Behaviour broken | Caught by |
|---|---|---|
| A | Delete the "No saved values" branch of `suggestColumn` | **Only formulas without values** (1 fail) |
| B | Delete the gone-column refusal in `start` | **A mapped column is gone** (plus a 30 s timeout of "Someone took the name first", a by-product of the sabotaged start; the real queued path, 6b above, doesn't stall) |
| C | `rightFor` asks only for edit when saving an add | **Editing isn't enough to add**; [technical] V11 assignment |
| D | The conflict always says "Someone else" | **Someone else changed the row**; F17 |
| E | F32: delete the sweep's `boss.fail` | [technical] A worker that dies › a killed server … Run again finishes it |
| F | Names listed newest first (`orderBy(desc(recordHistory.id))`) | **Two people edited the rows**; **Three or more people edited the rows** |
| G | F33: always clear the draft on error | e2e **Fixing while an import runs: my edit is kept after the 423** |
| H | Remove the double-save guard (`inFlight.current`) in `RowsToFix.tsx` | **not caught** (12 e2e pass), and still not caught with the assertion corrected → F37 |
| I | An update also writes the match column (its own stored value) into the record and its history | **not caught** (323 pass); 3f616d3's deleted F25 test fails on it ("Received + 1") → F38 |

## New findings

Severity: **high** loses or changes data; **medium** a dead end or a leak of internals; **low** a rough
edge, wording, or a test gap; **info** worth knowing.

### F35 (low) A file over about 128 MB says "Failed to fetch"
- Steps: in the browser, choose a 157 MB CSV in the file step.
- Expected: "This file is larger than 50 MB." and can't continue (the requirement: "accept … a file of up
  to 50 MB"; the scenario's 60 MB case).
- Actual: the page shows **"Failed to fetch"**. Bun refuses the request body before Elysia sees it, with
  **413 and an empty body** (over HTTP: `413 ""`). The 50 MB check (`imports/index.ts:29`) only runs for
  bodies under Bun's default `maxRequestBodySize` (128 MB). There is no size check in the browser.
- The 60 MB scenario passes, so this is outside the scenario as written. A fix could be a size check in
  the file step before upload, or mapping a 413 to the sentence.

### F36 (low) The conflict can name the wrong person, including me
- `rows-to-fix/index.ts:341` names `rows_to_fix.updated_by`, but only cell edits set it (lines 88–101).
  Assign (390), discard (359), the re-check after a group fix (136) and undo (`history.ts:187`) all bump
  the version without setting it.
- Steps: Siraj edits row 18's Rating (`updated_by` = Siraj, version 2); his page holds version 2. Ravi
  assigns row 18 to himself (200, version 3). Siraj saves a new Rating.
- Actual: **409 "Siraj changed this row while you were editing it. Your change wasn't saved."**, so Siraj
  is told he changed it himself. On a row nobody had edited, the same sequence falls back to "Someone else
  changed this row".
- Expected: the scenario names the person whose save got in the way. Either name who bumped the version
  (set `updated_by` on every bump, or keep a separate `changed_by`), or don't treat an assignment as a
  conflicting change. Nothing is lost: the row as it is now is shown.

### F37 (low, test gap) The double-save guard is unguarded, and its e2e check can't fail
- `e2e/slice-4.spec.ts` asserts twice that `getByText('Someone else changed this row')` has count 0.
  That check was the regression guard for "one edit is one save" (an Enter and a blur both sending the
  PATCH). Since this round the conflict names the saver, so a false self-conflict would read "Siraj
  changed this row…", and the check can't fail any more.
- Sabotage H removed `inFlight.current` from `commit()`, and every suite passed. With the matcher
  corrected to `/changed this row while you were editing/`, slice-4 still passed with the guard removed
  (4.2 s → 11.7 s). So nothing tests the guard in a headless run any more. I could not show a
  user-visible regression either way. Worth a test that counts PATCH requests per Enter+blur.

### F38 (low, test gap) The F25 retag dropped the "history holds only the price" assertion
- 3f616d3's "F25, S2: a key in another case or with spaces matches, keeps its stored spelling, and alone
  changes nothing" asserted that the update's `record_history` changes hold only Price. The replacement
  tests ("Letter case and spaces in a key", "The stored spelling of the key stays", the `[technical]` V7
  test) don't.
- Sabotage I (an update also writes the match column, with its stored value) passes all 323 tests, while
  the deleted test catches it. V7 says "an update never rewrites the match column". The current code
  holds (`records/index.ts:217`, `if (k === mk) continue`), but nothing pins it any more. Restoring that
  one `expect` in "Letter case and spaces in a key" would close it.

### Also noted, not findings
- **Blank samples.** A column of formulas with no saved values shows its samples as "· ·" (three empty
  strings). The requirement says the samples are the first three *non-blank* values, so it should show
  none. This is cosmetic.
- **No explanation for Asha.** On a fitting row she can't add, she sees "Fits now" but no Save and no
  word on why. The spec only asks that Save isn't offered, so this meets it. A hint such as "Someone who
  can add rows can save this" would help.
- **Bypassing the API.** "A mapped column is gone" can only happen today through SQL: there is no
  remove-column API or screen. I removed columns exactly as the builder's test helper does.

## Cleanup

My production server (PID 29105, then its restarts 34161 and 38834 after the kills) stopped, each by PID. Other
`bun src/server/index.ts` processes on this machine (29472, 31958, 73929) are not mine and were not
touched. The databases `fb2_elysia_t_v5chk` and `fb2_elysia_t_v5chk_up` were dropped. My headless
Chromium instances were closed by their scripts. The scratch folder `/private/tmp/claude-501/v5chk-elysia`
was deleted: the clone, the sabotage copy, my files, scripts, screenshots, session cookies, Ravi's
password and the logs. Only this file was written in the evaluation repo.
