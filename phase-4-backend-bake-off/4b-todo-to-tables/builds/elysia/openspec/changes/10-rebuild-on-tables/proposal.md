# Rebuild project management on tables, then Milestones

## Why

Prove the table engine by moving the product onto it: todos and projects
become ordinary tables, the app keeps working exactly as before for users,
and Milestones is added with no code — just a table.

## What Changes

- Todos and projects are defined as tables in a "Projects" module (by
  definition file or on screen); the hand-written storage and screens retire.
- Everything users could do before still works the same, including the
  change-06 layout; existing data is carried over unchanged.
- Rules the table engine can't express (e.g. priority cycling, "a project
  with tasks can't be deleted", starring) attach as named extensions.
- Milestones are added as a table linked to projects, entirely through the
  engine.

## Data

- **Todo** and **Project** keep every field they have today, as table
  columns (Link to another table for project, Single choice for priority).
- **Milestone:** title (1–200 characters after trimming, no line breaks;
  unique within its project, regardless of letter case), project (Link,
  required).
- **Extension:** a name the table definition refers to; registered in code.

## Rules at a glance

- Users see no difference after the move; every earlier test still passes.
- The engine has no todo/project/milestone code in it.
- A definition naming an unregistered extension is refused; the running app
  is untouched.
- A validator that rejects a save leaves nothing saved.
- A project with milestones or tasks can't be deleted.

## Capabilities

### New Capabilities
- `milestones`: A project's list of milestones.

### Modified Capabilities
- `technical`: The product runs on the table engine; named extensions.

## Impact

Depends on `07-tables`, `08-change-tables` and `09-table-history`. Existing data migrates into the engine's tables.
