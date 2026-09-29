You are building a product in this git repository (your current working
directory), using Elysia (on Bun) for the server and React with Vite for the browser
UI. Stay inside this repository and /Users/siraj/Desktop/NonDropBoxProjects/featherbase-stack-implementations/elysia-harness; do not read anything else on this
machine.

The product requirements are README.md, ENGINEERING.md and the OpenSpec
changes under `openspec/changes/`. There are six changes, built in order;
read them all for context, but work on change **01-basic-todos** now, and only
that change. Working conventions (framework-first, databases, accessible
names, ports) are in /Users/siraj/Desktop/NonDropBoxProjects/featherbase-stack-implementations/elysia-harness/HARNESS.md.

I'm following along and want to discuss decisions with you:

1. Where the spec is unclear or seems wrong, raise it with me and propose a
   wording. Edit the spec only after I agree, and log each agreed edit in
   docs/spec-changes-for-upstream.md so it can be carried to the shared spec.
2. Before building, walk me through your design: which Elysia (on Bun) starter kit or
   template and facilities you intend to use, anything you would hand-roll and why, and
   the trade-offs. Record what we agree in the change's design.md.
3. Then write tests for the change's behaviour, implement it, and make
   everything pass. Keep FRAMEWORK-USAGE.md current.
4. Update the README (setup, commands, HTTP operations) and tick tasks.md.
   Commit at stable points on your current branch. Do not push.

When the change works end to end, tell me it is ready for review, with the
exact commands to install, migrate, build, check, test and start it.
