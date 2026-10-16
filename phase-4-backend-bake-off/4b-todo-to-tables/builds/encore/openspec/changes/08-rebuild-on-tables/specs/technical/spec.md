# Technical

## Purpose

Technical behaviour users feel but wouldn't think to ask for.

## ADDED Requirements

### Requirement: Nothing changes for users after the move
After todos and projects move onto the table engine, every earlier scenario MUST still pass, the API MUST keep answering, and all existing data MUST survive unchanged.

#### Scenario: Upgrade the populated app
- **WHEN** the populated app is upgraded to run on the table engine
- **THEN** every todo, project, user, priority and star is still there, and every earlier test still passes

### Requirement: Milestones with no engine code
Milestones MUST be added by defining a table and, where needed, named extensions — with no change to the engine's code.

#### Scenario: Add Milestones
- **WHEN** the Milestones table is defined and activated
- **THEN** milestones work in the app and through the API, and the engine's code is unchanged

### Requirement: Named extensions, safely
Behaviour the table engine can't express MUST attach through named extensions registered in code and referenced by name. A definition naming an unregistered extension MUST be refused with its name, leaving the running app untouched; a validator that rejects a save MUST leave nothing half-saved.

#### Scenario: An unknown extension
- **WHEN** a table definition uses the validator "no-such-validator"
- **THEN** it's refused naming "no-such-validator", and everything else keeps working
