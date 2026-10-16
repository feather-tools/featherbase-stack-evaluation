# History: the owner's account

This is how the owner, Siraj Samsudeen, tells the story of choosing a stack
for Featherbase, phase by phase. It is based on his own account, given in
October 2026, and quotes him where his words are recorded. The evidence for
each phase is in its folder.

## Why any of this

Featherbase is a metadata-driven app platform: declare a table, get its
screens, API and rules for free, in the spirit of Frappe but with much
better UX. The owner started it to pull the Excel files of his
data-warehouse work into one place, and it grew from needs in real client
work for custom business systems that are quick to build. It echoes a
master-data system he built in 2000 to 2005, where XML config files
generated the whole application.

What he wants from a stack: something that scales well, and that lets AI
agents deliver most of the work. In his words, "agent familiarity and agent
ability not to make too many mistakes are the very key things".

## Phase 0: calmdo, December 2025

The same small to-do and project app was built in several stacks.

- **Rails** "went well, and the UI was good", with few bugs. He didn't
  choose it because he "didn't want to switch to a completely new
  language", and React was already doing well. Its folders were later
  deleted as not useful.
- **Phoenix LiveView** was his own stack at the time. But the agent "came up
  with a lot of bugs, and the UI was very messy".
- **React and Svelte** both produced very good UI. React won because he
  wanted a native app: React Native existed, and Svelte had no native
  option then.

React has stayed fixed since, "until there is a very good option". Svelte
would be revisited only if something very good appeared.

## January 2026: Supabase

He moved to Supabase, and found he could not set up end-to-end tests
without mocks. So he built his own testing libraries, modelled on Phoenix's
testing: prepare seed data, run real end-to-end tests with no mocks, then
wipe it.

## February to June 2026: Convex

He "dabbled with Convex for a very long time" and loved it. After talking
to users he moved back to Postgres, because more people already knew and
used it. The no-mock testing library was ported to Postgres in July.

## July 2026: Featherbase v1

The first Featherbase was built on React, Hono and Postgres. He let an
agent choose the stack, with one rule: it had to be JavaScript. It chose
Hono. He focused on the spec and on what the app did, not on reviewing the
code. Once he used it for real needs he found many bugs, and it became "too
difficult to modify and too difficult … to understand". So Featherbase is
being redone properly, and that is why this evaluation exists.

He also looked at Rust. A talk by DHH, whom he admires for his pragmatism,
made the case for Rust as a platform for agent-written code, and he likes
Rust as a language. He gave the same task to Loco and one or two other Rust
frameworks, informally; "they didn't do a good job". Nothing of that
attempt survives.

## Phase 1: AdonisJS, Elysia and Encore, September 2026

React being settled, the question became the backend. Three stacks built
the same product one change at a time, from to-dos up to runtime tables.

- **Encore** stopped after change 06. He decided to focus on Elysia and
  AdonisJS for the table changes. He had noted that Encore has nothing like
  Lucid or Drizzle, so there is no way to avoid raw SQL.
- **Elysia** got furthest: tables accepted, changing tables built.
- **AdonisJS** was still fixing grid bugs in the tables change when the
  phase ended.

## The paper assessment, 1 October 2026

A written assessment recommended Elysia. A same-day review weakened its
case and the advice swung to AdonisJS. Rather than settle it on paper, he
had the stacks build the real thing.

## Phase 2: Elysia, AdonisJS and Loco, October 2026

All three built the v2 Import feature from scratch, and all three were
accepted. He then tried each one himself:

- all three felt very similar in use;
- Loco surprised him by being neither buggy nor sluggish.

The recommendation is Elysia. Loco is dropped, mainly because the agent
loop costs too much in Rust (slow compiles, a huge build folder, more
severe bugs on the first pass), and static types help little when the
tables are created at run time.

## Where it stands now

- The front end is React, fixed for now.
- The backend is what is being decided: Elysia, to be confirmed against
  AdonisJS in a grid round next.
