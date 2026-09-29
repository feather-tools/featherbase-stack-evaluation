# Technical

## Purpose

Technical behaviour users feel but wouldn't think to ask for.

## ADDED Requirements

### Requirement: Nothing changes for users after the rebuild
After the app is rebuilt on definitions, every earlier scenario MUST still pass, the API MUST answer as before, and the real data MUST survive unchanged.

#### Scenario: Upgrade the running app
- **WHEN** the populated app is upgraded to the definition-based version
- **THEN** every todo, project, user and priority is still there, and every earlier test still passes

### Requirement: Add a resource by definition
A new definition MUST, once migrated and activated, give the resource its API, its entry in the published API document, and its list and form in the browser, without code changes to the engine and without rebuilding the app.

#### Scenario: Activate Milestones
- **WHEN** the Milestones definition is migrated and activated on the running build
- **THEN** milestones can be managed in the browser and through the API, and the API document describes them

### Requirement: A bad definition is refused
Activating a definition that is invalid, or that names an extension nobody registered, MUST be refused with its name and the reason, and the app that was running MUST keep working.

#### Scenario: An unknown extension
- **WHEN** I activate a definition that uses the validator "no-such-validator"
- **THEN** activation is refused naming "no-such-validator", and todos, projects and milestones keep working

### Requirement: Named extensions
Custom behaviour MUST attach through named extensions registered outside the engine: at least a server validator and a browser field presenter. A validator that rejects a save MUST leave nothing half-saved; a presenter MUST keep the field's accessible name, keyboard use and error message.

#### Scenario: A custom validator rejects a save
- **WHEN** the milestone-title validator rejects a duplicate title
- **THEN** nothing is saved, through the browser or the API

#### Scenario: A custom field presenter
- **WHEN** a field uses a custom presenter
- **THEN** it can be used by keyboard, has its accessible name, and shows its error next to it
