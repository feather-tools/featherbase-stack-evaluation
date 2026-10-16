# Before you commit a change — self-check

An independent verifier runs these same checks after you report. Run them
yourself first, for the change you just built and everything before it.

1. **Fresh clone.** Clone your branch into a new temporary folder and follow
   the README in order, with nothing built beforehand: install, database
   setup, migrate, check, test. Everything passes, and `git status` is clean
   afterwards.
2. **Dev commands.** Start the README's development commands and load the UI;
   add a todo through it.
3. **API by hand.** Start the app as the README says, against a throwaway
   database where you can, and use the README's API instructions with an
   HTTP client. (No production hardening needed — development setup only.)
4. **Every scenario.** Each scenario of every change so far has a test named
   after it, asserting exact values. Also walk this change's scenarios in a
   real browser, finding controls only by their accessible names.
5. **Break it on purpose.** For three scenarios of this change, break the
   behaviour in your temporary clone and confirm its test fails. Restore.
6. **Bad input.** Malformed JSON, unknown routes and ids that can't exist get
   a 4xx, not a 500. No response anywhere reveals SQL, stack traces or other
   internals.
7. **One action, one effect.** Pressing a submit key or button twice quickly
   saves once.
8. **Real data survives.** Migrate the app's persistent database — `db.env`,
   or the framework's own local database if that's what the app uses — and
   confirm the data in it is all still there, unchanged except as the change
   says.
9. **Records.** design.md holds the design decisions and the "Built beyond the
   spec" list; tasks.md is ticked; FRAMEWORK-USAGE.md is current; spec gaps
   are in docs/spec-changes-for-upstream.md.
10. **Clean up.** Drop your throwaway databases, stop your servers, and use
    configured or free ports, never fixed ones.
