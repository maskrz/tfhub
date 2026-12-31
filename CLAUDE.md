# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

TFHub (Track & Field Hub) is an athletics coaching application: athletes, tests and results, trainings, contact-mat testing sessions, and official competition results from PZLA. The UI is in Polish; code and API identifiers are in English.

- `tfhub-api/`: Spring Boot 4 / Java 21 backend, PostgreSQL 17, Flyway
- `tfhub-frontend/`: Angular 22 application (standalone components, Vitest)
- `ml/`: isolated Python project for read-only data analysis; it is not connected to the application (see `ml/README.md`)
- `docs/`: architecture, data model, security rules and use cases

## Commands

Commands use Bash syntax. In PowerShell use `.\mvnw.cmd` and `$env:DB_PASSWORD="..."`.

```bash
# Local database (127.0.0.1:5432), from the repository root; needs POSTGRES_PASSWORD in .env
docker compose up -d

# Backend, from tfhub-api/. Port 8080. Startup applies pending Flyway migrations to the local database.
DB_PASSWORD=<same password> ./mvnw spring-boot:run
./mvnw test                                        # needs Docker (Testcontainers), not the local database
./mvnw test -Dtest=SessionCookieTests              # one class
./mvnw test -Dtest='SessionCookieTests#methodName' # one method

# Frontend, from tfhub-frontend/. Port 4200, proxies /api to localhost:8080.
npm install
npm start
npm run build                                      # production build, including bundle budgets
npm test -- --watch=false
npm test -- --watch=false --include=src/app/core/auth/auth.guards.spec.ts

# ML, from ml/ with its virtual environment active
python -m pytest
```

GitHub Actions also runs `npm run lint` (ESLint) and `npm run format:check` (Prettier) in `tfhub-frontend/`; `npm run format` fixes the formatting. The backend has no lint command.

`./deploy.sh [commit]` deploys to the Raspberry Pi with `docker-compose.prod.yml` and is run there manually. It takes a backup but never rolls back the database. The version in the footer is counted from the `vX.Y.0` Git tags (see `docs/deployment/architecture.md`, Version).

## Project rules

`.github/copilot-instructions.md` holds the full conventions. The ones that most affect a change:

- Documentation is the source of truth for requirements and business rules. Before a feature, read `docs/backend/architecture.md`, `docs/backend/data-model.md`, `docs/security.md` and the matching use case (`docs/backend/use-cases/UC-*`, `docs/frontend/use-cases/FE-*`). Update them with the change.
- If requirements are missing or documents contradict each other, report it and ask; do not invent a rule.
- Changes to architecture, the data model, API contracts or dependencies need the owner's approval first.
- Keep changes within the requested scope and do not refactor unrelated code.
- Never edit an applied Flyway migration; add `V<next>__<description>.sql`. Hibernate only validates the schema.
- Athletes, and tests that have results, are deactivated rather than deleted. Historical results must be preserved.
- Do not commit or push unless asked.

## Backend architecture

A modular monolith under `pl.tfhub.api`, with one package per business area and `controller`, `service`, `repository`, `entity`, `dto` layers inside. A module should use another module's service, not its repository. Entities never leave the API; controllers return DTOs. Errors are mapped centrally in `common/exception/ApiExceptionHandler`.

### Authorization

Accounts hold any combination of `ADMIN`, `COACH` and `ATHLETE` (`user_roles`), and permissions add up. `docs/security.md` has the full table. In short:

- ADMIN manages accounts, groups, test definitions, PZLA events, backups and athlete records, but has **read-only** access to trainings, imports, results and testing sessions.
- COACH changes that data only for groups they train (`user_training_group`). Every group has exactly one main trainer, who has no extra permissions.
- ATHLETE reads their own data.

`SecurityConfiguration` only covers coarse URL rules. The real checks are in services through `common/authorization/AccessScopeService`, which separates reading (`requireAthleteAccess`, `effectiveGroupIds`) from changing data (`requireAthleteWriteAccess`, `requireGroupAssignment`) and from managing athlete records (`requireAthleteManagement`, `requireGroupManagement`). Using a read check on a write path gives administrators write access they must not have.

Responses carry `canTrain` or `canManage`, and the frontend uses these flags, not roles, to decide whether a record is editable.

Authentication is a server-side session cookie plus a CSRF token (`XSRF-TOKEN` / `X-XSRF-TOKEN`); there is no JWT.

Changes to accounts or group trainers must take `AccountMutationLock`. The main trainer is enforced by a deferred composite foreign key, so a group and its trainer assignment must be written in one transaction.

### Training photo import

`trainingimport/` is an asynchronous pipeline: upload and image normalization, a database-backed queue polled by a scheduler, recognition through the Gemini API (prompts in `src/main/resources/prompts/`), mapping to an editable draft, coach review, then acceptance into a normal training. Processing state, retries and stale-job recovery are stored in the database; image files are stored on disk under `tfhub.training-import.storage-path`.

### Other integrations

- `competition/pzla/` scrapes official results from PZLA HTML pages with request pacing and bundled CA certificates.
- `backup/` makes a full `pg_dump` backup daily or on request and uploads it with `rclone`.
- `testingsession/` stores contact-mat attempts and turns accepted ones into test results. A session belongs to its creator.

### Tests

Integration tests start PostgreSQL with Testcontainers. Create users and groups with `support/TestData`, which satisfies the role and main-trainer constraints; `TestData.headCoach()` is an administrator who also trains the groups it creates.

## Frontend architecture

`src/app/core` has authentication, guards and the page layout; `features/<area>` has pages with their API services and models next to them; `shared` has reusable controls such as the select dropdowns. State is kept in signals and services, with no state library.

Role helpers are in `core/auth/auth.model.ts` and route guards in `core/auth/auth.guards.ts`. `AthletesApiService.getAll()` returns every visible athlete, while `getTrainable()` returns only active athletes the user may add data for.

Follow `docs/frontend/ui-guidelines.md` (in Polish) for layout, colours and wording.
