# App layout and look

## Why

The app works but doesn't look or feel like a project-management tool: no
sidebar, no way to see where things live at a glance, and priority is
invisible. Give it a proper shell and a consistent, professional look before
the framework change builds on it.

## What Changes

- A top bar with starred projects as tabs, and a sidebar with My tasks, All
  tasks and every project.
- My tasks holds personal tasks (no project); All tasks shows everything.
- Projects page for creating projects; star a project to pin it as a tab.
- Priority is visible and one click changes it; tasks move between projects
  easily.
- One shared component library for a consistent look.

A clickable prototype the owner approved is in `prototype.html` in this change.

## Capabilities

### New Capabilities
- `app-layout`: The app's shell, views, starring, priority display and moving tasks.

### Modified Capabilities
- `projects`: Views are My tasks, All tasks and each project.

## Impact

Depends on `05-keyboard-and-ui-polish`. Adds per-person starred projects to
the data; nothing existing changes.
