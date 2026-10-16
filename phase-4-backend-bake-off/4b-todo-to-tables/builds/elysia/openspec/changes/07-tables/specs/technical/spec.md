# Technical

## Purpose

Technical behaviour users feel but wouldn't think to ask for.

## ADDED Requirements

### Requirement: Real tables in module schemas
Each table MUST be a real database table in its module's own schema, with real column types and constraints, so other tools can query it directly.

#### Scenario: Look in the database
- **WHEN** I create "Suppliers" in "Purchasing"
- **THEN** the database has a table for it in a schema for "Purchasing", with a column of the matching type for each field

### Requirement: Every table has an API
Every table MUST get the standard operations (list with filter, sort and paging; read; create; update; delete) through the JSON API, described in the published API document as soon as the table exists.

#### Scenario: Use a new table through the API
- **WHEN** a table is created
- **THEN** an HTTP client can add and list its rows using only the published document
