# Technical

## Purpose

Technical behaviour users feel but wouldn't think to ask for.

## ADDED Requirements

### Requirement: The API needs sign-in too
The JSON API MUST refuse to show or change todos without a signed-in session, and the README MUST show how an HTTP client signs in and uses it.

#### Scenario: API without signing in
- **WHEN** an HTTP client lists todos without signing in
- **THEN** it is refused, and no todos are returned

### Requirement: Passwords are never exposed
A password MUST never appear in any response, and must not be stored as typed.

#### Scenario: Look for my password
- **WHEN** I sign up and then read every response the app sends me
- **THEN** my password appears in none of them
