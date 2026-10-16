# Design

Record the design decisions before building:
- How each operation runs on the real table (the database facts in the
  evaluation's research/schema-changes.md — which changes are instant, which
  rewrite the table, "required from now on" as a constraint that holds for new
  and edited rows only).
- How a change, its data backfill and the table's definition are applied in
  one transaction.
- How the rehearsal runs without leaving anything behind.
- How labels, database names and stable column ids are kept apart, so views,
  filters, links and import mappings refer to ids.
- How the trash keeps removed columns and tables and clears them after 30
  days.
- How open grids learn that the design changed (a design version on each
  save).
- What the framework provided and what was hand-rolled.
