# UC-505 – Delete Training

## 1. Purpose

Permanently delete an existing training session and all data owned by that session.

Deletion is irreversible. It removes the training session, its definitions and segments, athlete participations, execution records, measured results, and spike-usage data.

## 2. Actors

- **ADMIN** – no access through this role; an administrator who also trains the group acts as its COACH.
- **COACH** – can delete a group-assigned training while currently assigned to its group, or an ATHLETES-mode FREE_TEXT training while assigned to at least one selected athlete's current group.

## 3. Preconditions

- The request is made by an authenticated user.
- The user has the COACH role.
- The training session exists.
- The requesting user is authorized to delete the training session.

## 4. Business Rules

### 4.1 Deletion

- Deletion permanently removes the training session, regardless of its status or whether it contains participant or execution data.
- All session-owned records are deleted in the same transaction:
  - Training definitions.
  - Training segments.
  - Athlete participations.
  - Segment executions, including measured results and spike usage.
- If an accepted training import is linked to the session, permanently delete that import and its owned draft, attempts, and source-image metadata as part of the same transaction. Remove its optimized image after commit; the existing image-storage recovery removes any orphan if filesystem cleanup fails.
- The operation must not delete or modify the associated training group, athletes, or their other data.
- For ATHLETES-mode FREE_TEXT, deletion also removes only the training's athlete-assignment links; it never deletes the selected athletes.
- Database foreign keys remain restrictive; the service deletes dependent records in dependency order rather than relying on cascading deletes.
- No tombstone or soft-deleted training record is retained.

### 4.2 Visibility After Deletion

- A deleted training session no longer appears in UC-501 results, including when `includeCompleted=true`.
- UC-504 returns not found for the deleted session.
- Deletion does not change the training group's assignment or any athlete's current group.
- An accepted import linked to the deleted session is no longer available for historical inspection.

## 5. Authorization Rules

- Only authenticated COACH users may delete training sessions.
- COACH can delete a group-assigned session only if its group is currently assigned to that coach.
- COACH can delete ATHLETES-mode FREE_TEXT only while currently assigned to at least one selected athlete's current group.
- Coaches with the same current access to all relevant groups have identical deletion permissions.
- Authorization does not depend on which coach created the training session.
- The backend derives the requesting user's identity and permissions from the authenticated security context.
- The backend must not rely on client-supplied user identifiers, roles, or group assignments.
- An inaccessible session and a nonexistent session produce the same not-found response.

## 6. API Contract

- **Method and path:** `DELETE /api/trainings/{trainingId}`
- **Request:** no request body.
- **Success response:** `204 No Content`.

## 7. Validation and Error Scenarios

- **Unauthenticated request:** access is rejected.
- **User without COACH role:** access is rejected.
- **Training ID is not a positive integer:** return HTTP 400.
- **Training session does not exist:** return HTTP 404.
- **Training session exists but COACH lacks current group/selected-athlete access:** return the same HTTP 404 as for a nonexistent session.
- **Unexpected server error:** report an appropriate error without exposing internal implementation details.
- Existing participants or execution records do not prevent deletion.

## 8. Transactional Consistency

- The training and linked-import database deletion is atomic.
- Delete segment executions and participations before segments and definitions, then delete the session.
- If any step fails, the transaction rolls back and the training and all its related data remain intact.
- Remove the linked import's optimized image after commit; if filesystem cleanup fails, the image-storage recovery process removes the orphan.
- Lock the training row while checking authorization and deleting, preventing concurrent training edits from leaving partial records.

## 9. Out of Scope

- Deleting training groups, athletes, accounts, or other training sessions.
- Modifying historical test results or athlete records outside this training session.
- Deleting unrelated OCR import records.
- Undo, restore, or reactivation.

## 10. Acceptance Criteria

1. ADMIN without the COACH role cannot delete a training session.
2. COACH can delete a group-assigned session only while assigned to its group, and ATHLETES-mode FREE_TEXT only while assigned to at least one selected athlete's current group.
3. Coaches assigned to the same group have identical deletion permissions.
4. Planned and completed sessions can be deleted.
5. Deletion permanently removes the session and every definition, segment, participation, and execution owned by it.
6. No associated training group, athlete, or unrelated data is deleted or modified; a linked accepted import and its owned data are deleted as specified above.
7. Deleted sessions no longer appear in planned-only or include-completed lists and cannot be retrieved by UC-504.
8. Sessions with recorded execution data can be deleted.
9. Inaccessible and nonexistent sessions produce the same not-found response.
10. The entire deletion is atomic; a failure leaves all session data intact.
11. Unauthorized users cannot delete training sessions.
