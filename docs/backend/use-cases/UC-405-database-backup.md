# UC-405 – Full Database Backup

This backup is independent of UC-403's XLSX business-data export. An ADMIN
can inspect its status and start an asynchronous run using
`GET /api/admin/database-backups` and `POST /api/admin/database-backups`.
The latter returns 202 when the job has started, or 409 when another database
backup is running. COACH and ATHLETE cannot access either endpoint.

Production schedules one run daily at 03:00 in the server's local timezone.
Each run uses PostgreSQL 17 `pg_dump` custom format with compression and checks
that the archive is nonempty and readable by `pg_restore --list`. It uploads
to the existing `tfhub-crypt` remote under `database-backups`, verifies the
remote size, and writes a verified marker. Only confirmed backups participate
in retention. After a successful run the newest backup of each of the last 30
days with a backup and of each of the last 12 such months is kept; the two
latest days keep all of theirs. Manual and scheduled backups are treated the
same, and days are counted in UTC. Failure before verification never triggers
retention, and the unconfirmed upload is removed from the remote. Failed or missed runs are not replayed automatically;
the next scheduled run proceeds independently, and an administrator may start
a manual run.

The database contains job status, last success, size and safe error text. The
status shows an error only when the most recent finished run reported one.
An interrupted job is marked failed on the next status request or job start.
The status count is the last known count recorded in the database; after
restoring an older database it may be stale until reconciled with remote
storage. Remote markers allow retention to recognize verified backups even
when the restored database lacks their job records.

The backup includes application tables, schema, sequences, constraints and
account password hashes. It does not include PostgreSQL cluster-wide roles,
server configuration, encryption secrets, or the training-import image
volume. Operators must retain and recover those separately. A listable dump
and matching upload size do not prove a successful restore; perform periodic
isolated restore tests.

Restore is deliberately an administrator-operated maintenance procedure,
not an in-app operation. The API cannot safely replace its own connected
database. See [deployment recovery](../../deployment/architecture.md).
