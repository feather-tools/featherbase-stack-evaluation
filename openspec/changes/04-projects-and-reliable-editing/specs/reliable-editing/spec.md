# Reliable editing

## Purpose

Edits never silently overwrite someone else's, and never get lost or doubled.

## ADDED Requirements

### Requirement: Competing edits are caught
When someone else changed a todo after I opened it, my save MUST NOT silently overwrite theirs. I see their version next to mine, keep my text, and can save again deliberately.

#### Scenario: Someone saved first
- **WHEN** Sam and I both rename "Buy milk", and Sam saves first
- **THEN** my save is refused, I see Sam's title next to mine, and I can choose to save mine anyway

#### Scenario: Someone deleted it
- **WHEN** I save a todo that someone else has deleted
- **THEN** I'm told it no longer exists, my text is kept, and it isn't recreated

### Requirement: Failed saves can be retried
When a save fails, the app MUST tell me, keep what I typed, and let me retry without reloading.

#### Scenario: The server can't be reached
- **WHEN** my rename can't reach the server
- **THEN** I'm told it wasn't saved, my text is still there, and Retry saves it once the server is back

### Requirement: No duplicates from lost replies
When a save reached the server but its reply was lost, retrying MUST NOT create a duplicate.

#### Scenario: The reply is lost
- **WHEN** I add "Buy milk", it is saved but the reply never arrives, and I retry
- **THEN** there is exactly one "Buy milk"

### Requirement: An unavailable database is never hidden
When the database is unavailable, the app MUST say it can't save rather than pretend, and MUST work again once the database is back.

#### Scenario: The database goes away and returns
- **WHEN** the database stops while I use the app, and later comes back
- **THEN** my changes during the outage are refused with a message, and after it returns I can save again, with nothing earlier lost
