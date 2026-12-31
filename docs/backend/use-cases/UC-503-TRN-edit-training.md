# UC-503 – Edit Training Plan

## 1. Purpose

Allow an authorized user to edit the plan of an existing training session, regardless of whether its status is `PLANNED` or `COMPLETED`: its name, date, definitions and segments. Athlete assignments and execution data are managed separately through UC-510 – Complete Training.

The operation preserves the training session's identity, group and historical execution associations.

For `FREE_TEXT` trainings, the same authorized service boundary supports editing the name, date, ordered free-text sections and assignment; tempo definitions and execution data are not accepted by that operation.

The FREE_TEXT editor also accepts optional multiline `equipment`. An omitted property preserves the existing note; explicit null clears it. The note remains private to authorized staff.

## 2. Actors and Preconditions

- **ADMIN** – no access through this role; an administrator who also trains the group acts as its COACH.
- **COACH** – can edit a group-assigned training only while currently assigned to its group; for ATHLETES-mode FREE_TEXT, only while currently assigned to at least one selected athlete's group.
- The requester is authenticated and has the COACH role.
- The training exists.

## 3. Business Rules

### 3.1 Training Session

- The training name and date may be changed.
- The training must retain a non-empty name. A date is optional for planned sessions, but cannot be cleared from a completed session or from a TEMPO session with non-PENDING executions. Adding a date does not change status.
- TEMPO group assignment is immutable and is not accepted as an editable request field.
- Training status does not restrict editing; completed training plans can still be corrected.
- The operation does not edit athlete assignments or execution status, results, or spike usage.

### 3.2 Authorization

- COACH can edit group-assigned trainings belonging to groups currently assigned to that coach.
- COACH can edit ATHLETES-mode FREE_TEXT only while currently assigned to at least one selected athlete's current group.
- All coaches assigned to a group have identical permissions.
- Permissions do not depend on who created the training.
- Authorization is evaluated from the authenticated user and current group assignments.

### 3.3 Definitions

- Definitions can be added, renamed, reordered and removed.
- Every training must contain at least one definition; every definition must have a non-empty name and at least one segment.
- Existing definition IDs must be preserved when retained.
- A definition can be removed only if none of its athlete executions has status `RECORDED`.
- Removing an eligible definition also removes its athlete assignments and their execution rows, including pending and other non-`RECORDED` executions. The frontend must clearly communicate this consequence before submission.
- Removing a definition must not affect data belonging to other definitions.

### 3.4 Segments

- Segments can be added, edited, reordered and removed within a definition.
- Each segment has a positive distance, a unique sequence number within its definition, and an optional non-negative rest period.
- Existing segment IDs must be preserved when retained; sequence numbers are ordering only.
- A segment with any `RECORDED` execution cannot be removed or have its distance changed.
- Rest and order may be changed regardless of execution status.
- Removing an eligible segment removes its associated execution rows for all participants, including pending and other non-`RECORDED` executions.
- Adding a segment creates a `PENDING` execution for each participant already assigned to that definition. This is derived data initialization, not an edit to existing execution values.

### 3.5 Historical Data

- The operation must not change existing execution status, measured result or spike usage.
- Reordering definitions or segments must preserve execution associations by stable IDs.
- Existing participants remain valid after their current training group changes.
- Any rejected modification must leave the entire training unchanged.

### 3.6 FREE_TEXT Training

- A FREE_TEXT training has at least one section. Each section has a user-editable title and content and a unique positive sequence number.
- Sections can be added, edited, removed and reordered. Section IDs belonging to the training are retained when the section remains.
- A FREE_TEXT training has no definitions, athlete participations or execution data; this operation cannot add any.
- The lifecycle status cannot be changed through the edit request.
- FREE_TEXT assignment may be changed between GROUP and ATHLETES or updated within the current mode. Exactly one group or one or more active athlete IDs must be supplied, never both.
- A FREE_TEXT training in ATHLETES mode can be viewed, edited, completed, exported, printed and deleted by any coach who currently trains at least one of its athletes.
- In ATHLETES mode, only active athletes from the coach's current groups may be added. Athletes already assigned may stay or be removed, even if they are inactive or have left the coach's groups.
- An ATHLETES-mode edit must keep at least one athlete, active or not, from the coach's current groups; otherwise the coach would lose access to the training. The request is rejected with 400 and nothing changes. A training that is no longer needed is deleted instead (UC-505).
- Assignment replacement is atomic with the section update; changing assignment does not create TEMPO participation or execution records.
- An authorized user can mark a dated planned FREE_TEXT training completed through `PATCH /api/trainings/{trainingId}/complete`; this does not add athlete participation or change the training's type.

## 4. API Contract

- **Method and path:** `PUT /api/trainings/{trainingId}`
- **Request:** training `name`, `trainingDate`, and the complete ordered `definitions` collection. Each definition contains nullable `id`, `name`, `sequenceNumber`, and `segments`; each segment contains nullable `id`, `sequenceNumber`, `distanceM`, and nullable `restAfterSeconds`.
- `trainingDate` may be null or omitted only when the session is planned and has no non-PENDING executions.
- The TEMPO request has no `trainingGroupId`, athlete assignments, or execution records. These values cannot be changed through this endpoint.
- A null definition or segment ID identifies a new item. Existing IDs identify retained items and must belong to this training/definition.
- **Response:** at least the updated training `id`.

The exact JSON DTO and error representation follow the backend API conventions.

FREE_TEXT uses `PUT /api/trainings/{trainingId}/free-text`; the request contains name, date, assignment type, either `trainingGroupId` or `athleteIds`, and the complete ordered sections collection. Section IDs are nullable for new sections and existing IDs must belong to this training. Its completion transition uses the separate `PATCH /api/trainings/{trainingId}/complete` endpoint.

## 5. Validation and Error Scenarios

- Reject unauthenticated users and users without COACH role.
- Reject a missing training; do not reveal an inaccessible training to an unassigned coach.
- Reject TEMPO plan edits of a FREE_TEXT training with 400.
- Reject edits to missing or inaccessible trainings and TEMPO edits that attempt to change the training group.
- Reject FREE_TEXT requests with both assignment targets, no valid target for the selected mode, duplicate IDs, or newly added athletes who are inactive, nonexistent or inaccessible to the coach.
- Reject blank names, invalid dates, an empty definitions collection, blank definition names, empty segment collections, invalid distances/rests, duplicate order numbers, or IDs outside the training.
- Reject removal of a definition with any `RECORDED` execution.
- Reject removal of a segment with any `RECORDED` execution or a change to its distance while such an execution exists.
- Validation or persistence errors must not leave partial changes.

## 6. Transactional Consistency

The full plan update, including any required creation/removal of derived `PENDING` execution rows, is atomic. If validation or persistence fails, no training or child data is partially modified.

## 7. Out of Scope

- Adding, removing or moving TEMPO athlete participations except as the unavoidable consequence of deleting an eligible definition.
- Editing athlete execution status, result or spike usage.
- Changing the training group, deleting trainings (UC-505), imports, templates and statistics.

## 8. Acceptance Criteria

1. ADMIN alone cannot edit; COACH can edit only while assigned to its group.
2. Name, date, definition names/order, segment distances/rest/order can be edited.
3. TEMPO group assignment cannot be changed. FREE_TEXT assignment can be changed only through its type-specific request and remains mutually exclusive.
4. Existing definition and segment IDs remain stable when items are retained or reordered.
5. A definition or segment with a `RECORDED` execution cannot be removed; a segment distance with a `RECORDED` execution cannot be changed.
6. Removing a definition with no `RECORDED` execution removes its assignments and associated executions; removing an eligible segment removes its executions.
7. Adding a segment initializes a `PENDING` execution for each existing participant in that definition.
8. Existing execution values are unchanged by plan edits.
9. All changes are atomic, and inaccessible trainings cannot be edited.
10. A coach can edit ATHLETES-mode FREE_TEXT only while assigned to at least one selected athlete's current group.
