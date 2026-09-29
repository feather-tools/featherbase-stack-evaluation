# Milestones

## Purpose

A project's list of significant outcomes.

## ADDED Requirements

### Requirement: Manage a project's milestones
The app MUST let me add, rename and delete milestones in a project. A milestone belongs to exactly one project and shows only in that project. Existing projects start with none.

#### Scenario: Add and rename a milestone
- **WHEN** I add "First release" to "Home" and rename it to "Public release"
- **THEN** "Home" lists "Public release", no other project lists it, and it's still there after a restart

### Requirement: Keep projects that still have milestones
The app MUST refuse to delete a project that still has milestones, and tell me why.

#### Scenario: Delete a project with a milestone
- **WHEN** I delete "Home" while it has milestones
- **THEN** it is not deleted, and I'm told it still has milestones

### Requirement: Milestone titles are unique within a project
The app MUST refuse a milestone title another milestone in the same project already has, regardless of letter case.

#### Scenario: A duplicate milestone
- **WHEN** "Home" has "Public release" and I add "public release"
- **THEN** it isn't saved, I'm told the title is taken, and my text is kept
