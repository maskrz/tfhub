# TFHub – Data Model

**Status:** Initial version  
**Version:** 1.1
**Project:** Track & Field Hub

## 1. Overview

This document describes the data model used by TFHub.

The application data model consists of athlete, test, test-result, official competition-result, user, training-group, and training-session entities:

- `Athlete` – an athlete managed by the coach.
- `Test` – a definition of an athletic performance test.
- `TestResult` – a recorded result of an athlete performing a test.
- `CompetitionEvent` – a managed athletics discipline used for official competition results.
- `CompetitionResult` – a competition result stored separately from TFHub test results, with source and source metadata.
- `CompetitionSyncRun` – the status and outcome of an administrator-triggered PZLA synchronization.
- `User` – login account, display name, roles, and active status.
- `TrainingGroup` – current athlete group and coach access scope.
- `Training` – a persisted session with TEMPO group assignment or FREE_TEXT group/individual-athlete assignment, plus type-specific training data.

There is no public registration. Account management, training-group management, and athlete CRUD remain separate use cases.

## 2. Entity Relationship Diagram

```mermaid
erDiagram
    USERS {
        bigint id PK
        varchar username UK
        varchar password_hash
        varchar first_name
        varchar last_name
        boolean active
        timestamptz created_at
        timestamptz password_changed_at
    }

    TRAINING_GROUPS {
        bigint id PK
        varchar name
        bigint main_trainer_id FK
    }

    USER_ROLES {
        bigint user_id PK, FK
        varchar role PK
    }

    TRAINING_SESSIONS {
        bigint id PK
        bigint training_group_id FK "nullable for ATHLETES mode"
        varchar training_type
        varchar assignment_type
        varchar status
    }

    TRAINING_SESSION_ATHLETES {
        bigint training_session_id FK
        bigint athlete_id FK
    }

    USER_TRAINING_GROUP {
        bigint user_id FK
        bigint training_group_id FK
    }

    USER_ATHLETE_ACCESS {
        bigint user_id FK
        bigint athlete_id FK
    }

    TRAINING_GROUPS ||--o{ ATHLETES : contains
    TRAINING_GROUPS o|--o{ TRAINING_SESSIONS : group_assignment
    TRAINING_SESSIONS ||--o{ TRAINING_SESSION_ATHLETES : targets
    ATHLETES ||--o{ TRAINING_SESSION_ATHLETES : selected_for
    USERS ||--|{ USER_ROLES : has
    USERS }o--o{ TRAINING_GROUPS : coaches
    USERS ||--o{ TRAINING_GROUPS : main_trainer
    USERS }o--o{ ATHLETES : athlete_access
    ATHLETES ||--o{ TEST_RESULTS : has
    TESTS ||--o{ TEST_RESULTS : measures
    ATHLETES ||--o{ COMPETITION_RESULTS : has
    COMPETITION_EVENTS ||--o{ COMPETITION_RESULTS : classifies
    ATHLETES ||--o{ COMPETITION_SYNC_RUNS : synchronization

    ATHLETES {
        bigint id PK
        varchar first_name
        varchar last_name
        integer birth_year
        varchar gender
        boolean active
        bigint training_group_id FK "nullable"
        varchar pzla_id UK "nullable"
    }

    TESTS {
        bigint id PK
        varchar name
        varchar unit
        varchar category
        boolean higher_is_better
        boolean active
    }

    TEST_RESULTS {
        bigint id PK
        bigint athlete_id FK
        bigint test_id FK
        date result_date
        numeric value
        varchar type
    }

    COMPETITION_EVENTS {
        bigint id PK
        varchar name UK
        varchar pzla_name UK "nullable"
        varchar unit
        boolean active
    }

    COMPETITION_RESULTS {
        bigint id PK
        bigint athlete_id FK
        bigint event_id FK
        date result_date
        varchar original_mark
        numeric numeric_value
        varchar unit
        numeric wind
        integer season
        varchar season_type
        varchar source
        varchar source_fingerprint UK
    }

    COMPETITION_SYNC_RUNS {
        bigint id PK
        bigint athlete_id FK
        varchar sync_mode
        varchar status
        timestamptz requested_at
        timestamptz finished_at
        varchar error_code
    }
```

## 3. Authentication Account

The `users` table stores application login accounts. `User` is distinct from `Athlete`; roles belong to the account and are stored in `user_roles` (`user_id`, `role`), one row per role.

| Field | Database type | Required | Description |
|---|---|---|---|
| id | BIGINT | Yes | Primary key, generated automatically |
| username | VARCHAR | Yes | Unique login name |
| password_hash | VARCHAR | Yes | Argon2id password hash; never a plaintext password |
| first_name | VARCHAR(100) | No | Required when an account is saved; null for accounts not edited since V25 |
| last_name | VARCHAR(100) | No | As `first_name` |
| active | BOOLEAN | Yes | Inactive accounts cannot authenticate or continue using an existing session |
| created_at | TIMESTAMP WITH TIME ZONE | Yes | Account creation time |
| password_changed_at | TIMESTAMP WITH TIME ZONE | Yes | Time the password was last changed |

The username must be unique case-insensitively after trimming leading and trailing whitespace; the application stores the trimmed username. Passwords are validated using the existing non-blank, maximum-1024-character rule and hashed with the configured Argon2id encoder. Account creation, editing, role-specific assignment, activation, deactivation, and administrator password reset are available through the ADMIN-only account-management API. Password hashes and plaintext passwords are never returned or logged.

The username's maximum length and case-normalization rules must be enforced consistently in the application and schema. The plaintext password must not be stored in PostgreSQL, configuration, environment variables, or logs.

## 3.1 TrainingGroup and memberships

`training_groups` contains an identity, required name, and required `main_trainer_id`. A deferred composite foreign key to `user_training_group` guarantees that the main trainer is one of the group's trainers; the role grants no extra access. `user_training_group` is a many-to-many join for coaches and groups; each pair is unique. `user_athlete_access` is a many-to-many association between accounts and athletes, also with unique pairs. An ATHLETE account must have exactly one linked athlete in this release, and an athlete may be assigned to at most one ATHLETE account. The existing relationship schema is retained; account-management service validation and serialized transactional updates enforce role/membership compatibility and these cardinality rules.

Administrators can create and edit groups, and delete a group only when no records reference it. Group names are not required to be unique. Deletion removes only the group's trainer memberships; it never removes or changes athletes, trainings, or imports.

V25 introduced multiple roles and main trainers. Existing administrators also received the COACH role. The first active administrator became the trainer of each group without an active trainer, and the active trainer with the lowest ID became the main trainer. The descriptive `coach_name` was dropped.

Account-management writes acquire a PostgreSQL transaction-scoped advisory lock before validating assignments or changing account roles/status or group trainers. Under that lock, the service verifies that the committed result still contains at least one active ADMIN. This serializes competing administrator updates without changing the existing schema.

## 4. Athlete

Represents an athlete whose performance is tracked by the application.

### 4.1 Fields

| Field | Database type | Required | Description |
|---|---|---|---|
| id | BIGINT | Yes | Primary key, generated automatically |
| first_name | VARCHAR(100) | Yes | Athlete's first name |
| last_name | VARCHAR(100) | Yes | Athlete's last name |
| birth_year | INTEGER | Yes | Year of birth |
| gender | VARCHAR(20) | Yes | Athlete's gender |
| active | BOOLEAN | Yes | Indicates whether the athlete is active |
| training_group_id | BIGINT | No | Current group; null means unassigned |
| pzla_id | VARCHAR(20) | No | Optional PZLA athlete ID, digits only and unique when present |

### 4.2 Gender

Stored as a string in the database.

Allowed Java enum values:

- `MALE`
- `FEMALE`

### 4.3 Constraints

- Primary key: `id`.
- Unique constraint: `(first_name, last_name, birth_year)`.
- `active` defaults to `true`.
- `training_group_id` references `training_groups.id` with restrictive deletion. A coach-created athlete must have a group chosen from the authenticated coach's assigned groups; administrators may leave the group null or assign any existing group.

### 4.4 Business rules

- Athletes may have any number of aliases, each at most 255 characters. `athlete_aliases` stores the display text and a database-generated canonical key. Canonicalization uses Unicode NFC, case-insensitive comparison, collapsed Unicode whitespace, and ignores a period after a single-letter initial; all other punctuation and Polish diacritics remain significant.
- Canonical aliases are unique per athlete. Among active athletes with a group, they are also unique within that group. Inactive and ungrouped athletes retain their aliases; activating or assigning an active athlete to a group must fail if a conflict would result. Database constraints and scope-maintenance triggers enforce these rules under concurrent writes.
- Case conversion uses the PostgreSQL database collation and the same database function for stored keys and import comparisons. A collation change requires checking and rebuilding canonical keys and indexes to avoid inconsistent comparisons.
- Athlete information can be edited.
- Athletes should not be physically deleted.
- An athlete can be deactivated by setting `active = false`.
- Deactivation must not delete or modify historical results.
- Inactive athletes remain available when viewing historical results.
- Inactive athletes should be excluded from active athlete lists by default.

The optional `pzla_id` is entered by an administrator or a coach of the athlete's group. The database enforces digits-only formatting and uniqueness for non-null values. Clearing the identifier disables PZLA synchronization but does not delete already imported historical results. Replacing it with a different identifier deletes all of the athlete's results with source `PZLA`, including manually edited ones, because they belong to another person; `MANUAL` results are kept.

Birth year is used instead of a full date of birth. Age-related statistics are based on the athlete's birth year.

## 5. Test

Represents a definition of an athletic performance test.

Examples:
- Standing long jump.
- 40-meter sprint.
- Medicine ball throw.

### 5.1 Fields

| Field | Database type | Required | Description |
|---|---|---|---|
| id | BIGINT | Yes | Primary key, generated automatically |
| name | VARCHAR(150) | Yes | Test name |
| unit | VARCHAR(10) | Yes | Canonical measurement unit |
| category | VARCHAR(30) | Yes | Test category |
| higher_is_better | BOOLEAN | Yes | Indicates whether a higher result is better |
| active | BOOLEAN | Yes | Indicates whether the test is active |

### 5.2 Categories

Stored as strings in the database.

Allowed Java enum values:

- `TIME`
- `DISTANCE`
- `SPEED`

Category describes the measurement type.

### 5.3 Units

Only the following canonical units are supported initially:

| Unit | Meaning |
|---|---|
| `s` | Seconds |
| `m` | Meters |
| `m/s` | Meters per second |

All results must be stored using the canonical unit defined by the test.

Examples:
- 40-meter sprint: seconds.
- Standing long jump: meters.
- Running speed: meters per second.

Time formatting is a frontend responsibility.

For example, a result of 2 minutes and 15 seconds is stored as `135.000` seconds, not as a formatted string.

### 5.4 Constraints

- Primary key: `id`.
- Test name must be unique case-insensitively after trimming leading and trailing whitespace, including inactive tests. PostgreSQL enforces this with a unique index on `lower(trim(name))`.
- `active` defaults to `true`.
- `higher_is_better` is defined individually for each test.

Examples:
- Sprint time: `higher_is_better = false`.
- Jump distance: `higher_is_better = true`.

### 5.5 Business rules

- Test definitions can be edited.
- Test names are unique across active and inactive tests, ignoring leading and trailing whitespace and letter casing.
- Tests with existing results must not be physically deleted.
- Such tests must be deactivated instead.
- Inactive tests must not be offered when recording new results by default.
- Historical results must remain accessible.

Changing a test's unit or category after results have been recorded requires special care because it may change the interpretation of historical data. Such changes should be prevented unless a deliberate data migration or correction is performed.

## 6. TestResult

Represents an individual result achieved by an athlete.

A result can originate from a training session or a competition.

### 6.1 Fields

| Field | Database type | Required | Description |
|---|---|---|---|
| id | BIGINT | Yes | Primary key, generated automatically |
| athlete_id | BIGINT | Yes | Reference to the athlete |
| test_id | BIGINT | Yes | Reference to the test |
| result_date | DATE | Yes | Date when the result was achieved |
| value | NUMERIC(12,3) | Yes | Numeric result in the test's canonical unit |
| type | VARCHAR(30) | Yes | Result origin |

### 6.2 Result types

Stored as strings in the database.

Allowed Java enum values:

- `TRAINING`
- `COMPETITION`

`TRAINING` represents a result recorded during training.

`COMPETITION` represents a result achieved during a competition.

No separate Competition entity is required initially.

### 6.3 Constraints

- Primary key: `id`.
- Foreign key: `athlete_id` references `athletes.id`.
- Foreign key: `test_id` references `tests.id`.
- `value` must be greater than zero.
- `result_date` stores a calendar date without time or timezone.

### 6.4 Business rules

- Results can be created, edited and deleted.
- Results must reference an existing athlete and test.
- Results must use the canonical unit of the selected test.
- Results must be positive numbers.
- New results can be recorded only for active athletes. Existing historical results for deactivated athletes remain accessible.
- New results can be recorded only for active tests. An existing result may retain its current inactive test during editing, but it cannot be changed to a different inactive test.
- Multiple results for the same athlete, test and date are technically allowed.
- The application does not enforce uniqueness of `(athlete_id, test_id, result_date)`.

## 7. Official Competition Results

Official results are not `TestResult` records. They are stored in the separate `competition_results` table so PZLA disciplines, original marks, wind, competition metadata, and import identity are not forced into the test-result model. The two data sets can later be queried together for a shared chart without losing their distinct source semantics.

### 7.1 CompetitionEvent

`competition_events` stores a unique discipline name, its unit, and active state. Events with results are retained and deactivated rather than deleted. Units are the event's canonical unit (`s`, `m`, `pkt`, or another explicitly supported unit); each competition result snapshots its unit so later catalog changes do not reinterpret historical values.

`pzla_name` is the discipline name used by PZLA. Synchronization looks an event up by it first and by the visible name second, so a renamed event keeps receiving its results. It is set on the first import, never changes on a rename, and is unique when present. All combined events (names containing `bój`) are imported in `pkt`.

### 7.2 CompetitionResult

Each row belongs to one athlete and one competition event. It stores the competition date as `DATE`, PZLA's original mark, an optional normalized numeric value, the snapshotted unit, optional wind, season and indoor/outdoor classification (for the current-season page, which has no such marker, the result date decides: April-October is `OUTDOOR`, otherwise `INDOOR`; re-synchronization corrects previously stored `UNKNOWN` values), competition name/location, round metadata, and source (`PZLA` or `MANUAL`). Place, ambiguous trailing PZLA columns, and field-event attempts are not stored.

For PZLA imports, `source_fingerprint` is unique per athlete and is used to upsert repeated rows and mark/wind corrections. `source_record_key` is retained when a stable source key can be derived. When one page lists the same discipline, meeting and date more than once without a series (for example a heat and a final), the position among those rows is part of the fingerprint, so each is stored. Manual rows have no source key or fingerprint. PZLA always wins: synchronization of a season overwrites manual edits of its imported results and restores deleted ones, and the user interface warns about it. No competition result operation modifies `test_results`.

### 7.3 CompetitionSyncRun

`competition_sync_runs` records current-season or full-history synchronization attempts, status, timestamps, and safe error code/message. A partial unique index allows at most one queued or running synchronization per athlete. A failed retrieval is recorded without applying a partial result set; imported rows are applied together only after all pages for that run have been retrieved and parsed. If the athlete's PZLA ID changed in the meantime, nothing is saved and the run fails with `PZLA_ID_CHANGED`. A run that does not fit in the work queue is reported as failed immediately (`WORKER_QUEUE_FULL`); group synchronization lists that athlete as skipped.

TLS handshake failures are not retried. A `PZLA_TLS_CERTIFICATE_INVALID` status indicates that Java could not validate the certificate chain; check the server-provided intermediate certificates and the JVM truststore. Certificate and hostname verification must remain enabled.

The PZLA HTTP client additionally trusts Certum Trusted Root CA and supplies the Certum DV TLS G2 R39 intermediate locally because the PZLA server omitted it during inspection. These public CA certificates are bundled under `src/main/resources/pzla/`; this does not change the JVM-wide truststore. The root SHA-256 fingerprint is `FE7696573855773E37A95E7AD4D9CC96C30157C15D31765BA9B15704E1AE78FD` and the intermediate fingerprint is `83C0A5A76844C840DFAF820FFD02ADF6573A26823EF6AF758A3384A0AC044083`. Review and update the certificates when the server chain changes, or remove this workaround when the server supplies a complete chain and the JVM trusts its root.

Only administrators manage events. Administrators and coaches of the athlete's group can start synchronization and manage competition results. Result reads use the existing athlete access scope: administrators have unrestricted access, coaches are limited to assigned groups, and athlete accounts can read only their own results.

## 8 Training Session Status

Each persisted training session has a required `training_type` column stored as `VARCHAR(20)`, constrained to `TEMPO` or `FREE_TEXT`. The Java enum values match. V13 defaults and backfills existing sessions to `TEMPO`; training type is immutable after creation.

V19 adds nullable `TEXT` equipment notes to FREE_TEXT sessions and import drafts. Notes preserve line breaks and are private to authorized coaches and administrators; they are not returned in training lists or athlete-facing responses. TEMPO sessions cannot store equipment. Existing rows remain null.

Training assignment is stored separately from type. TEMPO sessions always use `assignment_type = GROUP` and require `training_group_id`. FREE_TEXT sessions use either `GROUP` with one required group or `ATHLETES` with a null group and one or more rows in `training_session_athletes`. V16 defaults/backfills existing sessions to GROUP and preserves their group IDs. The row-level database checks reject invalid type/mode/group combinations; transactional service validation requires a non-empty, duplicate-free list of active athletes for ATHLETES mode and no athlete links for GROUP mode.

V21 permits photo imports of FREE_TEXT training to target one individual athlete instead of a group. `training_imports.athlete_id` and `training_group_id` are mutually exclusive restrictive foreign keys; TEMPO imports still require a group. The chosen target is immutable and acceptance creates an ATHLETES-mode session for that athlete. Coach access follows the athlete's current group, and the athlete must be active at upload and acceptance.

V27 adds `training_imports.rejected_at`, set only for REJECTED imports. A rejected import is permanently deleted 30 days later with its draft, attempts and stored photo; imports rejected before V27 count from the migration.

GROUP-mode FREE_TEXT visibility follows the athlete's current `athletes.training_group_id`, so changing group membership changes visibility immediately. ATHLETES-mode visibility is limited to the explicit `training_session_athletes` rows and does not change when those athletes move groups. Coaches can manage an athlete-assigned FREE_TEXT session only while currently assigned to at least one selected athlete's current group; administrators may view all sessions but not change them. Athlete accounts can list and retrieve only FREE_TEXT trainings visible through one of these assignment rules. TEMPO visibility is unchanged.

In the athlete's training list, a dated ATHLETES-mode FREE_TEXT session hides GROUP-mode FREE_TEXT sessions on the same date for that athlete, regardless of either session's status. Undated sessions do not override one another. This is a list selection rule, not an access restriction: authorized direct details remain available, and staff lists are unchanged.

Each persisted training session has a required `status` column stored as `VARCHAR(20)`, defaulting to `PLANNED` and constrained to `PLANNED` or `COMPLETED`. Sessions created directly start as `PLANNED`. An accepted import is `PLANNED` when undated and `COMPLETED` when dated. A completed session must have a date. The first successful dated UC-510 save changes a TEMPO session to `COMPLETED`, even when some segment executions remain `PENDING`; failed saves do not change it. A dated FREE_TEXT session may be marked completed without creating athlete participation records.

The training date is nullable for planned sessions and import drafts. A planned session can acquire or clear its date, except that a TEMPO session with non-PENDING executions must retain its date. Adding a date does not complete an existing plan. Undated accepted TEMPO imports may retain matched participants and PENDING executions; matched non-PENDING executions require a date. Dates in API responses may therefore be null.

The status describes workflow progress, not availability or authorization. Both planned and completed sessions remain accessible to authorized users and may be edited or corrected. There is no inactive training status; sessions are removed through the hard-delete operation.

Migration V5 replaces the legacy training-session `active` flag with `status`. The old flag cannot reliably identify whether UC-510 was previously saved, so existing sessions migrate to `PLANNED`.

The training list index is `(training_group_id, status, training_date DESC, id)`. Add an index for type filtering only if query-plan evidence shows it is needed.

## 9. Relationships

### 9.1 Athlete – TestResult

One athlete can have multiple test results.

Each test result belongs to exactly one athlete.

Deleting an athlete with existing results must be prevented.

### 9.2 Test – TestResult

One test can have multiple results.

Each test result belongs to exactly one test.

Deleting a test with existing results must be prevented.

### 9.3 Referential integrity

Foreign key constraints are enforced by PostgreSQL. Check constraints (V29) limit `athletes.gender`, `tests.category` and `test_results.type` to the values of the matching Java enums.

The database uses `ON DELETE RESTRICT` for both relationships.

An athlete has zero or one current training group. A coach may belong to multiple groups and a group may have multiple coaches. Reassignment changes current coach access only; it does not update, delete, or re-parent historical results.

## 10. Data Types and Precision

### 10.1 Numeric values

Test results use `NUMERIC(12,3)`.

This provides:
- Up to 12 total digits.
- Up to 3 decimal places.

Examples:
- `12.340`
- `135.000`
- `8.750`

The application must not store formatted values such as `2:15.00`.

### 10.2 Dates

Results use PostgreSQL `DATE`.

The corresponding Java type should be `LocalDate`.

No time or timezone information is stored.

### 10.3 Enumerations

Enum-like values are stored as VARCHAR columns.

Java enums provide application-level type safety.

Database columns are not PostgreSQL native enum types.

## 11. Database Schema Management

The current athlete, test, and result schema is created by Flyway migration:

`V1__create_initial_schema.sql`

The migration creates:

- `athletes`
- `tests`
- `test_results`

The authentication and training-group tables were introduced through `V3__add_users_and_training_groups.sql`; the migration adds a nullable athlete group reference and preserves existing athlete and result rows. The training-session hierarchy was introduced through `V4__create_training_domain_schema.sql`; `V5__replace_training_active_flag_with_status.sql` introduced the training workflow status. Athlete aliases are introduced in `V12__create_athlete_aliases.sql` without modifying existing athletes. Training deletion (UC-505) permanently removes the session-owned definitions, segments, participations, and executions in one transaction; its foreign keys remain restrictive, so the service deletes children in dependency order. Do not alter an already-applied migration. All future database modifications must be introduced through new Flyway migrations.

Existing applied migrations must not be modified.

Migration `V18__create_competition_results.sql` adds the optional athlete PZLA ID and the competition event, result, and synchronization-run tables. It preserves all existing `test_results`.

Migration `V28__add_competition_event_pzla_name.sql` adds `competition_events.pzla_name`, fills it for events with imported results, and changes imported combined events and their results from `s` to `pkt`.

Hibernate uses schema validation and must not modify the schema automatically.

## 12. Explicitly Excluded Entities and Capabilities

The following entities and capabilities are not part of the current model:

- Public registration or account-management UI
- A separate athlete group-reassignment UI
- A general competition entity; competition name and location remain metadata on each result
- TrainingPlan

They may be introduced later when supported by actual application requirements.

## 13. Future Extensions

The testing-session domain and its relationship to existing test results are
described separately in [Testing Sessions with Contact Mat](testing-sessions-design.md).
Migration V23 adds an optional, unique Contact Mat code to test definitions.

Potential future improvements include:

- Parent accounts and multiple athlete profiles per account.
- A common chart that presents normalized competition and TFHub test results together without merging their storage models.
- Performance history and analytics.
- Additional measurement units and test categories.

These extensions must not be implemented without an explicit requirement and corresponding model update.

---

**End of document**