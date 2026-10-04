# Adonis real-database baseline

Recorded 2026-09-29. The real database (`DATABASE_URL` in `featherbase-stack-implementations/adonis-harness/db.env`, database `todo_adonis`) was empty before this run.

## How it was produced

- Fresh clone of `featherbase-stack-implementations/adonis` at `cae9b8f`, following the README's production path: `npm ci`, `npm run build`, `cd build && npm ci --omit=dev`, `build/.env` with the real `DATABASE_URL`, `NODE_ENV=production` and an OS-picked free port (64638).
- `node ace migration:run --force` applied 5 migrations in batch 1:
  `1761885935168_create_users_table`, `1790656314925_create_todos_table`, `1790671380172_add_attribution_to_todos`, `1790673067295_add_priority_to_todos`, `1790674077406_add_projects_and_versions`.
- `node bin/server.js` served the app; `GET /health/ready` answered `ready: true`.
- All data was written through the app's JSON API (`/api/signup`, `/api/projects`, `/api/todos` with `Idempotency-Key`, `PATCH`/`DELETE /api/todos/:id` with `version`). No SQL writes.
- Users: `real-owner@example.com` (id 1), `real-colleague@example.com` (id 2). Passwords are in `secrets/adonis-seed-users.txt`.
- Projects: 1 `Home`, 2 `Errands`, both created by the owner.
- Todo 4 was added by the owner as "Water the plants" and renamed by the colleague. Todo 5 ("Scratch note to delete", Errands) was added by the owner and deleted by the colleague.

## Migration rerun

A second `node ace migration:run --force` printed "Already up to date". Hashes of `users`, `projects` and `todos`, the `adonis_schema` row count and max batch (5, 1), and the public column list were identical before and after.

## Todos (read back with read-only SQL)

| id | title | done | priority | project | creator | last changer | version |
| -- | ----- | ---- | -------- | ------- | ------- | ------------ | ------- |
| 1 | Buy groceries | false | high | Errands | real-owner@example.com | real-owner@example.com | 2 |
| 2 | Fix the leaking tap | true | normal | Home | real-owner@example.com | real-owner@example.com | 2 |
| 3 | Renew passport | false | high | (none) | real-owner@example.com | real-owner@example.com | 2 |
| 4 | Water the plants and herbs | false | low | Home | real-owner@example.com | real-colleague@example.com | 3 |
| 6 | Pick up dry cleaning | true | low | Errands | real-colleague@example.com | real-colleague@example.com | 2 |
| 7 | Clean the garage | false | normal | Home | real-colleague@example.com | real-colleague@example.com | 2 |
| 8 | Call the bank | true | normal | (none) | real-colleague@example.com | real-colleague@example.com | 2 |
| 9 | Book dentist appointment | false | low | (none) | real-colleague@example.com | real-colleague@example.com | 2 |

Totals: 8 todos, 5 open and 3 done (the API's `meta.counts` agree). Home 3, Errands 2, no project 3. Id 5 is absent because it was deleted.

Each todo's version is 2 or more because the add request carried only the title, and the project, priority and done values were set by a follow-up `PATCH`. That `PATCH` also set the last changer.
