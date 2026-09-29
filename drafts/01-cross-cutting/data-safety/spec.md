# Data safety

## Purpose

What I saved stays saved.

## ADDED Requirements

### Requirement: Saved means stored
The app MUST only show a change as saved once it is stored in the database.

#### Scenario: The database is unreachable
- **WHEN** I add a todo while the database can't be reached
- **THEN** I'm told it wasn't saved, and it isn't in the list after a reload

### Requirement: Starting never resets
Starting or restarting the app MUST NOT delete, reset or add todos.

#### Scenario: Restart twice
- **WHEN** the app is restarted twice
- **THEN** the list is exactly as it was, with no sample todos added
