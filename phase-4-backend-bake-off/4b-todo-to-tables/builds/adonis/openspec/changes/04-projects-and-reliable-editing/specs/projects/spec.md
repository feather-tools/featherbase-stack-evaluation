# Projects

## Purpose

Group todos into projects.

## ADDED Requirements

### Requirement: Manage projects
The app MUST let me create, rename and delete projects.

#### Scenario: Create a project
- **WHEN** I create the project "Home"
- **THEN** it appears in my projects

### Requirement: Put todos in projects
The app MUST let me put a todo in a project, move it to another, or take it out; a todo is in at most one project. Existing todos start without a project.

#### Scenario: Move a todo
- **WHEN** I move "Buy milk" from "Home" to "Errands"
- **THEN** it shows under "Errands", with its title, priority and done state unchanged

### Requirement: View by project
The app MUST let me view all todos, one project's todos, or todos without a project, combined with the All, Open and Done filters and their counts.

#### Scenario: One project's open work
- **WHEN** I choose "Errands" and "Open"
- **THEN** I see only open todos in "Errands", and the counts are for "Errands"

### Requirement: Keep projects that still have todos
The app MUST refuse to delete a project that still has todos, and tell me why.

#### Scenario: Delete a busy project
- **WHEN** I delete "Errands" while it has todos
- **THEN** it is not deleted, I'm told it still has todos, and nothing changes

### Requirement: Titles follow clear rules
Todo and project titles MUST be 1 to 200 characters after trimming, with no line breaks inside. Existing todos whose titles break the rules MUST be listed for me to fix, not changed or deleted silently.

#### Scenario: A title that's too long
- **WHEN** I enter a 201-character title
- **THEN** it isn't saved, I'm told why, and my text is still there to fix

#### Scenario: Emoji count as characters
- **WHEN** I enter a 200-character title that includes emoji
- **THEN** it is saved exactly as typed
