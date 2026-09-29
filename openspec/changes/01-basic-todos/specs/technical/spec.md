# Technical

## Purpose

Technical behaviour users feel but wouldn't think to ask for.

## ADDED Requirements

### Requirement: Errors don't reveal internals
Error messages MUST NOT reveal internal details such as database statements or stack traces.

#### Scenario: A title the database can't store
- **WHEN** I add a todo whose title contains a NUL character
- **THEN** I'm told the title can't be saved, and the message shows nothing about the database
