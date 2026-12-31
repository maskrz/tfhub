import {
  Component,
  DestroyRef,
  OnInit,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { EMPTY, Observable, Subscription, catchError, finalize, take } from 'rxjs';
import { hasRole } from '../../core/auth/auth.model';
import { AuthService } from '../../core/auth/auth.service';
import { formatDate } from '../../shared/format';
import { TestingSessionSummary } from '../testing-sessions/testing-session.model';
import { TestingSessionsApiService } from '../testing-sessions/testing-sessions-api.service';
import { TrainingImportListItem } from '../training-imports/training-import.model';
import { TrainingImportsApiService } from '../training-imports/training-imports-api.service';
import { DueTrainings, TrainingListItem } from '../trainings/training.model';
import { TrainingsApiService } from '../trainings/trainings-api.service';

/** One independently loaded part: a failure of one never hides the others. */
class TaskLoader<T> {
  readonly data = signal<T | null>(null);
  readonly loading = signal(false);
  readonly failed = signal(false);

  private running: Subscription | null = null;

  constructor(
    private readonly request: () => Observable<T>,
    private readonly destroyRef: DestroyRef,
  ) {}

  load(): void {
    this.running?.unsubscribe();
    this.loading.set(true);
    this.failed.set(false);
    this.running = this.request()
      .pipe(
        take(1),
        catchError(() => {
          this.failed.set(true);
          return EMPTY;
        }),
        finalize(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((data) => this.data.set(data));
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

  readonly trainings = new TaskLoader<DueTrainings>(
    () => this.trainingsApi.getDue(localDateKey(new Date()), this.groupIds()),
    this.destroyRef,
  );
  readonly imports = new TaskLoader<TrainingImportListItem[]>(
    () => this.importsApi.getActive(),
    this.destroyRef,
  );
  readonly sessions = new TaskLoader<TestingSessionSummary[]>(
    () => this.sessionsApi.running(),
    this.destroyRef,
  );

  readonly formatDate = formatDate;

  readonly importsToCheck = computed(
    () =>
      (this.imports.data() ?? []).filter(
        (item) =>
          item.canManage &&
          (item.status === 'REVIEW_REQUIRED' || item.status === 'FAILED') &&
          this.inSelectedGroups(item.trainingGroupId),
      ).length,
  );

  constructor() {
    effect(() => {
      this.groupIds();
      untracked(() => this.trainings.load());
    });
  }

  ngOnInit(): void {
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
