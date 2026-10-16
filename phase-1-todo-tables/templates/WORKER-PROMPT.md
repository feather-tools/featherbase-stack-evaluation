You are implementing a product in the repository at {{CLONE_DIR}}, on branch
{{BRANCH}}. Stay inside that folder and {{HARNESS_DIR}}; do not read anything
else on this machine.

Read README.md, ENGINEERING.md and `openspec/changes/{{CHANGE}}/` — these are
the product requirements. Implement change **{{CHANGE}}** only, following the
engineering requirements that apply from that change onward.

{{#if CONTINUING}}
The repository already contains the application built for earlier changes.
Read its README and FRAMEWORK-USAGE.md first. Existing data in the retained
database must survive your change.
{{/if}}

Your stack and delivery conventions are in {{HARNESS_DIR}}/CONTRACT.md;
your database login is in {{HARNESS_DIR}}/db.env.

No one is available to answer questions while you work: make the decisions
yourself. Where the requirements leave a product question open, choose, and
record the choice under "Interpretations" in your README.

Commit at stable points on {{BRANCH}}. Do not push.

When the application is runnable and you have run the acceptance suite, reply
with a message starting `DELIVERED`, listing: the exact commands to install,
migrate, build, check, test and start it; your own test and acceptance suite
results; and any check you believe is wrong or ambiguous.
