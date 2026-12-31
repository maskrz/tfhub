# UC-406 Training Group Management

Administrators can list, create, edit, and delete training groups. Coaches and
athletes cannot use the management operations. `GET /api/training-groups/accessible`
returns groups the user may view (all for ADMIN, own for COACH).
`GET /api/training-groups/assigned` returns only groups the user trains, for
which they may change training data.

## Data and validation

- `name` is required, non-blank, and at most 150 characters.
- `trainerIds` contains one or more COACH accounts. Newly added trainers must be
  active. The assignment grants access to the group.
- `mainTrainerId` is required, must be one of `trainerIds` and must be active. A
  group always has exactly one main trainer, who has no additional permissions.
- A main trainer cannot be deactivated, lose the COACH role or leave the group
  until another main trainer is chosen (409, title `Main trainer required`).
- Group names need not be unique. Groups have no active/inactive status.

## API

All management endpoints require ADMIN and return `id`, `name`,
`mainTrainerId`, `trainers` (id, username, first and last name, active),
`athleteCount` (active athletes) and `canDelete` (false while any athlete, also
an inactive one, alias, training, import or testing session refers to the group). State-changing requests require CSRF protection.

| Method | Path | Success |
|---|---|---|
| GET | `/api/training-groups` | 200, list of groups |
| POST | `/api/training-groups` | 201, created group |
| PUT | `/api/training-groups/{id}` | 200, updated group |
| DELETE | `/api/training-groups/{id}` | 204 |

Invalid request fields return 400, an unknown group returns 404, and deletion
of a group referenced by any other record returns 409. Deletion must not cascade
or modify athletes, training sessions, imports, or other
records; the group's own trainer assignments are removed with it. The database's restrictive foreign keys enforce this even when a
reference is created concurrently.
