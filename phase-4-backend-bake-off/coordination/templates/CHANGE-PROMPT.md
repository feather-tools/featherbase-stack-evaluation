Continue building the product in this repository. Read README.md,
ENGINEERING.md and the OpenSpec changes under `openspec/changes/`; the
application built so far, its README and FRAMEWORK-USAGE.md describe where
things stand.

Work on change **{{CHANGE}}** now, and only that change.

1. Read the change's proposal, specs, design.md and tasks.md. Where the spec
   is unclear or seems wrong, raise it with me and propose a wording; edit
   the spec only after I agree.
2. Discuss the design with me before building: the framework facilities you
   intend to use, anything you would have to hand-roll and why, and the
   trade-offs. Record the agreed design in the change's design.md.
3. Use what your framework and its official ecosystem provide before writing
   your own; keep FRAMEWORK-USAGE.md current (each capability: native — which
   facility — or custom — and why).
4. Write tests for the change's behaviour, implement it, and make everything
   pass. Existing data in the application's real database must survive.
5. Update the README (setup, commands, HTTP operations) and tick tasks.md.
   Commit at stable points on your current branch. Do not push.

Your database login is in {{HARNESS_DIR}}/db.env. Stay inside this repository
and that folder.

When the change works end to end, tell me it is ready for review, with the
exact commands to install, migrate, build, check, test and start it.
