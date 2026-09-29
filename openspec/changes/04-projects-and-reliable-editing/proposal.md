# Projects and editing that doesn't lose work

## Why

A long list needs grouping. With several people on one list, edits must not
silently overwrite each other or vanish when the connection fails.

## What Changes

- Projects: create, rename, delete; put todos in a project, move them, take
  them out; view by project.
- Titles get clear rules, for todos and projects alike.
- Competing edits are caught, and failed or uncertain saves can be retried
  without losing typing or creating duplicates.

## Capabilities

### New Capabilities
- `projects`: Grouping todos into projects, and title rules.
- `reliable-editing`: Competing edits, failed saves, lost replies.

### Modified Capabilities
- `technical`: Readiness reflects the database.

## Impact

Depends on `03-task-priority-and-contracts`. Existing todos start without a
project.
