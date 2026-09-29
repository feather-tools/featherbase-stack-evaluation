# Priority and a dependable API

## Why

People want to tell urgent work from routine work. The app also gains its
first change to data that already exists, and API users need a contract they
can rely on.

## What Changes

- Each todo has a priority: low, normal or high. Existing todos become normal.
- The API is published as an OpenAPI document and every request and response
  is checked against it.
- Schema changes run as a separate, repeatable migration step against the real
  database, keeping every existing todo.

## Capabilities

### New Capabilities
- `task-priority`: Priority on todos.

### Modified Capabilities
- `technical`: A published, enforced API contract; safe upgrades of existing data.

## Impact

Depends on `02-users`. The first change that must upgrade a populated database.
