# UI conventions

## Purpose

How every screen behaves, whatever the feature.

## ADDED Requirements

### Requirement: Controls have plain names
Every control MUST have a name a screen reader can announce: "New todo title", "Add", "Done", "Rename", "Todo title", "Save", "Cancel", "Delete", "All", "Open" and "Done" (the filters may include their count).

#### Scenario: Find controls by name
- **WHEN** I look for the add field with a screen reader
- **THEN** it is announced as "New todo title"

### Requirement: Extras don't change what's specified
Polish beyond the spec MUST NOT change any specified behaviour.

#### Scenario: A theme toggle
- **WHEN** I switch the theme
- **THEN** every todo, filter and count behaves exactly as before
