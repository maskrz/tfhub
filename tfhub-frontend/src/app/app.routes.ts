import { Routes } from '@angular/router';
import { AthletesPage } from './features/athletes/athletes.page';
import { AthleteProfilePage } from './features/athletes/athlete-profile.page';
import { DashboardPage } from './features/dashboard/dashboard.page';
import { ResultsPage } from './features/results/results.page';
import { TestManagementPage } from './features/tests/test-management.page';
import { adminGuard, athleteProfileGuard, authenticatedGuard, coachGuard, homeGuard, staffGuard } from './core/auth/auth.guards';
import { LoginPage } from './core/auth/login.page';
import { SessionManagementPage } from './core/auth/session-management.page';

export const routes: Routes = [
  { path: '', pathMatch: 'full', canActivate: [homeGuard], component: DashboardPage },
  { path: 'login', component: LoginPage, title: 'Logowanie' },
  { path: 'sessions', component: SessionManagementPage, canActivate: [authenticatedGuard], title: 'Aktywne sesje' },
  { path: 'dashboard', component: DashboardPage, canActivate: [staffGuard], title: 'Panel główny' },
  { path: 'tests', component: TestManagementPage, canActivate: [adminGuard], title: 'Testy' },
  {
    path: 'training-groups',
    loadComponent: () => import('./features/training-groups/training-groups.page').then((module) => module.TrainingGroupsPage),
    canActivate: [adminGuard],
    title: 'Grupy treningowe',
  },
  {
    path: 'database-backups',
    loadComponent: () => import('./features/database-backups/database-backups.page').then((module) => module.DatabaseBackupsPage),
    canActivate: [adminGuard],
    title: 'Kopia bazy danych',
  },
  {
    path: 'competition-events',
    loadComponent: () => import('./features/competition/competition-events.page').then((module) => module.CompetitionEventsPage),
    canActivate: [adminGuard],
    title: 'Konkurencje zawodów',
  },
  {
    path: 'accounts',
    loadComponent: () => import('./features/accounts/accounts.page').then((module) => module.AccountsPage),
    canActivate: [adminGuard],
    title: 'Zarządzanie kontami',
  },
  { path: 'athletes/:id', component: AthleteProfilePage, canActivate: [athleteProfileGuard], title: 'Profil zawodnika' },
  { path: 'athletes', component: AthletesPage, canActivate: [staffGuard], title: 'Zawodnicy' },
  { path: 'results', component: ResultsPage, canActivate: [staffGuard], title: 'Wyniki' },
  {
    path: 'testing-sessions/:id',
    loadComponent: () => import('./features/testing-sessions/testing-sessions.page').then((module) => module.TestingSessionsPage),
    canActivate: [staffGuard],
    title: 'Sesja testowa',
  },
  {
    path: 'testing-sessions',
    loadComponent: () => import('./features/testing-sessions/testing-sessions.page').then((module) => module.TestingSessionsPage),
    canActivate: [staffGuard],
    title: 'Sesje testowe',
  },
  {
    path: 'training-imports/:id/review',
    loadComponent: () => import('./features/training-imports/training-import-review.page').then((module) => module.TrainingImportReviewPage),
    canActivate: [staffGuard],
    title: 'Weryfikacja importu',
  },
  {
    path: 'trainings/new',
    loadComponent: () => import('./features/trainings/training-create.page').then((module) => module.TrainingCreatePage),
    canActivate: [coachGuard],
    title: 'Dodaj trening',
  },
  {
    path: 'trainings/print',
    loadComponent: () => import('./features/trainings/training-print.page').then((module) => module.TrainingPrintPage),
    canActivate: [authenticatedGuard],
    title: 'Podgląd wydruku treningów',
  },
  {
    path: 'trainings/:id',
    loadComponent: () => import('./features/trainings/training-details.page').then((module) => module.TrainingDetailsPage),
    canActivate: [authenticatedGuard],
    title: 'Szczegóły treningu',
  },
  {
    path: 'trainings/:id/free-text/edit',
    loadComponent: () => import('./features/trainings/free-text-training-edit.page').then((module) => module.FreeTextTrainingEditPage),
    canActivate: [coachGuard],
    title: 'Edytuj trening ogólny',
  },
  {
    path: 'trainings/:id/edit',
    loadComponent: () => import('./features/trainings/training-edit.page').then((module) => module.TrainingEditPage),
    canActivate: [coachGuard],
    title: 'Edytuj trening',
  },
  {
    path: 'trainings/:id/complete',
    loadComponent: () => import('./features/trainings/training-complete.page').then((module) => module.TrainingCompletePage),
    canActivate: [coachGuard],
    title: 'Uzupełnij trening',
  },
  {
    path: 'trainings',
    loadComponent: () => import('./features/trainings/trainings.page').then((module) => module.TrainingsPage),
    canActivate: [authenticatedGuard],
    title: 'Treningi',
  },
  { path: '**', redirectTo: 'dashboard' },
];
