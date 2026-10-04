# Technical

## Purpose

Technical behaviour users feel but wouldn't think to ask for.

## ADDED Requirements

### Requirement: Readiness reflects the database
The app MUST report itself ready only when its database is reachable and migrated, so a load balancer or operator never sends users to an app that can't save.

#### Scenario: Database down
- **WHEN** the database is unavailable
- **THEN** the readiness check says not ready, and says ready again once the database is back
