import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { of } from 'rxjs';
import { hasRole } from '../../core/auth/auth.model';
import { AuthService } from '../../core/auth/auth.service';
import {
  TestingSessionFilters,
  TestingSessionSort,
  TestingSessionSummary,
  sessionGroupNames,
  sessionStatusLabel,
} from './testing-session.model';
import { TestingSessionsApiService } from './testing-sessions-api.service';
import { TestingSessionDeleteConfirmationComponent } from './testing-session-delete-confirmation.component';
import { completeDate, formatDate } from '../../shared/format';
import { ListStateService } from '../../shared/list-state.service';
import { LoadMoreComponent } from '../../shared/load-more.component';
import { PagedList, TYPING_PAUSE_MS } from '../../shared/paged-list';
import { FilterBarComponent } from '../../shared/filter-bar.component';
import { TrashIconComponent } from '../../shared/trash-icon.component';
import { TestTabsComponent } from '../../shared/test-tabs.component';

interface SavedSessions {
  filters: TestingSessionFilters;
  rowCount: number;
  scrollY: number;
}

@Component({
  selector: 'app-testing-sessions-page',
  imports: [
    FilterBarComponent,
    LoadMoreComponent,
    RouterLink,
    TestTabsComponent,
    TestingSessionDeleteConfirmationComponent,
    TrashIconComponent,
  ],
  templateUrl: './testing-sessions.page.html',
  styleUrl: './testing-sessions.page.scss',
})
export class TestingSessionsPage implements OnInit {
  private readonly api = inject(TestingSessionsApiService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly listState = inject(ListStateService);
  private readonly restored = this.listState.restore<SavedSessions>(
    'testing-sessions',
    /^\/testing-sessions\/\d+/,
  );
  readonly list = new PagedList<TestingSessionSummary>((offset, limit) => {
    const filters = this.filters();
    return filters.fromDate && filters.toDate && filters.fromDate > filters.toDate
      ? of({ items: [], total: 0 })
      : this.api.list(filters, offset, limit);
  });
  readonly error = computed(() => {
    const error = this.list.error();
    return (
      error &&
      ((error instanceof HttpErrorResponse && error.error?.detail) ||
        'Nie udało się pobrać sesji z matą. Spróbuj ponownie.')
    );
  });
  readonly sessionToDelete = signal<TestingSessionSummary | null>(null);
  readonly deletionMessage = signal<string | null>(null);
  readonly query = signal('');
  readonly statusFilter = signal<'' | TestingSessionSummary['status']>('');
  readonly dateFrom = signal('');
  readonly dateTo = signal('');
  readonly sortColumn = signal<TestingSessionSort>('DATE');
  readonly sortDirection = signal<'asc' | 'desc'>('desc');
  readonly activeFilterCount = computed(
    () => [this.dateFrom() || this.dateTo(), this.statusFilter()].filter(Boolean).length,
  );
  readonly formatDate = formatDate;
  readonly statusLabel = sessionStatusLabel;
  readonly groupNames = sessionGroupNames;

  ngOnInit(): void {
    if (this.restored) this.applyFilters(this.restored.filters);
    this.destroyRef.onDestroy(() =>
      this.listState.save('testing-sessions', {
        filters: this.filters(),
        rowCount: this.list.items().length,
        scrollY: this.listState.scrollY,
      } satisfies SavedSessions),
    );
    this.list.load({ rowCount: this.restored?.rowCount, scrollY: this.restored?.scrollY });
  }
  onQueryChange(query: string): void {
    this.query.set(query);
    this.list.load({ delay: TYPING_PAUSE_MS });
  }
  onDateChange(event: Event, bound: 'from' | 'to'): void {
    (bound === 'from' ? this.dateFrom : this.dateTo).set((event.target as HTMLInputElement).value);
    this.list.load({ delay: TYPING_PAUSE_MS });
  }
  onStatusChange(event: Event): void {
    this.statusFilter.set(
      (event.target as HTMLSelectElement).value as TestingSessionFilters['status'],
    );
    this.list.load();
  }
  hasActiveFilters(): boolean {
    return this.query().trim().length > 0 || this.activeFilterCount() > 0;
  }
  get canCreate(): boolean {
    return hasRole(this.auth.currentUser(), 'COACH');
  }
  sortBy(column: TestingSessionSort): void {
    if (this.sortColumn() === column) {
      this.sortDirection.update((direction) => (direction === 'asc' ? 'desc' : 'asc'));
    } else {
      this.sortColumn.set(column);
      this.sortDirection.set('asc');
    }
    this.list.load();
  }
  deleted(): void {
    this.list.reload();
    this.sessionToDelete.set(null);
    this.deletionMessage.set('Sesja z matą została usunięta.');
  }

  private filters(): TestingSessionFilters {
    return {
      query: this.query().trim(),
      status: this.statusFilter(),
      fromDate: completeDate(this.dateFrom()),
      toDate: completeDate(this.dateTo()),
      sort: this.sortColumn(),
      ascending: this.sortDirection() === 'asc',
    };
  }
  private applyFilters(filters: TestingSessionFilters): void {
    this.query.set(filters.query);
    this.statusFilter.set(filters.status);
    this.dateFrom.set(filters.fromDate);
    this.dateTo.set(filters.toDate);
    this.sortColumn.set(filters.sort);
    this.sortDirection.set(filters.ascending ? 'asc' : 'desc');
  }
}
