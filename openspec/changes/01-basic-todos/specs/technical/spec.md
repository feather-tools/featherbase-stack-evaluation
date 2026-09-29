# Technical

## Purpose

Technical behaviour users feel but wouldn't think to ask for.

## ADDED Requirements

### Requirement: Errors don't reveal internals
Error messages MUST NOT reveal internal details such as database statements or stack traces.

#### Scenario: A title the database can't store
- **WHEN** I add a todo whose title contains a NUL character
- **THEN** I'm told the title can't be saved, and the message shows nothing about the database

### Requirement: Everything is available as a JSON API
Everything the browser can do MUST also be available through a JSON HTTP API, documented in the README.

#### Scenario: Use the list without the browser
- **WHEN** I follow the README's API usage with an ordinary HTTP client
- **THEN** I can add, list, rename, complete and delete todos
