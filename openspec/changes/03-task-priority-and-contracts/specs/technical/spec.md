# Technical

## Purpose

Technical behaviour users feel but wouldn't think to ask for.

## ADDED Requirements

### Requirement: A published API contract
The app MUST serve an OpenAPI 3.1 document describing every operation, its inputs, its responses and its errors, from which an ordinary HTTP client can use the whole API.

#### Scenario: Use the API from the document alone
- **WHEN** a client reads the published document
- **THEN** it can sign in, add, list, change and delete todos, and tell a bad request from a missing todo from a server error

### Requirement: The contract is enforced both ways
Every request MUST be checked against the contract, and a bad one rejected with a clear error and nothing saved. A response that would break the contract MUST become a server error, not bad data.

#### Scenario: A bad priority
- **WHEN** I send the priority "urgent"
- **THEN** I'm told it's not allowed, and nothing changes

#### Scenario: The server builds a bad response
- **WHEN** a bug makes the server produce a todo without a title
- **THEN** the client gets a server error, not the broken todo

### Requirement: Upgrades keep existing data
Schema changes MUST run as a separate migration step, never as a side effect of starting the app, and MUST keep every existing record. Running it again changes nothing; a failed run can be retried after the cause is fixed.

#### Scenario: Upgrade a populated database
- **WHEN** the migration runs against the real database with existing todos, and then runs again
- **THEN** every todo is kept, and the second run changes nothing
