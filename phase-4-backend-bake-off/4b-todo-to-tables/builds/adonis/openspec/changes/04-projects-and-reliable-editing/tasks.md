# Tasks

## 1. Projects
- [x] 1.1 Projects, moving todos, viewing by project with filters and counts, delete protection; with tests.
- [x] 1.2 Title rules for todos and projects; existing invalid titles listed, not changed; migration of the real database; with tests.
  (Migration tested on populated throwaway databases; running it on the real database is blocked, see docs/progress.md.)

## 2. Reliable editing
- [x] 2.1 Competing edits and deleted todos; with tests using two sessions.
- [x] 2.2 Retry after failure; no duplicates from lost replies; with tests that drop the reply.
- [x] 2.3 Database outage and readiness; with a test that stops and restarts the database.
  (The test's own database refuses connections and then accepts them again; the shared PostgreSQL server isn't stopped.)
