# Users

## Purpose

Know who is using the shared list and who did what.

## ADDED Requirements

### Requirement: Sign up
The app MUST let me create an account with an email and a password.

#### Scenario: Create an account
- **WHEN** I sign up with a new email and a password
- **THEN** I am signed in and see the list

#### Scenario: Email already used
- **WHEN** I sign up with an email that already has an account
- **THEN** no second account is created, and I'm told the email is taken

### Requirement: Sign in and out
The app MUST let me sign in with my email and password, and sign out.

#### Scenario: Sign in
- **WHEN** I sign in with the right password
- **THEN** I see the list

#### Scenario: Wrong password
- **WHEN** I sign in with the wrong password
- **THEN** I stay signed out and am told the email or password is wrong

### Requirement: Signed-in use only
The app MUST require me to be signed in to see or change todos.

#### Scenario: Not signed in
- **WHEN** I open the app without signing in
- **THEN** I am asked to sign in, and no todos are shown

### Requirement: Show who did what
The app MUST show, for each todo, who created it and who last changed it.

#### Scenario: Someone else changes my todo
- **WHEN** I add "Buy milk" and another person renames it
- **THEN** it shows me as creator and them as last changed by

#### Scenario: Todos from before accounts
- **WHEN** I look at a todo created before accounts existed
- **THEN** it keeps its title and done state and shows no creator
