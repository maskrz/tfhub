import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  EMPTY,
  Observable,
  Subscription,
  catchError,
  finalize,
  forkJoin,
  map,
  of,
  switchMap,
  tap,
  timer,
} from 'rxjs';
import { AthleteResponse } from '../athletes/athlete.model';
import { AthletesApiService } from '../athletes/athletes-api.service';
import { TestResponse } from '../tests/test.model';
import { TestsApiService } from '../tests/tests-api.service';
import {
  CreateMultipleResultsResponse,
  ResultFilters,
  ResultPage,
  ResultResponse,
  ResultRow,
  ResultType,
} from './result.model';
import { ResultsApiService } from './results-api.service';
import { ResultFormModalComponent } from './result-form-modal.component';
import { MultipleResultsFormModalComponent } from './multiple-results-form-modal.component';
import { DeleteResultConfirmationComponent } from './delete-result-confirmation.component';
import {
  TrainingGroup,
  TrainingGroupsApiService,
} from '../training-groups/training-groups-api.service';
import { hasRole } from '../../core/auth/auth.model';
import { AuthService } from '../../core/auth/auth.service';
import { MultiSelectDropdownComponent } from '../../shared/multi-select-dropdown.component';
import { completeDate, formatDate, formatValue } from '../../shared/format';
import { FilterBarComponent } from '../../shared/filter-bar.component';
import { TrashIconComponent } from '../../shared/trash-icon.component';
import { ListStateService } from '../../shared/list-state.service';
import { LoadMoreComponent } from '../../shared/load-more.component';
import { TYPING_PAUSE_MS } from '../../shared/paged-list';
import { TestTabsComponent } from '../../shared/test-tabs.component';

const GROUPS_PER_PAGE = 20;
const MAX_GROUPS_PER_REQUEST = 200;

interface SavedResultsList {
  filters: ResultFilters;
  groupCount: number;
  scrollY: number;
}

/** Results of one test on one day. */
interface ResultGroup {
  key: string;
  date: string;
  testName: string;
  results: ResultRow[];
}

@Component({
  imports: [
    FilterBarComponent,
    LoadMoreComponent,
    TestTabsComponent,
    TrashIconComponent,
    RouterLink,
    ResultFormModalComponent,
    MultipleResultsFormModalComponent,
    DeleteResultConfirmationComponent,
    MultiSelectDropdownComponent,
  ],
  selector: 'app-results-page',
  styleUrl: './results.page.scss',
  templateUrl: './results.page.html',
})
export class ResultsPage implements OnInit {
  private readonly loadedResults = signal<ResultResponse[]>([]);
  /** Number of all results that match the filters, also those not loaded yet. */
  readonly total = signal(0);
  readonly athletes = signal<AthleteResponse[]>([]);
  readonly tests = signal<TestResponse[]>([]);
  private readonly testsWithResults = signal<TestResponse[]>([]);
  /** Nothing can be shown yet. */
  readonly loading = signal(false);
  /** The visible list is being replaced, for example after a change of filters. */
  readonly refreshing = signal(false);
  readonly loadingMore = signal(false);
  readonly loadMoreFailed = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly query = signal('');
  readonly selectedAthleteId = signal('');
  readonly selectedTestId = signal('');
  readonly fromDate = signal('');
  readonly toDate = signal('');
  readonly selectedType = signal<ResultType | ''>('');
  readonly sortDirection = signal<'asc' | 'desc'>('desc');
  readonly isCreateFormOpen = signal(false);
  readonly selectedResult = signal<ResultRow | null>(null);
  readonly resultPendingDelete = signal<ResultRow | null>(null);
  readonly isMultipleCreateFormOpen = signal(false);
  readonly successMessage = signal<string | null>(null);
  readonly groups = signal<TrainingGroup[]>([]);
  readonly selectedGroupIds = signal<number[]>([]);
  private readonly auth = inject(AuthService);
  readonly canAddResults = computed(() => hasRole(this.auth.currentUser(), 'COACH'));
  /** Athletes whose results the current user may change. */
  readonly trainableAthletes = computed(() =>
    this.athletes().filter((athlete) => athlete.canTrain),
  );
  readonly results = computed<ResultRow[]>(() => {
    const athletes = new Map(this.athletes().map((athlete) => [athlete.id, athlete]));
    return this.loadedResults().map((result) => {
      const athlete = athletes.get(result.athleteId);
      return {
        ...result,
        athleteName: athlete
          ? `${athlete.firstName} ${athlete.lastName}`
          : `Zawodnik #${result.athleteId}`,
        canEdit: athlete?.canTrain ?? false,
      };
    });
  });
  /** The server orders the results and returns whole groups. */
  readonly resultGroups = computed(() => {
    const groups = new Map<string, ResultGroup>();
    for (const result of this.results()) {
      const key = `${result.resultDate}-${result.testId}`;
      const group = groups.get(key);
      if (group) group.results.push(result);
      else
        groups.set(key, {
          key,
          date: result.resultDate,
          testName: result.testName,
          results: [result],
        });
    }
    return [...groups.values()];
  });
  readonly canEditVisible = computed(() => this.results().some((result) => result.canEdit));
  readonly activeFilterCount = computed(
    () =>
      [
        this.selectedAthleteId(),
        this.selectedTestId(),
        this.fromDate() || this.toDate(),
        this.selectedType(),
      ].filter(Boolean).length,
  );

  private readonly api = inject(ResultsApiService);
  private readonly athletesApi = inject(AthletesApiService);
  private readonly testsApi = inject(TestsApiService);
  private readonly groupsApi = inject(TrainingGroupsApiService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly listState = inject(ListStateService);
  private readonly restored = this.listState.restore<SavedResultsList>('results');
  private resultsRequest: Subscription | null = null;
  private choicesLoaded = false;

  ngOnInit(): void {
    if (this.restored) this.applyFilters(this.restored.filters);
    this.destroyRef.onDestroy(() =>
      this.listState.save('results', {
        filters: this.filters(),
        groupCount: this.resultGroups().length,
        scrollY: this.listState.scrollY,
      } satisfies SavedResultsList),
    );
    this.loadResults({ groupCount: this.restored?.groupCount, scrollY: this.restored?.scrollY });
  }

  onQueryChange(query: string): void {
    this.query.set(query);
    this.loadResults({ delay: TYPING_PAUSE_MS });
  }

  onAthleteChange(event: Event): void {
    const select = event.target;
    if (select instanceof HTMLSelectElement) {
      this.selectedAthleteId.set(select.value);
      this.loadResults();
    }
  }

  onTestChange(event: Event): void {
    const select = event.target;
    if (select instanceof HTMLSelectElement) {
      this.selectedTestId.set(select.value);
      this.loadResults();
    }
  }

  onDateChange(event: Event, bound: 'from' | 'to'): void {
    const input = event.target;
    if (input instanceof HTMLInputElement) {
      if (bound === 'from') {
        this.fromDate.set(input.value);
      } else {
        this.toDate.set(input.value);
      }
      this.loadResults({ delay: TYPING_PAUSE_MS });
    }
  }

  onTypeChange(event: Event): void {
    const select = event.target;
    if (select instanceof HTMLSelectElement) {
      const value = select.value;
      if (value === '' || value === 'TRAINING' || value === 'COMPETITION') {
        this.selectedType.set(value);
        this.loadResults();
      }
    }
  }

  onGroupIdsChange(groupIds: number[]): void {
    this.selectedGroupIds.set(groupIds);
    this.loadResults();
  }

  toggleDateSort(): void {
    this.sortDirection.update((direction) => (direction === 'asc' ? 'desc' : 'asc'));
    this.loadResults();
  }

  retry(): void {
    this.loadResults();
  }

  resultTypeLabel(type: ResultType): string {
    return type === 'TRAINING' ? 'Trening' : 'Zawody';
  }

  readonly formatDate = formatDate;

  readonly formatValue = formatValue;

  hasActiveFilters(): boolean {
    return Boolean(
      this.query().trim() || this.activeFilterCount() > 0 || this.selectedGroupIds().length > 0,
    );
  }

  openCreateForm(): void {
    this.successMessage.set(null);
    this.isCreateFormOpen.set(true);
  }

  closeCreateForm(): void {
    this.isCreateFormOpen.set(false);
    this.selectedResult.set(null);
  }

  /** Coaches do not receive inactive tests, so tests of old results are added. */
  testFilterOptions(): { id: number; name: string; active: boolean }[] {
    const options = new Map(this.tests().map(({ id, name, active }) => [id, { id, name, active }]));
    for (const { id, name, active } of this.testsWithResults()) {
      if (!options.has(id)) options.set(id, { id, name, active });
    }
    return [...options.values()];
  }

  openEditForm(result: ResultRow): void {
    this.successMessage.set(null);
    this.selectedResult.set(result);
    this.isCreateFormOpen.set(true);
  }

  openDeleteConfirmation(result: ResultRow): void {
    this.successMessage.set(null);
    this.resultPendingDelete.set(result);
  }

  closeDeleteConfirmation(): void {
    this.resultPendingDelete.set(null);
  }

  onResultDeleted(): void {
    this.reloadShown();
    this.resultPendingDelete.set(null);
    this.successMessage.set('Wynik został usunięty.');
  }

  onResultSaved(): void {
    const editing = this.selectedResult() !== null;
    this.reloadShown();
    this.isCreateFormOpen.set(false);
    this.selectedResult.set(null);
    this.successMessage.set(editing ? 'Wynik został zaktualizowany.' : 'Wynik został dodany.');
  }

  openMultipleCreateForm(): void {
    this.successMessage.set(null);
    this.isMultipleCreateFormOpen.set(true);
  }

  closeMultipleCreateForm(): void {
    this.isMultipleCreateFormOpen.set(false);
  }

  onResultsCreated(response: CreateMultipleResultsResponse): void {
    this.reloadShown();
    this.isMultipleCreateFormOpen.set(false);
    this.successMessage.set(`Dodano ${this.resultCountLabel(response.createdCount)}.`);
  }

  resultCountLabel(count: number): string {
    const lastTwoDigits = count % 100;
    const lastDigit = count % 10;
    let noun = 'wyników';
    if (count === 1) {
      noun = 'wynik';
    } else if (lastTwoDigits < 12 || lastTwoDigits > 14) {
      if (lastDigit >= 2 && lastDigit <= 4) noun = 'wyniki';
    }
    return `${count} ${noun}`;
  }

  loadMore(): void {
    if (this.loadingMore() || this.refreshing()) return;
    this.loadingMore.set(true);
    this.loadMoreFailed.set(false);
    this.resultsRequest = this.api
      .search(this.filters(), this.resultGroups().length, GROUPS_PER_PAGE)
      .pipe(
        catchError(() => {
          this.loadMoreFailed.set(true);
          return EMPTY;
        }),
        finalize(() => this.loadingMore.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((page) => {
        // Results added meanwhile move the groups, so a part can repeat what is already shown.
        const known = new Set(this.loadedResults().map((result) => result.id));
        this.loadedResults.update((current) => [
          ...current,
          ...page.results.filter((result) => !known.has(result.id)),
        ]);
        this.total.set(page.results.length ? page.total : this.loadedResults().length);
      });
  }

  /** After a change of results: the same number of groups, so the list does not jump back to its beginning. */
  private reloadShown(): void {
    this.loadResults({ groupCount: this.resultGroups().length });
  }

  private filters(): ResultFilters {
    return {
      query: this.query().trim(),
      athleteId: this.selectedAthleteId(),
      testId: this.selectedTestId(),
      fromDate: completeDate(this.fromDate()),
      toDate: completeDate(this.toDate()),
      type: this.selectedType(),
      groupIds: this.selectedGroupIds(),
      oldestFirst: this.sortDirection() === 'asc',
    };
  }

  private applyFilters(filters: ResultFilters): void {
    this.query.set(filters.query);
    this.selectedAthleteId.set(filters.athleteId);
    this.selectedTestId.set(filters.testId);
    this.fromDate.set(filters.fromDate);
    this.toDate.set(filters.toDate);
    this.selectedType.set(filters.type);
    this.selectedGroupIds.set(filters.groupIds);
    this.sortDirection.set(filters.oldestFirst ? 'asc' : 'desc');
  }

  /** Replaces the list. The lists to choose from are loaded only with the first one. */
  private loadResults({ delay = 0, groupCount = 0, scrollY = 0 } = {}): void {
    this.resultsRequest?.unsubscribe();
    if (this.choicesLoaded && !this.errorMessage()) this.refreshing.set(true);
    else this.loading.set(true);
    this.errorMessage.set(null);
    this.loadMoreFailed.set(false);
    const limit = Math.min(Math.max(groupCount, GROUPS_PER_PAGE), MAX_GROUPS_PER_REQUEST);
    this.resultsRequest = (delay ? timer(delay) : of(0))
      .pipe(
        switchMap(() =>
          forkJoin([this.findResults(limit), this.choicesLoaded ? of(null) : this.loadChoices()]),
        ),
        catchError((error: unknown) => {
          this.loadedResults.set([]);
          this.total.set(0);
          this.errorMessage.set(this.getErrorMessage(error));
          return EMPTY;
        }),
        finalize(() => {
          this.loading.set(false);
          this.refreshing.set(false);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(([page]) => {
        this.loadedResults.set(page.results);
        this.total.set(page.total);
        if (scrollY)
          afterNextRender(() => window.scrollTo({ top: scrollY }), { injector: this.injector });
      });
  }

  private findResults(limit: number): Observable<ResultPage> {
    const filters = this.filters();
    return filters.fromDate && filters.toDate && filters.fromDate > filters.toDate
      ? of({ results: [], total: 0 })
      : this.api.search(filters, 0, limit);
  }

  private loadChoices(): Observable<void> {
    return forkJoin({
      athletes: this.athletesApi.getAll(),
      tests: this.testsApi.getAll(),
      testsWithResults: this.api.getTestsWithResults(),
      groups: this.groupsApi.getAccessible(),
    }).pipe(
      tap(({ athletes, tests, testsWithResults, groups }) => {
        this.athletes.set(athletes);
        this.tests.set(tests);
        this.testsWithResults.set(testsWithResults);
        this.groups.set(groups);
        this.choicesLoaded = true;
      }),
      map(() => undefined),
    );
  }

  private getErrorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse && error.status === 401) {
      return 'Sesja wygasła lub użytkownik nie jest zalogowany.';
    }
    if (error instanceof HttpErrorResponse && error.status === 403) {
      return 'Brak dostępu do listy wyników.';
    }
    return 'Nie udało się pobrać wyników. Spróbuj ponownie.';
  }
}
