# A declarative framework, then Milestones

## Why

Each new feature so far meant new tables, endpoints, forms and lists written
by hand. Rebuild the app so todos and projects are *described* by definitions
and run by a generic engine, with named hooks for anything the definitions
can't say. Then prove it by adding Milestones through definitions alone.

## What Changes

- Todos and projects are expressed as definitions (fields, rules, relations,
  lists and forms) run by a generic engine. Users see no difference.
- New definitions are migrated and activated without rebuilding the app; a bad
  definition is refused and the working app stays as it was.
- Custom behaviour attaches through named extensions registered outside the
  engine — at least a custom validator and a custom field presenter.
- Milestones are added to projects using only definitions and extensions.

## Data

- **Definition:** a resource's name; its fields (name, type, required,
  default, rules); its relations (to which resource, required or not, what
  happens on delete); its list (columns, filters, order) and form (fields,
  presenters); the named extensions it uses. Stored, versioned, and marked
  active or not.
- **Milestone:** title (1–200 characters after trimming, no line breaks —
  the project title rules), project (required). Title unique within its
  project, regardless of letter case.

## Rules at a glance

- Activation is explicit: migrate, then activate. A normal request never
  changes the schema.
- A definition that's invalid or names an unregistered extension is refused;
  the active app is untouched.
- The engine has no resource names in it; todos, projects and milestones are
  all definitions.
- A validator runs inside the save; if it rejects, nothing is saved.
- A project with milestones can't be deleted.

## Capabilities

### New Capabilities
- `milestones`: A project's list of milestones.

### Modified Capabilities
- `technical`: Definitions, activation and named extensions.

## Impact

Depends on `06-app-layout`. Existing data, API and behaviour
survive the rebuild unchanged. Existing projects start with no milestones.
Dates, assignments and linking todos to milestones are not part of this change.
