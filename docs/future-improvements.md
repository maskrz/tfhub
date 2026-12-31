# Future improvements

Ideas that were left for later during the project review and the UI work (December 2026). Nothing here is approved: an item is discussed and its use case updated before work starts. Remove an item when it is done.

**Size:** S = small change, M = several files or a new endpoint, L = its own project.

## 6. Code

These change nothing for users, so do them when working in the same place.

| # | Improvement | Size |
| --- | --- | --- |
| 6.1 | Use services instead of other modules' repositories, as `docs/backend/architecture.md` requires. Known places: `AthleteService`, `FreeTextTrainingService`, `TrainingCompletionService`, `TrainingCreationService`, `TrainingImportDraftService`, `TrainingImportProcessingStateService`, `ActiveSessionFilter`, `SecurityConfiguration` | L |
| 6.2 | Move the SQL out of `AuthController` | S |
| 6.3 | One error style: tests and testing sessions still use `ResponseStatusException` | M |
| 6.4 | A lint command for the frontend; none is configured | S |
