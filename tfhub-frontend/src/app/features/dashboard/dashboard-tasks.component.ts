import { Component, DestroyRef, OnInit, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { EMPTY, Observable, catchError, finalize, take } from 'rxjs';
import { hasRole } from '../../core/auth/auth.model';
import { AuthService } from '../../core/auth/auth.service';
import { formatDate } from '../../shared/format';
import { TestingSession } from '../testing-sessions/testing-session.model';
import { TestingSessionsApiService } from '../testing-sessions/testing-sessions-api.service';
import { TrainingImportListItem } from '../training-imports/training-import.model';
import { TrainingImportsApiService } from '../training-imports/training-imports-api.service';
import { TrainingListItem } from '../trainings/training.model';
import { TrainingsApiService } from '../trainings/trainings-api.service';

const OVERDUE_LIMIT = 5;

/** One independently loaded list: a failure of one never hides the others. */
class TaskList<T> {
  readonly items = signal<T[] | null>(null);
  readonly loading = signal(false);
  readonly failed = signal(false);

  constructor(private readonly request: () => Observable<T[]>, private readonly destroyRef: DestroyRef) {}

  load(): void {
    if (this.loading()) return;
    this.loading.set(true);
    this.failed.set(false);
    this.request().pipe(
      take(1),
      catchError(() => {
        this.failed.set(true);
        return EMPTY;
      }),
      finalize(() => this.loading.set(false)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((items) => this.items.set(items));
  }
}

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** What is left to do: a running mat session, today's and overdue trainings and imports to check. */
@Component({
  imports: [RouterLink],
  selector: 'app-dashboard-tasks',
  styleUrl: './dashboard-tasks.component.scss',
  templateUrl: './dashboard-tasks.component.html',
})
export class DashboardTasksComponent implements OnInit {
  /** An empty list means all groups; trainings of single athletes have no group. */
  readonly groupIds = input<number[]>([]);

  private readonly trainingsApi = inject(TrainingsApiService);
  private readonly importsApi = inject(TrainingImportsApiService);
  private readonly sessionsApi = inject(TestingSessionsApiService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  readonly trainings = new TaskList<TrainingListItem>(() => this.trainingsApi.getAll(), this.destroyRef);
  readonly imports = new TaskList<TrainingImportListItem>(() => this.importsApi.getActive(), this.destroyRef);
  readonly sessions = new TaskList<TestingSession>(() => this.sessionsApi.list(), this.destroyRef);

  readonly formatDate = formatDate;
  private readonly today = localDateKey(new Date());

  private readonly planned = computed(() => (this.trainings.items() ?? []).filter((training) =>
    training.status === 'PLANNED' && this.inSelectedGroups(training.trainingGroup?.id)));
  readonly todayTrainings = computed(() => this.planned().filter((training) => training.trainingDate === this.today));
  readonly overdueTrainings = computed(() => this.planned()
    .filter((training) => training.canManage && training.trainingDate !== null && training.trainingDate < this.today)
    .sort((left, right) => right.trainingDate!.localeCompare(left.trainingDate!) || right.id - left.id));
  readonly shownOverdue = computed(() => this.overdueTrainings().slice(0, OVERDUE_LIMIT));
  readonly importsToCheck = computed(() => (this.imports.items() ?? []).filter((item) => item.canManage
    && (item.status === 'REVIEW_REQUIRED' || item.status === 'FAILED')
    && this.inSelectedGroups(item.trainingGroupId)).length);
  readonly runningSessions = computed(() =>
    (this.sessions.items() ?? []).filter((session) => session.canManage && session.status === 'ACTIVE'));

  ngOnInit(): void {
    this.trainings.load();
    // Only trainers can act on imports and sessions, so nobody else needs them here.
    if (hasRole(this.auth.currentUser(), 'COACH')) {
      this.imports.load();
      this.sessions.load();
    }
  }

  canComplete(training: TrainingListItem): boolean {
    return training.canManage && training.trainingType === 'TEMPO';
  }

  private inSelectedGroups(groupId: number | null | undefined): boolean {
    const selected = this.groupIds();
    return selected.length === 0 || (groupId != null && selected.includes(groupId));
  }
}
