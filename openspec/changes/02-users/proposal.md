# Users

## Why

People want to know who added or changed a todo. Accounts also prepare for
personal lists later.

## What Changes

- Sign up, sign in and sign out.
- You must be signed in to use the list.
- The list stays shared: everyone sees every todo, and each todo shows who
  created it and who last changed it.

## Capabilities

### New Capabilities
- `users`: Accounts and attribution on the shared list.
- `technical`: The API needs sign-in; passwords are never exposed.

### Modified Capabilities
None.

## Impact

Depends on `01-basic-todos`. Existing todos are kept; they have no creator.
Password reset, email verification and personal lists are not part of this
change.
