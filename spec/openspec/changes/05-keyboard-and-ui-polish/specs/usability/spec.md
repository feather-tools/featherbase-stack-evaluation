# Usability

## Purpose

Quick with a keyboard, clear about what's happening, usable everywhere.

## ADDED Requirements

### Requirement: Everything by keyboard
Every action MUST work by keyboard alone, in a sensible tab order, with focus always visible. After adding, saving, cancelling, deleting, retrying or resolving a conflict, focus MUST land on a sensible, enabled control, never on nothing.

#### Scenario: Work without a mouse
- **WHEN** I add a todo, rename one, cancel another rename and delete one, using only the keyboard
- **THEN** each action happens once, and after each I can carry on typing or tabbing without clicking

### Requirement: Feedback says what's happening now
The app MUST show only current feedback: a "Saved" or "Saving" message disappears once something newer happens, and errors appear next to the field they're about.

#### Scenario: A success, then a problem
- **WHEN** a save succeeds and my next one fails
- **THEN** I see only the failure, next to its field, with no leftover "Saved"

### Requirement: Works on any screen
The app MUST stay fully usable from 320 to 1440 pixels wide and at 200% zoom, with long titles, and without sideways scrolling or hidden actions.

#### Scenario: A phone with long titles
- **WHEN** I use the app 390 pixels wide with long titles
- **THEN** every action is visible and works

### Requirement: Screen readers can follow
Screen-reader users MUST be able to find every control by name, hear its state (for example done, or selected filter), and hear errors and outcomes once each.

#### Scenario: Hear an error
- **WHEN** a screen-reader user saves a title that's too long
- **THEN** the error is announced once and tied to the title field
