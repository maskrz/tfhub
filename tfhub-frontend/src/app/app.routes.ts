import { Routes } from '@angular/router';
import {
  adminGuard,
  athleteProfileGuard,
  authenticatedGuard,
  coachGuard,
  homeGuard,
  staffGuard,
} from './core/auth/auth.guards';
import { unsavedChangesGuard } from './shared/unsaved-changes';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    canActivate: [homeGuard],
    loadComponent: () =>
      import('./features/dashboard/dashboard.page').then((module) => module.DashboardPage),
  },
  {
    path: 'login',
    loadComponent: () => import('./core/auth/login.page').then((module) => module.LoginPage),
    title: 'Logowanie',
  },
  {
    path: 'sessions',
    loadComponent: () =>
      import('./core/auth/session-management.page').then((module) => module.SessionManagementPage),
    canActivate: [authenticatedGuard],
    title: 'Zalogowane urządzenia',
  },
  {
    path: 'dashboard',
    loadComponent: () =>
      import('./features/dashboard/dashboard.page').then((module) => module.DashboardPage),
    canActivate: [staffGuard],
    title: 'Panel główny',
  },
  {
    path: 'tests',
    loadComponent: () =>
      import('./features/tests/test-management.page').then((module) => module.TestManagementPage),
    canActivate: [adminGuard],
    title: 'Definicje testów',
  },
  {
    path: 'training-groups',
    loadComponent: () =>
      import('./features/training-groups/training-groups.page').then(
        (module) => module.TrainingGroupsPage,
      ),
    canActivate: [adminGuard],
    title: 'Grupy treningowe',
  },
  {
    path: 'database-backups',
    loadComponent: () =>
      import('./features/database-backups/database-backups.page').then(
        (module) => module.DatabaseBackupsPage,
      ),
    canActivate: [adminGuard],
    title: 'Kopie zapasowe',
  },
  {
    path: 'competition-events',
    loadComponent: () =>
      import('./features/competition/competition-events.page').then(
        (module) => module.CompetitionEventsPage,
      ),
    canActivate: [adminGuard],
    title: 'Konkurencje PZLA',
  },
  {
    path: 'accounts',
    loadComponent: () =>
      import('./features/accounts/accounts.page').then((module) => module.AccountsPage),
    canActivate: [adminGuard],
    title: 'Konta',
  },
  {
    path: 'athletes/:id',
    loadComponent: () =>
      import('./features/athletes/athlete-profile.page').then(
        (module) => module.AthleteProfilePage,
      ),
    canActivate: [athleteProfileGuard],
    title: 'Profil zawodnika',
  },
  {
    path: 'athletes',
    loadComponent: () =>
      import('./features/athletes/athletes.page').then((module) => module.AthletesPage),
    canActivate: [staffGuard],
    title: 'Zawodnicy',
  },
  {
    path: 'results',
    loadComponent: () =>
      import('./features/results/results.page').then((module) => module.ResultsPage),
    canActivate: [staffGuard],
    title: 'Wyniki testów',
  },
  {
    path: 'testing-sessions/new',
    loadComponent: () =>
      import('./features/testing-sessions/testing-session-create.page').then(
        (module) => module.TestingSessionCreatePage,
      ),
    canActivate: [coachGuard],
    canDeactivate: [unsavedChangesGuard],
    title: 'Dodaj sesję z matą',
  },
  {
    path: 'testing-sessions/:id',
    loadComponent: () =>
      import('./features/testing-sessions/testing-session.page').then(
        (module) => module.TestingSessionPage,
      ),
    canActivate: [staffGuard],
    title: 'Sesja z matą',
  },
  {
    path: 'testing-sessions',
    loadComponent: () =>
      import('./features/testing-sessions/testing-sessions.page').then(
        (module) => module.TestingSessionsPage,
      ),
    canActivate: [staffGuard],
    title: 'Sesje z matą',
  },
  {
    path: 'training-imports/:id/review',
    loadComponent: () =>
      import('./features/training-imports/training-import-review.page').then(
        (module) => module.TrainingImportReviewPage,
      ),
    canActivate: [staffGuard],
    canDeactivate: [unsavedChangesGuard],
    title: 'Weryfikacja importu',
  },
  {
    path: 'trainings/new',
    loadComponent: () =>
      import('./features/trainings/training-create.page').then(
        (module) => module.TrainingCreatePage,
      ),
    canActivate: [coachGuard],
    canDeactivate: [unsavedChangesGuard],
    title: 'Dodaj trening',
  },
  {
    path: 'trainings/print',
    loadComponent: () =>
      import('./features/trainings/training-print.page').then((module) => module.TrainingPrintPage),
    canActivate: [authenticatedGuard],
    title: 'Podgląd wydruku treningów',
  },
  {
    path: 'trainings/:id',
    loadComponent: () =>
      import('./features/trainings/training-details.page').then(
        (module) => module.TrainingDetailsPage,
      ),
    canActivate: [authenticatedGuard],
    title: 'Szczegóły treningu',
  },
  {
    path: 'trainings/:id/free-text/edit',
    loadComponent: () =>
      import('./features/trainings/free-text-training-edit.page').then(
        (module) => module.FreeTextTrainingEditPage,
      ),
    canActivate: [coachGuard],
    canDeactivate: [unsavedChangesGuard],
    title: 'Edytuj trening ogólny',
  },
  {
    path: 'trainings/:id/edit',
    loadComponent: () =>
      import('./features/trainings/training-edit.page').then((module) => module.TrainingEditPage),
    canActivate: [coachGuard],
    canDeactivate: [unsavedChangesGuard],
    title: 'Edytuj trening',
  },
  {
    path: 'trainings/:id/complete',
    loadComponent: () =>
      import('./features/trainings/training-complete.page').then(
        (module) => module.TrainingCompletePage,
      ),
    canActivate: [coachGuard],
    canDeactivate: [unsavedChangesGuard],
    title: 'Uzupełnij trening',
  },
  {
    path: 'trainings',
    loadComponent: () =>
      import('./features/trainings/trainings.page').then((module) => module.TrainingsPage),
    canActivate: [authenticatedGuard],
    title: 'Treningi',
  },
  { path: '**', redirectTo: 'dashboard' },
];
