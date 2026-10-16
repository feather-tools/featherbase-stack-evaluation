# Elysia change 01 — post-acceptance commits, plus an Adonis dev-server check

- Date: 2026-09-29
- Source: `featherbase-stack-implementations/elysia`, branch `claude/relaxed-bhaskara-aae24b`, HEAD **3a6b4c2**, confirmed on the branch ref and in the clone. The two commits after the accepted fbf0a19: 1bd7311 (dev proxy fix) and 3a6b4c2 (a new e2e test).
- Fresh clone: `scratchpad/recheck-elysia-3a6b4c2`
- Environment: Bun, PostgreSQL on localhost:5432, throwaway DB `todo_elysia_t_dev` supplied through the git-ignored `.env` as the README describes, dropped afterwards. `todo_elysia` and `todo_elysia_dev` were not touched.

**Verdict for A: NOT YET.** The proxy fix works and everything in the README passes. But the new test cannot catch the bug it is named for: it still passes when Escape *saves* the rename (see §4).

## 1. README walk-through, in order

| Step | Command | Result |
|---|---|---|
| install | `bun install --frozen-lockfile` | exit 0 |
| browser | `bunx playwright install chromium` | exit 0 |
| migrate | `bun run db:migrate` | "Migrations applied" |
| build | `bun run build` | exit 0 |
| check | `bun run check` | `tsc` clean; `openspec validate`: 6 passed, 0 failed |
| test | `bun run test` | exit 0 — **API 11 pass / 0 fail; browser 25 passed** (was 24; +1 is 3a6b4c2's test) |

`git status --porcelain` afterwards → **0 lines**.

## 2. Development commands (`bun run dev:server`, `bun run dev:web`)

- Ports 8103 and 5203 were free beforehand. Both commands were started as documented, from the clone. The API target and the Vite port are fixed in the config (`strictPort`), so no override was needed.
- `lsof` confirmed both listeners were mine: node PID 11906 on `[::1]:5203` and bun PID 11907 on `*:8103`, both with cwd = the scratch clone.
- `curl` through Vite: `/api/todos` → `[]` (proxied to Elysia). `/api.ts` → 200 `text/javascript` (served by Vite, not proxied). `/api` → 200 JS (Vite). `/api/nope` → 404 JSON from Elysia.
- Chromium, `http://localhost:5203/`: the todo app rendered, with textbox **"New todo title"** visible and "No todos yet" shown. The only console error was a favicon 404. Added "Dev proxy check": network showed `POST http://localhost:5203/api/todos → 201`, then the list showed the item with All 1 / Open 1. `psql` confirmed the row was in `todo_elysia_t_dev`.

## 3. 1bd7311 diff

The only change is in `vite.config.ts`: `proxy: { '/api': … }` became `proxy: { '^/api/': 'http://localhost:8103' }`. The leading `^` makes Vite treat the key as a regex, so only paths that start with `/api/` are proxied. The probes in §2 confirm this. **PASS.**

## 4. 3a6b4c2's test — "Cancel a rename — double-click, type, then Escape"

What it asserts:
- Double-click: `dblclick()` on the title text. ✔
- Focus lands in the rename field: `expect(editor).toBeFocused()`. ✔
- Type: `page.keyboard.type('222')`, then `toHaveValue('Buy milk222')`. ✔
- Escape: `page.keyboard.press('Escape')`, then the editor is gone (`toHaveCount(0)`). ✔
- **Title unchanged: ✘ not really asserted.** It checks `items(page).first()).toContainText('Buy milk')`, before and after a reload. That is a substring match, and `"Buy milk222"` contains `"Buy milk"`, so the check passes whether or not the rename was saved.

A mutation check proved this. The mutation was made only in the scratch clone and reverted afterwards (`git status` 0 lines).
1. In `src/web/TodoItem.tsx`, Escape was changed to call `onRename(draft)` and close the editor, so it saves "Buy milk222" instead of cancelling. After a rebuild, `bunx playwright test -g "double-click, type, then Escape"` → **1 passed**. The broken behaviour survives the test.
2. With that same mutant, the two `toContainText('Buy milk')` lines were swapped for an exact match (`getByText(/^Buy milk$/)).toBeVisible()`). The test then **failed**, which confirms the mutant really saved the text.

Needed to accept: assert the exact title after Escape and after the reload, e.g. `toHaveText(/^\s*Buy milk\s*$/)` on the title element, or `getByText('Buy milk', { exact: true })`. The neighbouring rename tests may share the same substring pattern; worth checking.

## B. AdonisJS dev server — **PASS**

- Source: `featherbase-stack-implementations/adonis`, branch `impl/adonis` (HEAD 8eb1264), fresh clone at `scratchpad/devcheck-adonis`. Throwaway DB: `todo_adonis_t_dev`.
- README Setup steps 1–6: `npm ci` (exit 0), `cp .env.example .env`, `node ace generate:key`, `DATABASE_URL` set in `.env`, database created, `npm run migrate` (success). Step 2 (playwright install) was skipped because no tests were run here.
- Port 8101 was already taken by a process that is not mine (PID 89073), so `PORT=8121` was set in the clone's `.env`. `npm run dev`: `lsof` showed node PID 13632 on `[::1]:8121`, with cwd = the clone.
- Chromium, `http://localhost:8121/`: the "Todos" page rendered with the "New todo title" textbox and "No todos yet.". The only console error was a favicon 404. Added "Adonis dev check": it appeared in the list with All 1 / Open 1, and `psql` confirmed the row in `todo_adonis_t_dev`.

## Cleanup

- Every server I started was stopped: Elysia 11906/11907, Adonis 13632/13569/13532. A cwd scan for processes in either clone found none, and ports 8103, 5203 and 8121 were free afterwards. PID 89073 on 8101 (not mine) was left alone.
- `todo_elysia_t_dev` and `todo_adonis_t_dev` were dropped. The remaining `todo_*` databases are the pre-existing ones only.
- The Playwright browser was closed.
