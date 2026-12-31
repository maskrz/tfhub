# Future improvements

Ideas that were left for later during the project review and the UI work (December 2026). Nothing here is approved: an item is discussed and its use case updated before work starts. Remove an item when it is done.

**Size:** S = small change, M = several files or a new endpoint, L = its own project.

## 4. Data safety

| # | Improvement | Why | Size |
| --- | --- | --- | --- |
| 4.2 | Record which PZLA ID each result came from | If a wrong ID is cleared and the right one is added later, the other person's results stay. Needs one database column. Declined in December 2026. | M |
| 4.3 | A rule for a trainer removing all of their own athletes from an individual training | The trainer then loses access to that training. | S |

## 5. Public access

| # | Improvement | Why | Size |
| --- | --- | --- | --- |
| 5.1 | Cloudflare Tunnel for access from outside | The application is reachable only on the Raspberry Pi itself. Nginx must then pass on the visitor's real address; otherwise 20 failed logins could block everyone (`docs/deployment/architecture.md`). | M |

## 6. Code

These change nothing for users, so do them when working in the same place.

| # | Improvement | Size |
| --- | --- | --- |
| 6.1 | Use services instead of other modules' repositories, as `docs/backend/architecture.md` requires. Known places: `AthleteService`, `FreeTextTrainingService`, `TrainingCompletionService`, `TrainingCreationService`, `TrainingImportDraftService`, `TrainingImportProcessingStateService`, `ActiveSessionFilter`, `SecurityConfiguration` | L |
| 6.2 | Move the SQL out of `AuthController` | S |
| 6.3 | One error style: tests and testing sessions still use `ResponseStatusException` | M |
| 6.4 | A lint command for the frontend; none is configured | S |
