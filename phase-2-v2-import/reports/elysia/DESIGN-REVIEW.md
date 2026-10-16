# Elysia v2 design review (Fable), commit 3756dd6
Verdict: APPROVE WITH CHANGES.

Required before slice 1:
1. Parse and read the file outside the import transaction; set lock_timeout.
2. Progress writes vs the imports row lock (separate table, or touch imports last).
3. Duplicate keys across batches: one check over the whole set.
4. A row to fix re-reads every cell with its import's settings; add-or-update resolution.
5. A single saveIntoTable path that holds misfits and re-checks waiting rows.
6. The checker loads only the keys these rows name.

Required with the slices that need them:
7. Blocked-request wording; job rights re-check outcome.
8. Routes nested under the table so the macro guards every entry point.
9. Prove the process-death path; graceful stop.
10. Link foreign key on undo and trash.
11. Enforce at start: typed count, stale choices, stored settings.
12. One normalisation function, with a TS/SQL agreement test.

Optional: vendor the SheetJS tarball; Eden-typed errors; SSF date parts; a worker thread for plan; key NOT NULL; merge readTyped; a Queued state; query invalidation.

Spec questions: Q1, Q5, Q6, Q10, Q12, Q16–Q18, Q22 and Q23 are answered or the builder is right. Q2 follows the spec (edit). Owner calls, with the reviewer's recommendations: Q3 accept; Q4 accept; Q7 accept; Q8 tie-break (not the main sort); Q9 accept; Q11 accept; Q13 accept; Q14 accept (offer "Import into"); Q15 accept; Q19–Q21 accept; Q24 accept.
