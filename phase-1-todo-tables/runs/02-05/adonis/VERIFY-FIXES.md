# Adonis change 05: fix re-check

Date: 2026-09-29. Branch `claude/adonis-fix05`, HEAD `5e7ff7f` (fix commit `f73027f`), checked in a fresh clone. The source repository was not modified. Node 24.12.0, Playwright 1.63.0 with Chromium.

**Verdict: ACCEPT.** All five fixes behave correctly in a real browser. There are two findings, and neither blocks acceptance (see Findings).

## 1. README from a fresh clone

| Step | Result |
| --- | --- |
| `npm ci` | ok, 0 vulnerabilities |
| `.env` from `.env.example`, `node ace generate:key`, `DATABASE_URL` pointing at the throwaway database `todo_adonis_t_r5main` | ok |
| `npm run migrate` | ok |
| `npm run check` (types, lint, spec) | exit 0; 6/6 OpenSpec changes valid |
| `npm test` | exit 0, **162 passed (162)**, 50 s |
| `git status` | clean after the whole sequence |

## 2. Browser checks

These ran against `node ace serve --hmr` on a port the OS chose, with its own throwaway database. Every element was located by accessible role and name, using a script I wrote independently of the repo's tests. The final run passed 20/20.

| Check | Result | Evidence |
| --- | --- | --- |
| a. A renames a todo while B deletes it; A saves, then closes with Escape | PASS | The alert "deleted by someone else" is tied to the title field (`aria-describedby` equals the alert id). After closing, focus is on the neighbouring todo's **Rename** button, which is connected and enabled, not `body`. |
| a. Same scenario, closed with Cancel | PASS | Same result. |
| b. Sign up with an email that already exists | PASS | The error is `role=alert` "That email is already taken" with `email` → `aria-describedby=email-error`, and focus is on `#email`. Submitting again inserts a new alert and focus stays on `#email`. |
| b. Sign up with a password that is too short | PASS | "Use at least 8 characters" appears the same way, tied to `#password`, and focus goes there. A repeat submit announces it again. |
| b. Both fields invalid | PASS | Focus goes to the first invalid field, `#email`. |
| c. The add request is held and the field text is replaced meanwhile | PASS | The field stays editable while the request is held. After the reply it still holds the new text. |
| c. The add request is held and text is appended meanwhile | PASS | The sent part is removed and " plus" stays. |
| d. The database is stopped (`ALLOW_CONNECTIONS false` on my own throwaway database, with its backends terminated) while signed in | PASS | `/?filter=open`, `/login` and `/signup` each return **503**. Each shows the heading "The database is unavailable." with a **Try again** link to the same URL, and no "Something broke". After the database was restored, `/` returned 200. |
| d. The server points at a database that does not exist (`todo_adonis_t_r5missing`) | see Finding 1 | Signed in: 500 and the generic "Something broke". Signed out: the sign-in page (200). `/health/ready` correctly returns 503 with the reason "does not exist". |
| e. The first PATCH is held, a second change is made, then each PATCH is released separately | PASS | The status stays "Saving…" while the first is held, and still "Saving…" after the first is released while the second is held. "Saved" appears only after both are saved. Status history: `["Saving…","Saved"]`. On the server: done=true, priority=high. |
| e. The first PATCH fails with 503 | PASS | The status history is `["Saving…",""]` and never shows "Saved". The second change is not sent (1 PATCH). The row's alert says it wasn't saved. |

## 3. Break the behaviour (in the clone, restored after; `git status` clean again)

| Break | Repo tests | My browser check |
| --- | --- | --- |
| `new_todo_form.tsx`: `setTitle('')` instead of `leftAfterAdding` | **FAIL**: 2 usability tests (`expected '' to equal ' Walk the dog'` / `'Walk the dog'`) | FAIL (both c checks) |
| `handler.ts`: the database-unavailable page branch disabled | **FAIL**: outage browser test (`expected 500 to equal 503`) | not run |
| `todo_item.tsx`: the queued second change dropped | **FAIL**: usability test "No false Saved" (`expected 1 to equal 2`) | not run |
| `todo_item.tsx`: `feedback.saved()` after each send, so "Saved" shows before the queue is drained | **PASS (not caught)**, see Finding 2 | FAIL: status "Saved" while the second PATCH was still held |

## 4. Regression (browser)

Everything passed: sign up, sign out, sign in; add with Low priority; rename; mark done, with the filter counts going from `Open 8 / Done 2` to `Open 7 / Done 3`; the Done filter lists the todo; create a project and move the todo into it (the project count shows 1); the High priority is still there after a reload.

## Findings

1. **A database that does not exist is shown as a generic error.** PostgreSQL code `3D000` (invalid_catalog_name) is not in `UNAVAILABLE_CODES` (`app/exceptions/handler.ts`), so a signed-in page load gets 500 "Something broke" rather than the 503 unavailable page. The spec scenario ("the database stops … and comes back") is met. A misconfigured or missing database is arguably a different case. This is a question for the owner, not a defect I am ruling on.
2. **A test gap in "No false Saved".** The test holds both PATCHes behind a single gate and releases them together, so a "Saved" shown between the first and second save is never observed. Moving `feedback.saved()` inside the loop keeps the suite green. The shipped code is correct: my check released the PATCHes one at a time and saw no early "Saved".

Also noted: Vite's watcher in `node ace serve --hmr` did not pick up edits in this `/private/tmp` clone, so the dev server had to be restarted before the break checks were valid. This affects how the check was run, not the app.

## Cleanup

My two servers are stopped. `todo_adonis_t_r5main` is dropped, and so is one `todo_adonis_t_<time>` database left behind by a suite run of mine that aborted on a bad `--files` filter. Only `todo_adonis` and `todo_adonis_dev` remain, and I did not touch either. The clone and scratch files are deleted.
