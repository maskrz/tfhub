import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Subscription, catchError, finalize, forkJoin } from 'rxjs';
import { AthleteResponse } from '../athletes/athlete.model';
import { AthletesApiService } from '../athletes/athletes-api.service';
import { TestResponse } from '../tests/test.model';
import { TestsApiService } from '../tests/tests-api.service';
import { CreateMultipleResultsResponse, ResultResponse, ResultRow, ResultType } from './result.model';
import { ResultsApiService } from './results-api.service';
import { ResultFormModalComponent } from './result-form-modal.component';
import { MultipleResultsFormModalComponent } from './multiple-results-form-modal.component';
import { DeleteResultConfirmationComponent } from './delete-result-confirmation.component';
import { TrainingGroup, TrainingGroupsApiService } from '../training-groups/training-groups-api.service';
import { hasRole } from '../../core/auth/auth.model';
import { AuthService } from '../../core/auth/auth.service';
import { MultiSelectDropdownComponent } from '../../shared/multi-select-dropdown.component';
import { formatDate, formatValue } from '../../shared/format';
import { FilterBarComponent } from '../../shared/filter-bar.component';
import { TrashIconComponent } from '../../shared/trash-icon.component';
import { TestTabsComponent } from '../../shared/test-tabs.component';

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
  readonly allResults = signal<ResultRow[]>([]);
  readonly athletes = signal<AthleteResponse[]>([]);
  readonly tests = signal<TestResponse[]>([]);
  readonly loading = signal(false);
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
  readonly trainableAthletes = computed(() => this.athletes().filter((athlete) => athlete.canTrain));
  readonly visibleResults = computed(() => {
    const terms = this.query().trim().toLocaleLowerCase('pl-PL').split(/\s+/).filter(Boolean);
    const athleteId = this.selectedAthleteId();
    const testId = this.selectedTestId();
    const fromDate = this.fromDate();
    const toDate = this.toDate();
    const type = this.selectedType();

    return this.allResults().filter((result) => {
      if (athleteId && result.athleteId !== Number(athleteId)) return false;
      if (testId && result.testId !== Number(testId)) return false;
      if (fromDate && result.resultDate < fromDate) return false;
      if (toDate && result.resultDate > toDate) return false;
      if (type && result.type !== type) return false;

      const searchableText = `${result.athleteName} ${result.testName}`.toLocaleLowerCase('pl-PL');
      return terms.every((term) => searchableText.includes(term));
    });
  });
  /** Days in the chosen order, tests of one day by name, and the best result of a test first. */
  readonly resultGroups = computed(() => {
    const groups = new Map<string, ResultGroup>();
    for (const result of this.visibleResults()) {
      const key = `${result.resultDate}-${result.testId}`;
      const group = groups.get(key);
      if (group) group.results.push(result);
      else groups.set(key, { key, date: result.resultDate, testName: result.testName, results: [result] });
    }
    const higherIsBetter = new Map(this.tests().map((test) => [test.id, test.higherIsBetter]));
    for (const { results } of groups.values()) {
      // Coaches do not receive inactive tests; for those only a time is better when lower.
      const direction = (higherIsBetter.get(results[0].testId) ?? results[0].unit !== 's') ? -1 : 1;
      results.sort((left, right) => (left.value - right.value) * direction
        || left.athleteName.localeCompare(right.athleteName, 'pl')
        || right.id - left.id);
    }
    const dateDirection = this.sortDirection() === 'asc' ? 1 : -1;
    return [...groups.values()].sort((left, right) =>
      left.date.localeCompare(right.date) * dateDirection
      || left.testName.localeCompare(right.testName, 'pl', { numeric: true }));
  });
  readonly canEditVisible = computed(() => this.visibleResults().some((result) => result.canEdit));
  readonly activeFilterCount = computed(() => [
    this.selectedAthleteId(), this.selectedTestId(), this.fromDate() || this.toDate(), this.selectedType(),
  ].filter(Boolean).length);

  private readonly api = inject(ResultsApiService);
  private readonly athletesApi = inject(AthletesApiService);
  private readonly testsApi = inject(TestsApiService);
  private readonly groupsApi = inject(TrainingGroupsApiService);
  private readonly destroyRef = inject(DestroyRef);
  private resultsRequest: Subscription | null = null;

  ngOnInit(): void {
    this.loadResults();
  }

  onAthleteChange(event: Event): void {
    const select = event.target;
    if (select instanceof HTMLSelectElement) {
      this.selectedAthleteId.set(select.value);
    }
  }

  onTestChange(event: Event): void {
    const select = event.target;
    if (select instanceof HTMLSelectElement) {
      this.selectedTestId.set(select.value);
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
    }
  }

  onTypeChange(event: Event): void {
    const select = event.target;
    if (select instanceof HTMLSelectElement) {
      const value = select.value;
      if (value === '' || value === 'TRAINING' || value === 'COMPETITION') {
        this.selectedType.set(value);
      }
    }
  }

  onGroupIdsChange(groupIds: number[]): void {
    this.selectedGroupIds.set(groupIds);
    this.loadResults();
  }

  toggleDateSort(): void {
    this.sortDirection.update((direction) => direction === 'asc' ? 'desc' : 'asc');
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
      this.query().trim() ||
      this.activeFilterCount() > 0 ||
      this.selectedGroupIds().length > 0,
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

  /** Coaches do not receive inactive tests, so tests of old results are added from the results. */
  testFilterOptions(): { id: number; name: string; active: boolean }[] {
    const options = new Map(this.tests().map(({ id, name, active }) => [id, { id, name, active }]));
    for (const { testId, testName } of this.allResults()) {
      if (!options.has(testId)) options.set(testId, { id: testId, name: testName, active: false });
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

  onResultDeleted(resultId: number): void {
    this.allResults.update((current) => current.filter((result) => result.id !== resultId));
    this.resultPendingDelete.set(null);
    this.successMessage.set('Wynik został usunięty.');
  }

  onResultSaved(result: ResultResponse): void {
    const [row] = this.joinResults([result], this.athletes());
    const editing = this.selectedResult() !== null;
    this.allResults.update((current) =>
      (editing
        ? current.map((existing) => existing.id === row.id ? row : existing)
        : [...current, row]).filter((existing) => existing.id !== row.id || this.inSelectedGroups(existing)),
    );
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
    const rows = this.joinResults(response.results, this.athletes()).filter((row) => this.inSelectedGroups(row));
    this.allResults.update((current) => [...current, ...rows]);
    this.isMultipleCreateFormOpen.set(false);
    this.successMessage.set(`Dodano ${this.resultCountLabel(response.createdCount)}.`);
  }

  private inSelectedGroups(result: ResultResponse): boolean {
    const groupIds = this.selectedGroupIds();
    if (groupIds.length === 0) return true;
    const groupId = this.athletes().find((athlete) => athlete.id === result.athleteId)?.trainingGroupId;
    return groupId != null && groupIds.includes(groupId);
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

  private loadResults(): void {
    this.resultsRequest?.unsubscribe();
    this.loading.set(true);
    this.errorMessage.set(null);
    this.resultsRequest = forkJoin({
      results: this.api.getAll(this.selectedGroupIds()),
      athletes: this.athletesApi.getAll(),
      tests: this.testsApi.getAll(),
      groups: this.groupsApi.getAccessible(),
    })
      .pipe(
        catchError((error: unknown) => {
          this.allResults.set([]);
          this.athletes.set([]);
          this.tests.set([]);
          this.errorMessage.set(this.getErrorMessage(error));
          return EMPTY;
        }),
        finalize(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ results, athletes, tests, groups }) => {
        this.groups.set(groups);
        this.athletes.set(athletes);
        this.tests.set(tests);
        this.allResults.set(this.joinResults(results, athletes));
      });
  }

  private joinResults(
    results: ResultResponse[],
    athletes: AthleteResponse[],
  ): ResultRow[] {
    const athleteById = new Map(athletes.map((athlete) => [athlete.id, athlete]));

    return results.map((result) => {
      const athlete = athleteById.get(result.athleteId);
      return {
        ...result,
        athleteName: athlete ? `${athlete.firstName} ${athlete.lastName}` : `Zawodnik #${result.athleteId}`,
        canEdit: athlete?.canTrain ?? false,
      };
    });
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
