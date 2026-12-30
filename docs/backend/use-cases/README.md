# Use Cases

**Version:** 1.1

This document is the central catalog of use cases for TFHub.

Detailed specifications are maintained in separate files in this directory.

## Status Definitions

- **Planned** – identified, not yet specified.
- **Specified** – detailed specification approved.
- **In Progress** – implementation has started.
- **Implemented** – implementation completed.
- **Verified** – implementation verified through automated tests and/or documented manual acceptance tests.

---

## 1. Athlete Module

Manages athlete records and their active status.

| ID     | Use Case | Description | Status |
|--------|---|---|---|
| UC-001 | Add Athlete | Create a new athlete. | Implemented |
| UC-002 | Get Athlete | Retrieve one athlete by ID, including inactive athletes. | Implemented |
| UC-003 | Search Athletes | Retrieve athletes with optional status filtering and name search. | Implemented |
| UC-004 | Update Athlete | Update an athlete's personal information. | Implemented |
| UC-005 | Change Athlete Status | Activate or deactivate an athlete. | Implemented |
| UC-006 | Athlete Profile Data | Retrieve athlete test-result profile data. | Implemented |

Detailed specifications:
- [UC-001 Add Athlete](UC-001-add-athlete.md)
- [UC-002 Get Athlete](UC-002-get-athlete.md)
- [UC-003 Search Athletes](UC-003-search-athlete.md)
- [UC-004 Update Athlete](UC-004-update-athlete.md)
- [UC-005 Change Athlete Status](UC-005-change-athlete-status.md)
- [UC-006 Athlete Profile Data](UC-006-athlete-profile.md)

Running training history for an athlete is specified separately in
[UC-511 Athlete Running Training History](UC-511-TRN-athlete-training-history.md).
Training bulk actions and print data are specified in
[UC-512 Bulk Training Actions and Print Data](UC-512-TRN-bulk-actions-print.md).

## 2. Test Module

Manages the catalogue of performance tests used to evaluate athletes.

| ID     | Use Case | Description | Status |
|--------|---|---|---|
| UC-101 | Add Test | Create a new test definition. | Implemented |
| UC-102 | Get Test | Retrieve one test by ID. | Implemented |
| UC-103 | Search Tests | Search tests using optional criteria. | Implemented |
| UC-104 | Update Test | Update a test's definition, such as its name or measurement settings. | Implemented |
| UC-105 | Change Test Status | Activate or deactivate a test. | Implemented |

Detailed specifications:
- [UC-101 Add Test](UC-101-add-test.md)
- [UC-103 Search Tests](UC-103-search-test.md)

Business rules:
- Each test has a name, unit, category and information indicating whether higher values are better.
- Tests with existing results must not have their measurement unit or category changed in a way that would reinterpret historical results.
- Tests are deactivated instead of physically deleted.

## 3. Result Module

Manages individual athlete performance results, including single and group data entry.

| ID     | Use Case | Description | Status |
|--------|---|---|---|
| UC-201 | Add Result | Record one athlete's result for a selected test and date. | Implemented |
| UC-202 | Add Multiple Results | Record results for multiple athletes in one operation, using a shared test and date. | Implemented |
| UC-203 | Get Result | Retrieve one result by ID. | Implemented |
| UC-204 | Get Results | Retrieve results with optional filters, such as athlete, test, date range and result type. | Implemented |
| UC-205 | Update Result | Modify an existing result. | Implemented |
| UC-206 | Delete Result | Delete an existing result. | Implemented |

Business rules:
- A result belongs to exactly one athlete and one test.
- A result contains a date, numeric value and type (`TRAINING` or `COMPETITION`).
- Multiple results for the same athlete, test and date are technically allowed.
- Group entry uses one selected test and date, with individual values assigned to athletes.
- Adding multiple results should be handled as one operation: either all valid results are saved or none are saved.
- Results can be edited and deleted.

## 4. Statistics Module

Provides read-only dashboard aggregates and club records.

| ID | Use Case | Description | Status |
|---|---|---|---|
| BE-STAT-001 | Dashboard Statistics | Retrieve dashboard overview data and club records. | Implemented |

Detailed specification:
- [BE-STAT-001 Dashboard Statistics](UC-301-dashboard-stats.md)

## 5. Account Management Module

Administrators manage application accounts and their existing group/athlete assignments.

| ID | Use Case | Description | Status |
|---|---|---|---|
| UC-402 | Account Management | List, filter, create, update, activate, deactivate, and reset account passwords. | Verified |

Detailed specification:
- [UC-402 Account Management](UC-402-account-management.md)

## 5.1 Training Group Management

Administrators manage training groups as specified in
[Training Group Management](UC-406-training-group-management.md).

## 6. Authentication and Session Management

| ID | Use Case | Description | Status |
|---|---|---|---|
| UC-404 | Session Management | List and revoke an authenticated user's own sessions. | Verified |

Detailed specification:
- [UC-404 Session Management](UC-404-session-management.md)

## 7. Backup

| ID | Use Case | Description | Status |
|---|---|---|---|
| UC-403 | Business-data backup | Weekly and manual XLSX export. | Implemented |
| UC-405 | Full database backup | Daily and manual PostgreSQL backups. | Implemented |

Detailed specifications:
- [UC-403 Data Backup](UC-403-data-backup.md)
- [UC-405 Full Database Backup](UC-405-database-backup.md)

## 8. Testing Sessions

The contact-mat testing-session workflow is **implemented**; verification with
the real mat remains incomplete. Product decisions, the workflow and the API are
described in [Testing Sessions with Contact Mat](../testing-sessions-design.md).
There is no separate use-case file.

## 9. Trainings

| ID | Use Case | Status |
|---|---|---|
| UC-501 to UC-505 | List, create, edit, view and delete trainings | Implemented |
| UC-506 to UC-509 | Import a training from a photo | Implemented |
| UC-510 to UC-512 | Complete trainings, athlete history, bulk actions and print | Implemented |
| UC-513, UC-514 | Export and import trainings as JSON | Implemented |

## 10. Competition Results

Official results are synchronized from PZLA and can also be entered manually.
There is no separate use-case file; the data is described in the
[data model](../data-model.md) and access rules in [security](../../security.md).
