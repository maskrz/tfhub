# UC-406 Training Group Management

Administrators can list, create, edit, and delete training groups. Coaches and
athletes cannot use the management operations. Existing
`GET /api/training-groups/accessible` behavior is unchanged.

## Data and validation

- `name` is required, non-blank, and at most 150 characters.
- `coachName` is optional and at most 150 characters. Blank values are stored as
  null; names are trimmed. The coach name is descriptive and does not create
  or alter a coach account or membership.
- Group names need not be unique. Groups have no active/inactive status.

## API

All management endpoints require ADMIN and return `id`, `name`, and nullable
`coachName`. State-changing requests require CSRF protection.

| Method | Path | Success |
|---|---|---|
| GET | `/api/training-groups` | 200, list of groups |
| POST | `/api/training-groups` | 201, created group |
| PUT | `/api/training-groups/{id}` | 200, updated group |
| DELETE | `/api/training-groups/{id}` | 204 |

Invalid request fields return 400, an unknown group returns 404, and deletion
of a group referenced by any other record returns 409. Deletion must not cascade
or modify athletes, coach memberships, training sessions, imports, or other
records. The database's restrictive foreign keys enforce this even when a
reference is created concurrently.
