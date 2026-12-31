import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  HostListener,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  EMPTY,
  Observable,
  Subscription,
  catchError,
  finalize,
  forkJoin,
  map,
  of,
  take,
  tap,
} from 'rxjs';
import { hasRole, isStaff } from '../../core/auth/auth.model';
import { AuthService } from '../../core/auth/auth.service';
import {
  MultiSelectDropdownComponent,
  MultiSelectOption,
} from '../../shared/multi-select-dropdown.component';
import { FilterBarComponent } from '../../shared/filter-bar.component';
import { RowMenuComponent } from '../../shared/row-menu.component';
import { completeDate, formatDate } from '../../shared/format';
import { ListStateService } from '../../shared/list-state.service';
import { LoadMoreComponent } from '../../shared/load-more.component';
import { LoadOptions, Page, PagedList, TYPING_PAUSE_MS } from '../../shared/paged-list';
import {
  TrainingGroup,
  TrainingGroupsApiService,
} from '../training-groups/training-groups-api.service';
import {
  TrainingFilters,
  TrainingListItem,
  TrainingSort,
  TrainingStatus,
  TrainingType,
} from './training.model';
import { TrainingsApiService } from './trainings-api.service';
import { TrainingCalendarComponent } from './training-calendar.component';
import { TrainingDeleteConfirmationComponent } from './training-delete-confirmation.component';
import { TrainingImportRejectConfirmationComponent } from '../training-imports/training-import-reject-confirmation.component';
import { TrainingImportUploadModalComponent } from '../training-imports/training-import-upload-modal.component';
import { TrainingJsonImportDialogComponent } from './training-json-import-dialog.component';
import {
  TrainingImportListItem,
  TrainingImportStatus,
  TrainingImportUploadResponse,
} from '../training-imports/training-import.model';
import { TrainingImportsApiService } from '../training-imports/training-imports-api.service';
import { TrainingPrintSelectionService } from './training-print-selection.service';
import { TrainingJsonImportResponse } from './training.model';

function dateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function needsAttention(item: TrainingImportListItem): boolean {
  return item.status === 'REVIEW_REQUIRED' || item.status === 'FAILED';
}

function currentMonthKey(): string {
  return dateKey(new Date()).slice(0, 7);
}

interface SavedTrainings {
  filters: TrainingFilters;
  rowCount: number;
  scrollY: number;
  view: 'list' | 'calendar';
  calendarMonth: string;
  calendarDate: string | null;
}

@Component({
  imports: [
    FilterBarComponent,
    LoadMoreComponent,
    MultiSelectDropdownComponent,
    TrainingCalendarComponent,
    RouterLink,
    RowMenuComponent,
    TrainingDeleteConfirmationComponent,
    TrainingImportRejectConfirmationComponent,
    TrainingImportUploadModalComponent,
    TrainingJsonImportDialogComponent,
  ],
  selector: 'app-trainings-page',
  styleUrl: './trainings.page.scss',
  templateUrl: './trainings.page.html',
})
export class TrainingsPage implements OnInit {
  readonly list = new PagedList<TrainingListItem>((offset, limit) =>
    this.fetchTrainings(offset, limit),
  );
  readonly errorMessage = computed(() =>
    this.list.error() ? this.getErrorMessage(this.list.error()) : null,
  );
  readonly successMessage = signal<string | null>(null);
  readonly selectedIds = signal<number[]>([]);
  readonly trainingToDelete = signal<TrainingListItem | null>(null);
  readonly bulkPending = signal(false);
  readonly actionsOpen = signal(false);
  readonly bulkError = signal<string | null>(null);
  readonly importModalOpen = signal(false);
  readonly jsonImportDialogOpen = signal(false);
  readonly imports = signal<TrainingImportListItem[]>([]);
  readonly importsLoading = signal(false);
  readonly importsError = signal<string | null>(null);
  readonly retryingImportIds = signal<number[]>([]);
  readonly importToReject = signal<number | null>(null);
  readonly view = signal<'list' | 'calendar'>('list');
  /** Imports waiting for a person come first. */
  readonly importsToCheck = computed(() => this.imports().filter(needsAttention).length);
  readonly sortedImports = computed(() =>
    [...this.imports()].sort(
      (left, right) => Number(needsAttention(right)) - Number(needsAttention(left)),
    ),
  );
  readonly importRetryErrors = signal<Record<number, string>>({});
  readonly query = signal('');
  readonly selectedGroupIds = signal<number[]>([]);
  readonly statusFilter = signal<'' | TrainingStatus>('');
  readonly trainingTypeFilter = signal<'' | TrainingType>('');
  readonly trainingDateFrom = signal('');
  readonly trainingDateTo = signal('');
  readonly sortColumn = signal<TrainingSort>('DATE');
  readonly sortDirection = signal<'asc' | 'desc'>('desc');
  readonly calendarMonth = signal(currentMonthKey());
  readonly calendarTrainings = signal<TrainingListItem[]>([]);
  readonly calendarLoading = signal(false);
  readonly calendarError = signal<string | null>(null);
  readonly selectedCalendarDate = signal<string | null>(null);
  readonly groups = signal<TrainingGroup[]>([]);
  readonly groupOptions = computed<MultiSelectOption[]>(() =>
    this.groups().map((group) => ({ id: group.id, name: group.name })),
  );
  readonly visibleCalendarTrainings = computed(() => {
    const groupIds = this.selectedGroupIds();
    const status = this.statusFilter();
    const trainingType = this.trainingTypeFilter();
    return this.calendarTrainings().filter((training) => {
      if (status && training.status !== status) return false;
      if (trainingType && training.trainingType !== trainingType) return false;
      if (
        groupIds.length > 0 &&
        (!training.trainingGroup || !groupIds.includes(training.trainingGroup.id))
      )
        return false;
      return true;
    });
  });
  /** The calendar does not use the date range. */
  readonly activeFilterCount = computed(
    () =>
      [
        this.view() === 'list' && (this.trainingDateFrom() || this.trainingDateTo()),
        this.statusFilter(),
        this.trainingTypeFilter(),
      ].filter(Boolean).length,
  );
  readonly visibleSelectedCount = computed(() => {
    const selected = new Set(this.selectedIds());
    return this.list.items().filter((training) => selected.has(training.id)).length;
  });
  readonly allVisibleSelected = computed(
    () => this.list.items().length > 0 && this.visibleSelectedCount() === this.list.items().length,
  );
  readonly someVisibleSelected = computed(
    () => this.visibleSelectedCount() > 0 && !this.allVisibleSelected(),
  );

  readonly auth = inject(AuthService);
  private readonly api = inject(TrainingsApiService);
  private readonly importsApi = inject(TrainingImportsApiService);
  private readonly groupsApi = inject(TrainingGroupsApiService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly printSelection = inject(TrainingPrintSelectionService);
  private importRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  private importRefreshPending = false;
  private calendarRequest: Subscription | null = null;
  private loadedCalendarMonth: string | null = null;
  private groupsLoaded = false;
  /** Filters changed in the calendar are applied to the list when it is shown again. */
  private listOutdated = true;
  /** Every training loaded so far: selected ones may be hidden by the current filters. */
  private readonly known = new Map<number, TrainingListItem>();
  private readonly listState = inject(ListStateService);
  private readonly restored = this.listState.restore<SavedTrainings>(
    'trainings',
    /^\/trainings\/(\d+|print)/,
  );

  get hasStaffView(): boolean {
    return isStaff(this.auth.currentUser());
  }

  get canCreateTrainings(): boolean {
    return hasRole(this.auth.currentUser(), 'COACH');
  }

  exportSelected(): void {
    if (!this.hasStaffView || !this.selectedIds().length || this.bulkPending()) return;
    this.bulkPending.set(true);
    this.actionsOpen.set(false);
    this.bulkError.set(null);
    this.successMessage.set(null);
    this.api
      .exportJson(this.selectedIds())
      .pipe(
        catchError((error: unknown) => {
          this.bulkError.set(this.getExportErrorMessage(error));
          return EMPTY;
        }),
        finalize(() => this.bulkPending.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((blob) => {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'tfhub-trainings.json';
        link.click();
        URL.revokeObjectURL(url);
        this.successMessage.set(`Wyeksportowano treningi: ${this.selectedIds().length}.`);
      });
  }

  ngOnInit(): void {
    const status = this.route.snapshot.queryParamMap.get('status');
    if (status === 'PLANNED' || status === 'COMPLETED') this.statusFilter.set(status);
    const restored = this.restored;
    if (restored) {
      this.applyFilters(restored.filters);
      this.calendarMonth.set(restored.calendarMonth);
      this.selectedCalendarDate.set(restored.calendarDate);
      this.view.set(restored.view);
    }
    if (this.view() === 'calendar') this.loadCalendarTrainings(restored?.scrollY);
    else this.loadList({ rowCount: restored?.rowCount, scrollY: restored?.scrollY });
    if (this.hasStaffView) this.refreshImports();
    this.destroyRef.onDestroy(() => {
      this.listState.save('trainings', {
        filters: this.filters(),
        rowCount: this.list.items().length,
        scrollY: this.listState.scrollY,
        view: this.view(),
        calendarMonth: this.calendarMonth(),
        calendarDate: this.selectedCalendarDate(),
      } satisfies SavedTrainings);
      if (this.importRefreshTimer !== null) clearTimeout(this.importRefreshTimer);
    });
  }

  private getExportErrorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse && error.status === 401) {
      return 'Sesja wygasła lub użytkownik nie jest zalogowany.';
    }
    if (error instanceof HttpErrorResponse && error.status === 403) {
      return 'Brak dostępu do eksportu treningów.';
    }
    if (error instanceof HttpErrorResponse && error.status === 404) {
      return 'Nie znaleziono treningu lub brak dostępu. Plik nie został utworzony.';
    }
    if (error instanceof HttpErrorResponse && error.status === 400) {
      return 'Zaznaczono zbyt dużo treningów. Eksport może objąć najwyżej 100 treningów i 1 MiB danych.';
    }
    return 'Nie udało się wyeksportować zaznaczonych treningów.';
  }

  onGroupIdsChange(groupIds: number[]): void {
    this.selectedGroupIds.set(groupIds);
    this.loadList();
  }

  onQueryChange(query: string): void {
    this.query.set(query);
    this.loadList({ delay: TYPING_PAUSE_MS });
  }

  setView(view: 'list' | 'calendar'): void {
    if (this.view() === view) return;
    this.view.set(view);
    if (view === 'calendar' && this.loadedCalendarMonth !== this.calendarMonth()) {
      this.loadCalendarTrainings();
    } else if (view === 'list') {
      this.calendarRequest?.unsubscribe();
      if (this.listOutdated) this.loadList();
    }
  }

  onCalendarMonthChange(month: string): void {
    if (month === this.calendarMonth()) return;
    this.calendarMonth.set(month);
    this.selectedCalendarDate.set(null);
    this.loadCalendarTrainings();
  }

  retryCalendar(): void {
    this.loadCalendarTrainings();
  }

  onStatusChange(event: Event): void {
    const select = event.target;
    if (!(select instanceof HTMLSelectElement)) return;
    const value = select.value;
    if (value === '' || value === 'PLANNED' || value === 'COMPLETED') {
      this.statusFilter.set(value);
      this.loadList();
    }
  }

  onTrainingTypeChange(event: Event): void {
    const select = event.target;
    if (!(select instanceof HTMLSelectElement)) return;
    const value = select.value;
    if (value === '' || value === 'TEMPO' || value === 'FREE_TEXT') {
      this.trainingTypeFilter.set(value);
      this.loadList();
    }
  }

  onTrainingDateChange(event: Event, bound: 'from' | 'to'): void {
    const input = event.target;
    if (input instanceof HTMLInputElement) {
      if (bound === 'from') {
        this.trainingDateFrom.set(input.value);
      } else {
        this.trainingDateTo.set(input.value);
      }
      this.loadList({ delay: TYPING_PAUSE_MS });
    }
  }

  sortBy(column: TrainingSort): void {
    if (this.sortColumn() === column) {
      this.sortDirection.update((direction) => (direction === 'asc' ? 'desc' : 'asc'));
    } else {
      this.sortColumn.set(column);
      this.sortDirection.set(column === 'DATE' ? 'desc' : 'asc');
    }
    this.loadList();
  }

  get hasSearchQuery(): boolean {
    return (
      this.query().trim().length > 0 ||
      this.selectedGroupIds().length > 0 ||
      this.trainingDateFrom().length > 0 ||
      this.trainingDateTo().length > 0 ||
      this.statusFilter() !== '' ||
      this.trainingTypeFilter() !== ''
    );
  }

  retry(): void {
    this.loadList();
  }

  toggleTraining(id: number, event: Event): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    this.selectedIds.update((ids) =>
      input.checked
        ? ids.includes(id)
          ? ids
          : [...ids, id]
        : ids.filter((current) => current !== id),
    );
    if (!this.selectedIds().length) this.actionsOpen.set(false);
  }

  toggleVisibleTrainings(event: Event): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    const visibleIds = this.list.items().map((training) => training.id);
    const visible = new Set(visibleIds);
    this.selectedIds.update((ids) =>
      input.checked
        ? [...ids, ...visibleIds.filter((id) => !ids.includes(id))]
        : ids.filter((id) => !visible.has(id)),
    );
    if (!this.selectedIds().length) this.actionsOpen.set(false);
  }

  clearSelection(): void {
    this.selectedIds.set([]);
    this.actionsOpen.set(false);
  }

  @HostListener('document:keydown.escape')
  closeActions(): void {
    this.actionsOpen.set(false);
  }

  get hasSelectedPlanned(): boolean {
    return this.selectedIds().some((id) => {
      const training = this.known.get(id);
      return training?.canManage && training.status === 'PLANNED';
    });
  }

  openDeletionConfirmation(training: TrainingListItem): void {
    if (!training.canManage || this.bulkPending()) return;
    this.actionsOpen.set(false);
    this.successMessage.set(null);
    this.trainingToDelete.set(training);
  }

  closeDeletionConfirmation(): void {
    this.trainingToDelete.set(null);
  }

  printSelected(): void {
    if (!this.selectedIds().length || this.bulkPending()) return;
    this.printSelection.set(this.selectedIds());
    this.actionsOpen.set(false);
    void this.router.navigate(['/trainings/print']);
  }

  completeSelected(): void {
    if (!this.hasSelectedPlanned || this.bulkPending()) return;
    const ids = this.selectedIds().filter((id) => this.known.get(id)?.canManage);
    const readOnlyCount = this.selectedIds().length - ids.length;
    this.bulkPending.set(true);
    this.actionsOpen.set(false);
    this.bulkError.set(null);
    this.successMessage.set(null);
    this.api
      .bulkComplete(ids)
      .pipe(
        catchError((error: unknown) => {
          this.bulkError.set(this.getBulkErrorMessage(error));
          return EMPTY;
        }),
        finalize(() => this.bulkPending.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((response) => {
        const skipped = response.skippedUndatedIds.map(
          (id) => this.known.get(id)?.name ?? `nr ${id}`,
        );
        this.selectedIds.set([]);
        const message = skipped.length
          ? `Zakończono: ${response.completedIds.length}. Bez daty, pominięto: ${skipped.join(', ')}.`
          : `Zakończono treningi: ${response.completedIds.length}.`;
        this.reloadAfterChange(
          readOnlyCount
            ? `${message} Pominięto treningi innych trenerów: ${readOnlyCount}.`
            : message,
        );
      });
  }

  private getBulkErrorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse && error.status === 401)
      return 'Sesja wygasła lub użytkownik nie jest zalogowany.';
    if (error instanceof HttpErrorResponse && error.status === 403)
      return 'Brak dostępu do tej operacji.';
    if (error instanceof HttpErrorResponse && error.status === 404)
      return 'Nie znaleziono treningu lub brak dostępu. Żaden trening nie został zmieniony.';
    return 'Nie udało się potwierdzić operacji. Odśwież listę przed ponowieniem.';
  }

  openImportModal(): void {
    this.successMessage.set(null);
    this.importModalOpen.set(true);
  }

  openJsonImportDialog(): void {
    this.successMessage.set(null);
    this.jsonImportDialogOpen.set(true);
  }

  closeJsonImportDialog(): void {
    this.jsonImportDialogOpen.set(false);
  }

  onJsonTrainingsImported(response: TrainingJsonImportResponse): void {
    this.jsonImportDialogOpen.set(false);
    this.selectedIds.set([]);
    this.reloadAfterChange(`Zaimportowano nowe treningi: ${response.createdCount}.`);
  }

  closeImportModal(): void {
    this.importModalOpen.set(false);
  }

  onTrainingImportUploaded(response: TrainingImportUploadResponse): void {
    this.importModalOpen.set(false);
    this.successMessage.set(
      response.possibleDuplicate
        ? 'Zdjęcie przesłano. Możliwy duplikat: istnieje podobny import treningu.'
        : 'Zdjęcie przesłano do przetworzenia.',
    );
    this.refreshImports();
  }

  refreshImports(): void {
    if (!this.hasStaffView) return;
    if (this.importRefreshTimer !== null) {
      clearTimeout(this.importRefreshTimer);
      this.importRefreshTimer = null;
    }
    if (this.importsLoading()) {
      this.importRefreshPending = true;
      return;
    }
    this.importsLoading.set(true);
    this.importsApi
      .getActive()
      .pipe(
        catchError((error: unknown) => {
          this.importsError.set(
            this.getImportErrorMessage(error, 'Nie udało się pobrać importów treningów.'),
          );
          return EMPTY;
        }),
        finalize(() => {
          this.importsLoading.set(false);
          if (this.destroyRef.destroyed) return;
          if (this.importRefreshPending) {
            this.importRefreshPending = false;
            this.refreshImports();
          } else if (this.imports().some((item) => this.importMayChange(item))) {
            this.importRefreshTimer = setTimeout(() => this.refreshImports(), 5000);
          }
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((imports) => {
        this.imports.set(imports);
        this.importsError.set(null);
      });
  }

  retryImport(item: TrainingImportListItem): void {
    if (!item.canManage || item.status !== 'FAILED' || this.retryingImportIds().includes(item.id))
      return;
    this.retryingImportIds.update((ids) => [...ids, item.id]);
    this.importRetryErrors.update((errors) => {
      const updated = { ...errors };
      delete updated[item.id];
      return updated;
    });
    this.importsApi
      .retry(item.id)
      .pipe(
        catchError((error: unknown) => {
          this.importRetryErrors.update((errors) => ({
            ...errors,
            [item.id]: this.getImportErrorMessage(error, 'Nie udało się ponowić przetwarzania.'),
          }));
          return EMPTY;
        }),
        finalize(() => this.retryingImportIds.update((ids) => ids.filter((id) => id !== item.id))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((response) => {
        this.imports.update((items) =>
          items.map((current) =>
            current.id === item.id
              ? {
                  ...current,
                  status: response.status,
                  nextRetryAt: response.nextRetryAt,
                  failureMessage: response.latestAttempt?.failureMessage ?? null,
                }
              : current,
          ),
        );
        this.refreshImports();
      });
  }

  onImportRejected(importId: number): void {
    this.importToReject.set(null);
    this.imports.update((items) => items.filter((item) => item.id !== importId));
    this.refreshImports();
  }

  importStatusLabel(status: TrainingImportStatus): string {
    const labels: Record<TrainingImportStatus, string> = {
      PENDING: 'Oczekuje na przetworzenie',
      PROCESSING: 'Przetwarzanie',
      REVIEW_REQUIRED: 'Wymaga weryfikacji',
      FAILED: 'Błąd przetwarzania',
      ACCEPTED: 'Zaakceptowany',
      REJECTED: 'Odrzucony',
    };
    return labels[status];
  }

  private importMayChange(item: TrainingImportListItem): boolean {
    return (
      item.status === 'PENDING' ||
      item.status === 'PROCESSING' ||
      (item.status === 'FAILED' && item.nextRetryAt !== null)
    );
  }

  private getImportErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof HttpErrorResponse && error.status === 401) {
      return 'Sesja wygasła lub użytkownik nie jest zalogowany.';
    }
    if (error instanceof HttpErrorResponse && error.status === 403) {
      return 'Brak dostępu do importów treningów.';
    }
    return fallback;
  }

  onTrainingDeleted(): void {
    const id = this.trainingToDelete()?.id;
    this.selectedIds.update((ids) => ids.filter((selectedId) => selectedId !== id));
    this.trainingToDelete.set(null);
    this.reloadAfterChange('Trening został trwale usunięty.');
  }

  formatDate(date: string | null): string {
    return date ? formatDate(date) : 'Bez daty';
  }

  private reloadAfterChange(successMessage: string): void {
    this.successMessage.set(successMessage);
    this.loadedCalendarMonth = null;
    if (this.view() === 'calendar') this.loadCalendarTrainings();
    this.loadList({ rowCount: this.list.items().length });
  }

  /** While the calendar is shown, the list only has to be loaded later. */
  private loadList(options?: LoadOptions): void {
    this.listOutdated = this.view() === 'calendar';
    if (!this.listOutdated) this.list.load(options);
  }

  private fetchTrainings(offset: number, limit: number): Observable<Page<TrainingListItem>> {
    const filters = this.filters();
    const noDates = filters.fromDate && filters.toDate && filters.fromDate > filters.toDate;
    const page = noDates ? of({ items: [], total: 0 }) : this.api.search(filters, offset, limit);
    return forkJoin([page, this.loadGroups()]).pipe(
      map(([trainings]) => trainings),
      tap((trainings) =>
        trainings.items.forEach((training) => this.known.set(training.id, training)),
      ),
    );
  }

  /** The groups to choose from are loaded once, with the first list or calendar. */
  private loadGroups(): Observable<unknown> {
    if (this.groupsLoaded || !this.hasStaffView) return of(null);
    return this.groupsApi.getAccessible().pipe(
      tap((groups) => {
        this.groups.set(groups);
        this.groupsLoaded = true;
      }),
    );
  }

  private filters(): TrainingFilters {
    return {
      query: this.query().trim(),
      status: this.statusFilter(),
      trainingType: this.trainingTypeFilter(),
      fromDate: completeDate(this.trainingDateFrom()),
      toDate: completeDate(this.trainingDateTo()),
      groupIds: this.selectedGroupIds(),
      sort: this.sortColumn(),
      ascending: this.sortDirection() === 'asc',
    };
  }

  private applyFilters(filters: TrainingFilters): void {
    this.query.set(filters.query);
    this.statusFilter.set(filters.status);
    this.trainingTypeFilter.set(filters.trainingType);
    this.trainingDateFrom.set(filters.fromDate);
    this.trainingDateTo.set(filters.toDate);
    this.selectedGroupIds.set(filters.groupIds);
    this.sortColumn.set(filters.sort);
    this.sortDirection.set(filters.ascending ? 'asc' : 'desc');
  }

  private loadCalendarTrainings(scrollY = 0): void {
    const month = this.calendarMonth();
    this.calendarRequest?.unsubscribe();
    this.calendarLoading.set(true);
    this.calendarError.set(null);
    this.calendarRequest = forkJoin([this.api.getCalendarMonth(month), this.loadGroups()])
      .pipe(
        take(1),
        map(([trainings]) => trainings),
        catchError((error: unknown) => {
          this.calendarError.set(this.getCalendarErrorMessage(error));
          return EMPTY;
        }),
        finalize(() => this.calendarLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((trainings) => {
        if (month !== this.calendarMonth()) return;
        this.calendarTrainings.set(trainings);
        this.loadedCalendarMonth = month;
        if (!this.selectedCalendarDate()?.startsWith(month)) {
          this.selectedCalendarDate.set(this.defaultCalendarDate(month));
        }
        if (scrollY)
          afterNextRender(() => window.scrollTo({ top: scrollY }), { injector: this.injector });
      });
  }

  private defaultCalendarDate(month: string): string {
    const today = new Date();
    if (dateKey(today).slice(0, 7) === month) return dateKey(today);
    const firstTrainingDate = this.visibleCalendarTrainings()
      .map((training) => training.trainingDate)
      .filter((date): date is string => date !== null)
      .sort()[0];
    return firstTrainingDate ?? `${month}-01`;
  }

  private getCalendarErrorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse && error.status === 401) {
      return 'Sesja wygasła lub użytkownik nie jest zalogowany.';
    }
    if (error instanceof HttpErrorResponse && error.status === 403) {
      return 'Brak dostępu do kalendarza treningów.';
    }
    return 'Nie udało się pobrać kalendarza treningów. Spróbuj ponownie.';
  }

  private getErrorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse && error.status === 401) {
      return 'Sesja wygasła lub użytkownik nie jest zalogowany.';
    }
    if (error instanceof HttpErrorResponse && error.status === 403) {
      return 'Brak dostępu do listy treningów.';
    }
    return 'Nie udało się pobrać listy treningów. Spróbuj ponownie.';
  }
}
