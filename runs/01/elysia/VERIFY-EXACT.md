# Elysia — exact-match check (2026-09-29)

Source: `featherbase-stack-implementations/elysia`, branch `claude/relaxed-bhaskara-aae24b`, HEAD `f25293f` ("Browser tests: exact title matches instead of contains"). Fresh clone in a scratchpad folder; the source repo was not modified. Throwaway DB `todo_elysia_t_exact`, dropped afterwards; `todo_elysia` / `todo_elysia_dev` untouched. No servers left running.

## 1. README flow

| Step | Result |
|---|---|
| `bun install --frozen-lockfile` | 138 packages installed |
| `bunx playwright install chromium` | ok |
| `bun run db:migrate` (DATABASE_URL → `todo_elysia_t_exact`) | "Migrations applied"; `todos` table present |
| `bun run build` | built |
| `bun run check` | tsc clean; OpenSpec 6 passed, 0 failed |
| `bun run test` | API 11 pass / 0 fail; browser 25 passed |
| `git status --porcelain` | 0 lines |

## 2. `grep -rn "toContainText" tests/`

No matches. Browser tests assert titles with `toHaveText`.

## 3. Mutations (each restored with `git checkout -- src`; tree clean after)

| Mutation | Change | Result |
|---|---|---|
| (a) Escape saves the rename | `TodoItem.tsx`: Escape → `void save(event)` instead of `setDraft(null)` | e2e 2 failed: *Cancel a rename — pressing Escape* (spec:165), *Cancel a rename — double-click, type, then Escape* (spec:179) |
| (b) List renders oldest-first | `App.tsx`: `visible.map` → `[...visible].reverse().map` | e2e 8 failed, incl. *Order stays put* (113), *Add — choosing Add* (45), *list is shared … reload* (75), *Delete* (208), *Filter* (238), *Counts follow my changes* (254), *Come back later — reload* (342) and *— restart* (358) |
| (c) Rename appends a character | `app.ts` PATCH: `title.trim() + 'x'` | API 3 failed: *Rename with the button*, *Order stays put*, *Come back later — restarted app*. e2e 7 failed: *Rename with the button — choosing Save* (128) and *— pressing Enter* (141), *Rename by double-clicking* (196), *Order stays put* (113), *list is shared* (75), *Come back later — reload/restart* (342, 358) |

## 4. Spec / ENGINEERING diff against `featherbase-stack-evaluation/spec`

- `ENGINEERING.md`: identical.
- `openspec/changes/01-basic-todos/specs`: one line differs — Blank title THEN:
  - branch: "nothing is saved and the todo keeps its old title"
  - canonical: "nothing is saved, and a todo being renamed keeps its old title"

  The branch carries the older wording; it has not merged the latest `impl/elysia` spec update. No behavioural difference found otherwise.

## Verdict

ACCEPT on behaviour: README flow green, no `toContainText`, all three mutations caught by exact-title and order tests. Outstanding: sync the one-line spec wording from canonical.
