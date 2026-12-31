import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, HostListener, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { EMPTY, Subscription, catchError, finalize, take } from 'rxjs';
import { hasRole, isStaff } from '../../core/auth/auth.model';
import { AuthService } from '../../core/auth/auth.service';
import { MultiSelectDropdownComponent, MultiSelectOption } from '../../shared/multi-select-dropdown.component';
import { FilterBarComponent } from '../../shared/filter-bar.component';
import { RowMenuComponent } from '../../shared/row-menu.component';
import { formatDate } from '../../shared/format';
import { TrainingListItem, TrainingStatus, TrainingType } from './training.model';
import { TrainingsApiService } from './trainings-api.service';
import { TrainingCalendarComponent } from './training-calendar.component';
import { TrainingDeleteConfirmationComponent } from './training-delete-confirmation.component';
import { TrainingImportRejectConfirmationComponent } from '../training-imports/training-import-reject-confirmation.component';
import { TrainingImportUploadModalComponent } from '../training-imports/training-import-upload-modal.component';
import { TrainingJsonImportDialogComponent } from './training-json-import-dialog.component';
import { TrainingImportListItem, TrainingImportStatus, TrainingImportUploadResponse } from '../training-imports/training-import.model';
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

@Component({
  imports: [
    FilterBarComponent,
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
  readonly allTrainings = signal<TrainingListItem[]>([]);
  readonly loading = signal(false);
  readonly errorMessage = signal<string | null>(null);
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
  readonly sortedImports = computed(() => [...this.imports()]
    .sort((left, right) => Number(needsAttention(right)) - Number(needsAttention(left))));
  readonly importRetryErrors = signal<Record<number, string>>({});
  readonly query = signal('');
  readonly selectedGroupIds = signal<number[]>([]);
  readonly statusFilter = signal<'' | TrainingStatus>('');
  readonly trainingTypeFilter = signal<'' | TrainingType>('');
  readonly trainingDateFrom = signal('');
  readonly trainingDateTo = signal('');
  readonly sortColumn = signal<'name' | 'date' | 'group' | 'participants'>('date');
  readonly sortDirection = signal<'asc' | 'desc'>('desc');
  readonly calendarMonth = signal(currentMonthKey());
  readonly calendarTrainings = signal<TrainingListItem[]>([]);
  readonly calendarLoading = signal(false);
  readonly calendarError = signal<string | null>(null);
  readonly selectedCalendarDate = signal<string | null>(null);
  readonly groups = computed(() => {
    const groups = new Map<number, string>();
    for (const training of this.allTrainings()) {
      if (training.trainingGroup) groups.set(training.trainingGroup.id, training.trainingGroup.name);
    }
    return [...groups.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((left, right) => left.name.localeCompare(right.name, 'pl', { sensitivity: 'base' }));
  });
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
      if (groupIds.length > 0
        && (!training.trainingGroup || !groupIds.includes(training.trainingGroup.id))) return false;
      return true;
    });
  });
  readonly visibleTrainings = computed(() => {
    const terms = this.query().trim().toLocaleLowerCase('pl').split(/\s+/).filter(Boolean);
    const groupIds = this.selectedGroupIds();
    const status = this.statusFilter();
    const trainingType = this.trainingTypeFilter();
    const dateFrom = this.trainingDateFrom();
    const dateTo = this.trainingDateTo();
    const direction = this.sortDirection() === 'asc' ? 1 : -1;
    return this.allTrainings()
      .filter((training) => {
        if (status && training.status !== status) return false;
        if (trainingType && training.trainingType !== trainingType) return false;
        if (groupIds.length > 0
          && (!training.trainingGroup || !groupIds.includes(training.trainingGroup.id))) return false;
        if ((dateFrom || dateTo) && !training.trainingDate) return false;
        if (dateFrom && training.trainingDate && training.trainingDate < dateFrom) return false;
        if (dateTo && training.trainingDate && training.trainingDate > dateTo) return false;
        const searchable = `${training.name} ${training.trainingGroup?.name ?? 'indywidualny'}`
          .toLocaleLowerCase('pl');
        return terms.every((term) => searchable.includes(term));
      })
      .sort((left, right) => {
        if (this.sortColumn() === 'date') {
          if (!left.trainingDate || !right.trainingDate) {
            if (!left.trainingDate && !right.trainingDate) return (left.id - right.id) * direction;
            return !left.trainingDate ? -1 : 1;
          }
          const dateComparison = left.trainingDate.localeCompare(right.trainingDate);
          return dateComparison === 0
            ? (left.id - right.id) * direction
            : dateComparison * direction;
        }
        if (this.sortColumn() === 'participants') {
          return (left.participantCount - right.participantCount) * direction;
        }
        const leftValue = this.sortColumn() === 'name'
          ? left.name
          : left.trainingGroup?.name ?? 'indywidualny';
        const rightValue = this.sortColumn() === 'name'
          ? right.name
          : right.trainingGroup?.name ?? 'indywidualny';
        return leftValue.localeCompare(rightValue, 'pl', { sensitivity: 'base', numeric: true }) * direction;
      });
  });
  /** The calendar does not use the date range. */
  readonly activeFilterCount = computed(() => [
    this.view() === 'list' && (this.trainingDateFrom() || this.trainingDateTo()), this.statusFilter(), this.trainingTypeFilter(),
  ].filter(Boolean).length);
  readonly selectableTrainings = computed(() =>
    this.loading() || this.errorMessage() ? [] : this.visibleTrainings(),
  );
  readonly visibleSelectedCount = computed(() => {
    const selected = new Set(this.selectedIds());
    return this.selectableTrainings().filter((training) => selected.has(training.id)).length;
  });
  readonly allVisibleSelected = computed(() =>
    this.selectableTrainings().length > 0 && this.visibleSelectedCount() === this.selectableTrainings().length,
  );
  readonly someVisibleSelected = computed(() =>
    this.visibleSelectedCount() > 0 && !this.allVisibleSelected(),
  );

  readonly auth = inject(AuthService);
  private readonly api = inject(TrainingsApiService);
  private readonly importsApi = inject(TrainingImportsApiService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly printSelection = inject(TrainingPrintSelectionService);
  private importRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  private importRefreshPending = false;
  private calendarRequest: Subscription | null = null;
  private loadedCalendarMonth: string | null = null;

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
    this.api.exportJson(this.selectedIds()).pipe(
      catchError((error: unknown) => {
        this.bulkError.set(this.getExportErrorMessage(error));
        return EMPTY;
      }),
      finalize(() => this.bulkPending.set(false)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((blob) => {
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
    this.loadTrainings();
    if (this.hasStaffView) this.refreshImports();
    this.destroyRef.onDestroy(() => {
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
  }

  setView(view: 'list' | 'calendar'): void {
    if (this.view() === view) return;
    this.view.set(view);
    if (view === 'calendar' && this.loadedCalendarMonth !== this.calendarMonth()) {
      this.loadCalendarTrainings();
    } else if (view === 'list') {
      this.calendarRequest?.unsubscribe();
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
    }
  }

  onTrainingTypeChange(event: Event): void {
    const select = event.target;
    if (!(select instanceof HTMLSelectElement)) return;
    const value = select.value;
    if (value === '' || value === 'TEMPO' || value === 'FREE_TEXT') {
      this.trainingTypeFilter.set(value);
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
    }
  }

  sortBy(column: 'name' | 'date' | 'group' | 'participants'): void {
    if (this.sortColumn() === column) {
      this.sortDirection.update((direction) => direction === 'asc' ? 'desc' : 'asc');
      return;
    }
    this.sortColumn.set(column);
    this.sortDirection.set(column === 'date' ? 'desc' : 'asc');
  }

  get hasSearchQuery(): boolean {
    return this.query().trim().length > 0 ||
      this.selectedGroupIds().length > 0 ||
      this.trainingDateFrom().length > 0 ||
      this.trainingDateTo().length > 0 ||
      this.statusFilter() !== '' ||
      this.trainingTypeFilter() !== '';
  }

  retry(): void {
    this.loadTrainings();
  }

  toggleTraining(id: number, event: Event): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    this.selectedIds.update((ids) => input.checked
      ? ids.includes(id) ? ids : [...ids, id]
      : ids.filter((current) => current !== id));
    if (!this.selectedIds().length) this.actionsOpen.set(false);
  }

  toggleVisibleTrainings(event: Event): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || this.loading() || this.errorMessage()) return;
    const visibleIds = this.selectableTrainings().map((training) => training.id);
    const visible = new Set(visibleIds);
    this.selectedIds.update((ids) => input.checked
      ? [...ids, ...visibleIds.filter((id) => !ids.includes(id))]
      : ids.filter((id) => !visible.has(id)));
    if (!this.selectedIds().length) this.actionsOpen.set(false);
  }

  @HostListener('document:keydown.escape')
  closeActions(): void {
    this.actionsOpen.set(false);
  }

  get hasSelectedPlanned(): boolean {
    return this.allTrainings().some((training) => training.canManage
      && training.status === 'PLANNED' && this.selectedIds().includes(training.id));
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
    const manageable = new Set(this.allTrainings().filter((item) => item.canManage).map((item) => item.id));
    const ids = this.selectedIds().filter((id) => manageable.has(id));
    const readOnlyCount = this.selectedIds().length - ids.length;
    this.bulkPending.set(true);
    this.actionsOpen.set(false);
    this.bulkError.set(null);
    this.successMessage.set(null);
    this.api.bulkComplete(ids).pipe(
      catchError((error: unknown) => {
        this.bulkError.set(this.getBulkErrorMessage(error));
        return EMPTY;
      }),
      finalize(() => this.bulkPending.set(false)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((response) => {
      const skipped = this.allTrainings().filter((item) => response.skippedUndatedIds.includes(item.id))
        .map((item) => item.name);
      this.selectedIds.set([]);
      const message = skipped.length
        ? `Zakończono: ${response.completedIds.length}. Bez daty, pominięto: ${skipped.join(', ')}.`
        : `Zakończono treningi: ${response.completedIds.length}.`;
      this.loadTrainings(readOnlyCount
        ? `${message} Pominięto treningi innych trenerów: ${readOnlyCount}.` : message, true);
    });
  }

  private getBulkErrorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse && error.status === 401) return 'Sesja wygasła lub użytkownik nie jest zalogowany.';
    if (error instanceof HttpErrorResponse && error.status === 403) return 'Brak dostępu do tej operacji.';
    if (error instanceof HttpErrorResponse && error.status === 404) return 'Nie znaleziono treningu lub brak dostępu. Żaden trening nie został zmieniony.';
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
    this.loadTrainings(`Zaimportowano nowe treningi: ${response.createdCount}.`, true);
  }

  closeImportModal(): void {
    this.importModalOpen.set(false);
  }

  onTrainingImportUploaded(response: TrainingImportUploadResponse): void {
    this.importModalOpen.set(false);
    this.successMessage.set(response.possibleDuplicate
      ? 'Zdjęcie przesłano. Możliwy duplikat: istnieje podobny import treningu.'
      : 'Zdjęcie przesłano do przetworzenia.');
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
    this.importsApi.getActive().pipe(
      catchError((error: unknown) => {
        this.importsError.set(this.getImportErrorMessage(error, 'Nie udało się pobrać importów treningów.'));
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
    ).subscribe((imports) => {
      this.imports.set(imports);
      this.importsError.set(null);
    });
  }

  retryImport(item: TrainingImportListItem): void {
    if (!item.canManage || item.status !== 'FAILED' || this.retryingImportIds().includes(item.id)) return;
    this.retryingImportIds.update((ids) => [...ids, item.id]);
    this.importRetryErrors.update((errors) => {
      const updated = { ...errors };
      delete updated[item.id];
      return updated;
    });
    this.importsApi.retry(item.id).pipe(
      catchError((error: unknown) => {
        this.importRetryErrors.update((errors) => ({
          ...errors,
          [item.id]: this.getImportErrorMessage(error, 'Nie udało się ponowić przetwarzania.'),
        }));
        return EMPTY;
      }),
      finalize(() => this.retryingImportIds.update((ids) => ids.filter((id) => id !== item.id))),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((response) => {
      this.imports.update((items) => items.map((current) => current.id === item.id
        ? {
          ...current,
          status: response.status,
          nextRetryAt: response.nextRetryAt,
          failureMessage: response.latestAttempt?.failureMessage ?? null,
        }
        : current));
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
    return item.status === 'PENDING' || item.status === 'PROCESSING'
      || (item.status === 'FAILED' && item.nextRetryAt !== null);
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
    this.loadTrainings('Trening został trwale usunięty.', true);
  }

  formatDate(date: string | null): string {
    return date ? formatDate(date) : 'Bez daty';
  }

  private loadTrainings(successMessage?: string, refreshCalendar = false): void {
    if (refreshCalendar) {
      this.loadedCalendarMonth = null;
      if (this.view() === 'calendar') this.loadCalendarTrainings();
    }
    this.loading.set(true);
    this.errorMessage.set(null);
    this.api
      .getAll(true)
      .pipe(
        catchError((error: unknown) => {
          this.allTrainings.set([]);
          this.errorMessage.set(this.getErrorMessage(error));
          return EMPTY;
        }),
        finalize(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((trainings) => {
        this.allTrainings.set(trainings);
        const available = new Set(trainings.map((training) => training.id));
        this.selectedIds.update((ids) => ids.filter((id) => available.has(id)));
        if (successMessage) this.successMessage.set(successMessage);
      });
  }

  private loadCalendarTrainings(): void {
    const month = this.calendarMonth();
    this.calendarRequest?.unsubscribe();
    this.calendarLoading.set(true);
    this.calendarError.set(null);
    this.calendarRequest = this.api.getCalendarMonth(month).pipe(
      take(1),
      catchError((error: unknown) => {
        this.calendarError.set(this.getCalendarErrorMessage(error));
        return EMPTY;
      }),
      finalize(() => this.calendarLoading.set(false)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((trainings) => {
      if (month !== this.calendarMonth()) return;
      this.calendarTrainings.set(trainings);
      this.loadedCalendarMonth = month;
      this.selectedCalendarDate.set(this.defaultCalendarDate(month));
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
