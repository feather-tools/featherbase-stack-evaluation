# End-of-round checklist

Run when a change is accepted across the stacks in play.

1. Each stack: verification record (VERIFY) and traceability audit committed.
2. Each stack: accepted branch merged into `impl/<stack>`; session kept.
3. Spec edits from the round carried into `spec/` and logged in spec/CHANGELOG.md.
4. **Revisit the ENGINEERING.md sections** (SPEC-CONVENTIONS.md §2): split,
   merge or add? Cut any rule without evidence. Record the outcome in §7,
   even "no change".
5. **Revisit the conventions** (SPEC-CONVENTIONS.md §3–5): amend what the round
   contradicted.
6. Rewrite the next change in the plain style (diff against the previous
   version; list anything dropped for the owner).
7. Carry-forward data loaded into each retained database and backed up.
8. Archive the change once all stacks have accepted it.
