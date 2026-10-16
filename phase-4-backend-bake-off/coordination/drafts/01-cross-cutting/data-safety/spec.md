# Data safety

## Purpose

What I saved stays saved.

## ADDED Requirements

### Requirement: Saved means stored
The app MUST only show a change as saved once it is stored in the database.

#### Scenario: Saved is really saved
- **WHEN** the app shows my new todo in the list
- **THEN** it is also there when I open the app in another browser

### Requirement: Starting never resets
Starting or restarting the app MUST NOT delete, reset or add todos.

#### Scenario: Restart twice
- **WHEN** the app is restarted twice
- **THEN** the list is exactly as it was, with no sample todos added
