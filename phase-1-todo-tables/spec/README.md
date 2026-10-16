# Project management, from Todos to a declarative application

Start with a simple shared Todo list. Evolve it into a project-management application, then extract reusable application behavior into a framework and use that framework to add Milestones.

## Product evolution

These changes are ordered and cumulative. Each introduces only its own scope; later features are not prerequisites for the first working application. Existing data and behavior carry forward.

| Change | Product outcome |
| --- | --- |
| [1. Basic Todos](openspec/changes/01-basic-todos/proposal.md) | Add, rename, delete and complete todos; filter all/open/done with counts; todos are kept. |
| [2. Users](openspec/changes/02-users/proposal.md) | Sign up, sign in and out; one shared list that shows who created and last changed each todo. |
| [3. Priority and API contracts](openspec/changes/03-task-priority-and-contracts/proposal.md) | Priority on todos (existing become normal); a published, enforced API contract; migrations that keep existing data. |
| [4. Projects and reliable editing](openspec/changes/04-projects-and-reliable-editing/proposal.md) | Projects and title rules; competing edits caught; failed or lost saves retried without loss or duplicates. |
| [5. Everyday usability](openspec/changes/05-keyboard-and-ui-polish/proposal.md) | Keyboard and focus, current-only feedback, phone to desktop and 200% zoom, screen readers. |
| [6. App layout and look](openspec/changes/06-app-layout/proposal.md) | A project-management shell: My tasks, All tasks, projects in the sidebar, starred projects as tabs, visible priority, easy moves; shadcn/ui throughout. |
| [7. Tables from Excel or on screen](openspec/changes/07-tables/proposal.md) | A generic CRUD generator: tables from an Excel upload or an on-screen designer, in modules as schemas; Excel-like grid, type-aware forms, filters, comments. |
| [8. Change a table after it exists](openspec/changes/08-change-tables/proposal.md) | Add columns with defaults or a backfill, rename safely, change types with a rehearsal, remove to a trash; tables renamed, moved and deleted without losing data. |
| [9. Table history](openspec/changes/09-table-history/proposal.md) | Every design change to every table recorded — who, when, what, rows affected — with undo for the reversible ones. |
| [10. Rebuild on tables, then Milestones](openspec/changes/10-rebuild-on-tables/proposal.md) | Todos and projects move onto the table engine unchanged for users; Milestones added as a table. |

Each change contains a proposal, behavior specifications, technical design and implementation tasks. [Engineering requirements](ENGINEERING.md) describe shared constraints and when they begin to apply. The numbered changes describe planned product increments, not an already implemented application. `openspec/specs/` receives the implemented specifications through the normal OpenSpec lifecycle.

Personal lists — each person seeing only their own todos — are planned as a final change after Milestones. Guests, permissions, assignments, scheduling and task dependencies are not included; they can be introduced through subsequent product changes.

## Validate the documents

```sh
npm ci
npm run spec:check
```
