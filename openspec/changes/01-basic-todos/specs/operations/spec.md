# Operations

## Purpose

Anyone can run, stop and restart the app safely.

## ADDED Requirements

### Requirement: Runs from the documented commands
The app MUST install, build, test and start on a clean machine using only the commands in its README.

#### Scenario: Fresh checkout
- **WHEN** I follow the README on a fresh checkout
- **THEN** the app starts and its tests pass

### Requirement: Stops cleanly
When asked to stop, the app MUST stop within a few seconds and free its port.

#### Scenario: Stop and start again
- **WHEN** I stop the app and start it straight away
- **THEN** it starts on the same port without error

### Requirement: Configured from the environment
The app MUST take its database connection from the environment, not from its code.

#### Scenario: Point at another database
- **WHEN** I start the app with a different database connection
- **THEN** it uses that database
