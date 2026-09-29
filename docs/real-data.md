# Real data

The real database (`DATABASE_URL` in the harness's `db.env`) stands for
real users' data. It was migrated and filled through the production start
(`npm run migrate`, `npm start`) on 2026-09-29, in change 03. Every later
change must keep it: CHECKLIST step 8 migrates it and compares it with the
baseline below.

## Account

| Email | Password |
| --- | --- |
| alex@example.com | real-9722bca18979 |

(A local test account on a local database, recorded so the list can be
opened in the app.)

## What was done through the app

1. Signed up as alex@example.com.
2. Added "Buy milk", "Walk the dog", "Pay rent", "Call the plumber",
   "Book the dentist".
3. Marked "Buy milk" done; marked "Pay rent" done and set it to high.
4. Renamed "Walk the dog" to "Walk the dog twice".
5. Deleted "Call the plumber".

## Baseline (after change 03, schema version 3)

```sql
SELECT id, title, done, priority, created_by, updated_by FROM todos ORDER BY id;
```

| id | title | done | priority | created_by | updated_by |
| --- | --- | --- | --- | --- | --- |
| 1 | Buy milk | t | normal | 1 | 1 |
| 2 | Walk the dog twice | f | normal | 1 | 1 |
| 3 | Pay rent | t | high | 1 | 1 |
| 5 | Book the dentist | f | normal | 1 | 1 |

`SELECT id, email FROM users` → `1 | alex@example.com`.

## After change 04 (schema version 4)

Migrated with `npm run migrate` (a second run: "nothing to do"). The
baseline query above returns the same four rows. The new columns: every
todo has `project_id` NULL and `version` 1; `projects` is empty.

## After change 05

No schema change: `npm run migrate` says "up to date at version 4; nothing
to do", and every row above is unchanged.
