# Task priority

## Purpose

Tell urgent work from routine work.

## ADDED Requirements

### Requirement: Set a priority
The app MUST let me see and change each todo's priority: low, normal or high. A todo I add without choosing one is normal.

#### Scenario: Make it urgent
- **WHEN** I set "Buy milk" to high
- **THEN** the list shows it as high, and it keeps its title, done state and place in the list

#### Scenario: Add without choosing
- **WHEN** I add "Call Sam" without choosing a priority
- **THEN** it is normal

### Requirement: Existing todos become normal
Todos that existed before priority MUST become normal and otherwise stay exactly as they were.

#### Scenario: Upgrade my list
- **WHEN** the app is upgraded with my existing todos in it
- **THEN** every todo is still there with the same title, done state, creator and order, and each is normal
