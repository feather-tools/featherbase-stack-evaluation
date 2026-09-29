# UI conventions

## Purpose

How every screen behaves, whatever the feature.

## ADDED Requirements

### Requirement: Controls have plain names
Every control MUST have a name a screen reader can announce: "New todo title", "Add", "Done", "Rename", "Todo title", "Save", "Cancel", "Delete", "All", "Open" and "Done" (the filters may include their count).

#### Scenario: Find controls by name
- **WHEN** I look for the add field with a screen reader
- **THEN** it is announced as "New todo title"

### Requirement: Problems are shown where I am
When something I did can't be saved, the app MUST tell me next to what I was editing, and keep what I typed.

#### Scenario: A save fails
- **WHEN** my rename can't be saved
- **THEN** I see why next to the title field, and my typed text is still there

### Requirement: Extras don't change what's specified
Polish beyond the spec MUST NOT change any specified behaviour.

#### Scenario: A theme toggle
- **WHEN** I switch the theme
- **THEN** every todo, filter and count behaves exactly as before
