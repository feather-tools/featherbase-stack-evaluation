# App layout and look

## Why

The app works but doesn't look or feel like a project-management tool: no
sidebar, no way to see where things live at a glance, and priority is
invisible. Give it a proper shell and a consistent, professional look before
the framework change builds on it.

## What Changes

- A full-height sidebar (My tasks, All tasks, every project) and a top bar
  over the body only; starred projects as tabs at the top of the body.
- My tasks holds personal tasks (no project); All tasks shows everything.
- Projects page for creating projects; star a project to pin it as a tab.
- Priority is visible and one click changes it; tasks move between projects
  easily.
- One shared component library for a consistent look.

A clickable prototype the owner approved is in `prototype.html` in this change.

## Data

- **Star:** a person and a project they starred. One star per person per
  project; unstarring removes it; deleting a project removes its stars.
  Nothing else changes.

## Rules at a glance

- My tasks = tasks with no project. All tasks = every task, labelled with its
  project or "My tasks".
- Adding in My tasks or All tasks → no project; adding in a project → that
  project.
- Tabs = my starred projects only, at the top of the body, in the order I
  starred them; stars are per person and survive sign-out.
- One checkbox per row (done, round); the select box shows on hover/focus or
  while a selection is active.
- Sidebar counts are open tasks. Priority badge cycles Low → Normal → High → Low.
- Moving a task changes only its project.
- Account button = round avatar with initials (from the email); its menu shows
  the email, a light/dark switch and Sign out. Theme: light by default,
  remembered per browser (a cookie), rendered without a flash.

## Capabilities

### New Capabilities
- `app-layout`: The app's shell, views, starring, priority display and moving tasks.

### Modified Capabilities
- `projects`: Views are My tasks, All tasks and each project.

## Impact

Depends on `05-keyboard-and-ui-polish`. Adds per-person starred projects to
the data; nothing existing changes.
