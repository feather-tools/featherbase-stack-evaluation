# Adonis — change 01 independent verification (2026-09-28)

Branch `claude/suspicious-wing-e59bb1` @ 62e7624, fresh clone in scratchpad.

| Step | Result |
|---|---|
| setup / build / check | exit 0 / 0 / 0 |
| worker's own tests | 17/17 |
| master suite (v1, pre-D32 contract) | 13/13 |
| retained DB after run | 0 rows; no stray disposable DBs |
| SIGTERM to server | exits in 0.1 s, port freed |

Timeline (transcript): assigned 09:37:01Z → DELIVERED 10:10:57Z = 33m56s wall.
Tool time ≈ 15.5 min (setup-type ≈ 2.8). Tokens: out 281k, cache read 51.5M.
Owner interaction: one question ("explain" Inertia remark).

## Probes beyond both suites (disposable DB)

| Input | Result |
|---|---|
| title "  padded  " | 201, kept verbatim (worker disabled Adonis's default trim) |
| title "" | 201 (API allows; UI blocks — worker interpretation) |
| missing / numeric title | 422 with VineJS error |
| title containing U+0000 | **500, response body leaks the SQL statement** |
| title with lone surrogate \ud800 | **201 echoes input, but stored/read back as U+FFFD** |
| internal newline | 201 verbatim |
| 100k chars / 2M chars | 201 / 413 |
| extra fields (id, done) | ignored, 201 |
| PUT /api/todos/1 | 200, acts as rename |
| non-numeric / negative id | 404 (route constraint) |

Process finding: during development the worker left a dev watcher running
against the real database and wrote one row into `todo_adonis`, then deleted it.
