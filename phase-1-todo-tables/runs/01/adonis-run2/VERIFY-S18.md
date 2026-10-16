# Adonis S18 follow-up check — 2026-09-29

Verdict: **ACCEPT**

- Source: `featherbase-stack-implementations/adonis`, branch `claude/nice-babbage-faaa15`, HEAD `fba5608` (confirmed). Source repo not modified.
- Fresh clone: `<scratchpad>/recheck-adonis-fba5608`, nothing prebuilt. Throwaway DB `todo_adonis_t_s18` (admin login from `secrets/adonis.env`).

## README steps, in order

| Step | Exit |
|---|---|
| `npm ci` | 0 |
| Playwright chromium (already installed on machine) | — |
| `cp .env.example .env` + `node ace generate:key` | 0 (APP_KEY written) |
| Edit existing empty `DATABASE_URL=` line (exactly one line afterwards) | 0 |
| `createdb todo_adonis_t_s18` (via psql) | 0 |
| `npm run migrate` | 0 |
| `npm run check` | 0 (spec validation 6/6) |
| `npm test` | 0 — **48 passed (48)** |
| `git status --porcelain` | 0 lines (no tracked modifications) |

Test output includes expected warn/error log lines from negative-path tests (CSRF, row-not-found, missing-table 500, restart); the run reports PASSED.

## Named tests (read)

- `tests/browser/todos.spec.ts:133` "Blank title: renaming to only spaces keeps the old title; Save is unavailable" — fills `   `, asserts Save disabled, Enter keeps editor open with the spaces, Save re-enables for real text, Cancel then reload still shows `Buy milk`.
- `tests/functional/todos_api.spec.ts:49` "Add a todo: tabs and line breaks at either end are removed too" — POST `'\t\n Buy  milk \r\n\t'` → 201, title `Buy  milk`.
- `tests/functional/todos_api.spec.ts:59` "Blank title: a title of only tabs and line breaks saves nothing" — POST `'\t\n \r\n'` → 422 `Title can't be blank` on `title`, saved count 0.
- `tests/browser/todos.spec.ts:283` "No todos yet: an empty list says there are no todos yet" — waits for `No todos yet.`, asserts list absent.
- `tests/browser/todos.spec.ts:94` "Add a todo: the list is shared, so changes made elsewhere appear when I reload" — `Todo.create` out-of-band, not shown before reload, shown after (newest first).
- `tests/functional/todos_api.spec.ts:93` malformed JSON — 400 with exact body `{ errors: [{ message: "The request body isn't valid JSON" }] }` (product message, from `app/exceptions/handler.ts`), saved count 0.

## Spec parity

- `diff -r openspec/changes/01-basic-todos/specs spec/openspec/changes/01-basic-todos/specs` → exit 0
- `diff ENGINEERING.md spec/ENGINEERING.md` → exit 0

## Cleanup

`todo_adonis_t_s18` dropped; no `todo_adonis_t_*` remain (test run dropped its own). `todo_adonis` and `todo_adonis_dev` untouched. No server started; no processes left.
