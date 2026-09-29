# Security

## Purpose

The app is safe to use with any input.

## ADDED Requirements

### Requirement: Text is shown as text
Anything I type MUST be shown exactly as typed and never run as code.

#### Scenario: A title with markup
- **WHEN** I add a todo titled `<b>bold</b><script>alert(1)</script>`
- **THEN** the list shows those characters literally, and nothing runs

### Requirement: Errors don't reveal internals
Error messages MUST NOT reveal internal details such as database statements or stack traces.

#### Scenario: A title the database can't store
- **WHEN** I add a todo whose title contains a NUL character
- **THEN** I'm told the title can't be saved, and the message shows nothing about the database
