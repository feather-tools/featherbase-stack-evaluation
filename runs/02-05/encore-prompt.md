You are continuing a product in this git repository (your current working
directory), built with Encore.ts for the server and React with Vite for the
browser UI. Stay inside this repository and /Users/siraj/Desktop/NonDropBoxProjects/featherbase-stack-implementations/encore-harness; do not read
anything else on this machine.

Change 01 (basic todos) is built and accepted. Read README.md, ENGINEERING.md,
FRAMEWORK-USAGE.md and `openspec/changes/` to see where things stand, then
build changes **02, 03, 04 and 05, in that order, one at a time**. Do not
start change 06.

Your environment is in /Users/siraj/Desktop/NonDropBoxProjects/featherbase-stack-implementations/encore-harness/HARNESS.md. Before each commit, run
/Users/siraj/Desktop/NonDropBoxProjects/featherbase-stack-implementations/encore-harness/CHECKLIST.md.

Before change 02: start the app the production way against the real database
(`db.env`) and add a few todos through it: some done, one renamed, one deleted.
They stand for real users' data. Every later change must keep them, as its
specs say, and you prove it at each change (CHECKLIST step 8).

For each change:
1. Read its proposal and specs. Record the design in its design.md before
   building: framework facilities used, anything hand-rolled and why,
   trade-offs.
2. Write tests named after the spec scenarios, implement, make everything pass.
3. Run the checklist. Tick tasks.md, update README and FRAMEWORK-USAGE.md.
4. Commit on your current branch (don't push), then append a short entry to
   docs/progress.md: what was built, decisions, spec gaps, anything that was
   hard or surprising about the framework.

No one is available to answer questions. Where the spec is unclear, choose the
simplest reading that fits it, build that, and log it in
docs/spec-changes-for-upstream.md (the change, the question, your choice, a
proposed wording). Don't edit the spec files yourself.

After change 05, stop and report: how to start the app and sign in, what to
try for each change, the checklist results, spec gaps you logged, and known
gaps.
