import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, catchError, finalize } from 'rxjs';
import { TestCategory, TestResponse } from './test.model';
import { TestsApiService } from './tests-api.service';
import { TestFormModalComponent } from './test-form-modal.component';
import { TestTabsComponent } from '../../shared/test-tabs.component';
import { FilterBarComponent } from '../../shared/filter-bar.component';
import {
  ActiveFilter,
  StatusFilterComponent,
  matchesActiveFilter,
} from '../../shared/status-filter.component';

@Component({
  imports: [FilterBarComponent, StatusFilterComponent, TestFormModalComponent, TestTabsComponent],
  selector: 'app-test-management-page',
  styleUrl: './test-management.page.scss',
  templateUrl: './test-management.page.html',
})
export class TestManagementPage implements OnInit {
  readonly allTests = signal<TestResponse[]>([]);
  readonly loading = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly query = signal('');
  readonly statusFilter = signal<ActiveFilter>('true');
  readonly selectedCategory = signal<TestCategory | ''>('');
  readonly sortColumn = signal<'name' | 'category'>('name');
  readonly sortDirection = signal<'asc' | 'desc'>('asc');
  readonly formMode = signal<'CREATE' | 'EDIT'>('CREATE');
  readonly selectedTest = signal<TestResponse | null>(null);
  readonly isFormOpen = signal(false);
  readonly statusUpdatingId = signal<number | null>(null);
  readonly statusError = signal<string | null>(null);
  readonly activeFilterCount = computed(
    () => [this.selectedCategory(), this.statusFilter() !== 'true'].filter(Boolean).length,
  );
  readonly visibleTests = computed(() => {
    const query = this.query().trim().toLowerCase();
    const category = this.selectedCategory();
    const direction = this.sortDirection() === 'asc' ? 1 : -1;
    return this.allTests()
      .filter(
        (test) =>
          matchesActiveFilter(this.statusFilter(), test.active) &&
          (!query || test.name.toLowerCase().includes(query)) &&
          (!category || test.category === category),
      )
      .sort((left, right) => {
        const leftValue =
          this.sortColumn() === 'name' ? left.name : this.categoryLabel(left.category);
        const rightValue =
          this.sortColumn() === 'name' ? right.name : this.categoryLabel(right.category);
        return (
          leftValue.localeCompare(rightValue, 'pl', { sensitivity: 'base', numeric: true }) *
          direction
        );
      });
  });

  private readonly api = inject(TestsApiService);
  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    this.loadTests();
  }

  onCategoryChange(event: Event): void {
    const select = event.target;
    if (select instanceof HTMLSelectElement) {
      const value = select.value;
      if (value === '' || value === 'TIME' || value === 'DISTANCE' || value === 'SPEED') {
        this.selectedCategory.set(value);
      }
    }
  }

  sortBy(column: 'name' | 'category'): void {
    if (this.sortColumn() === column) {
      this.sortDirection.update((direction) => (direction === 'asc' ? 'desc' : 'asc'));
      return;
    }
    this.sortColumn.set(column);
    this.sortDirection.set('asc');
  }

  categoryLabel(category: TestCategory): string {
    switch (category) {
      case 'TIME':
        return 'Czas';
      case 'DISTANCE':
        return 'Dystans';
      case 'SPEED':
        return 'Prędkość';
    }
  }

  retry(): void {
    this.loadTests();
  }

  openCreateForm(): void {
    this.formMode.set('CREATE');
    this.selectedTest.set(null);
    this.isFormOpen.set(true);
  }

  openEditForm(test: TestResponse): void {
    this.formMode.set('EDIT');
    this.selectedTest.set(test);
    this.isFormOpen.set(true);
  }

  closeForm(): void {
    this.isFormOpen.set(false);
  }

  onTestSaved(test: TestResponse): void {
    this.allTests.update((tests) => {
      const existingIndex = tests.findIndex((current) => current.id === test.id);
      if (existingIndex < 0) {
        return [...tests, test];
      }
      return tests.map((current) => (current.id === test.id ? test : current));
    });
    this.closeForm();
  }

  toggleStatus(test: TestResponse): void {
    if (this.statusUpdatingId() !== null) {
      return;
    }

    this.statusUpdatingId.set(test.id);
    this.statusError.set(null);
    this.api
      .changeStatus(test.id, { active: !test.active })
      .pipe(
        catchError((error: unknown) => {
          this.statusError.set(this.getStatusErrorMessage(error));
          return EMPTY;
        }),
        finalize(() => this.statusUpdatingId.set(null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((updatedTest) => {
        this.allTests.update((tests) =>
          tests.map((current) => (current.id === updatedTest.id ? updatedTest : current)),
        );
      });
  }

  get hasSearchQuery(): boolean {
    return this.query().trim().length > 0 || this.activeFilterCount() > 0;
  }

  private loadTests(): void {
    this.loading.set(true);
    this.errorMessage.set(null);
    this.api
      .getAll()
      .pipe(
        catchError((error: unknown) => {
          this.allTests.set([]);
          this.errorMessage.set(this.getErrorMessage(error));
          return EMPTY;
        }),
        finalize(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((tests) => this.allTests.set(tests));
  }

  private getErrorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse && error.status === 401) {
      return 'Sesja wygasła lub użytkownik nie jest zalogowany.';
    }
    if (error instanceof HttpErrorResponse && error.status === 403) {
      return 'Brak dostępu do listy testów.';
    }
    return 'Nie udało się pobrać listy testów. Spróbuj ponownie.';
  }

  private getStatusErrorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse && error.status === 401) {
      return 'Sesja wygasła lub użytkownik nie jest zalogowany.';
    }
    if (error instanceof HttpErrorResponse && error.status === 403) {
      return 'Brak dostępu do zmiany statusu testu.';
    }
    return 'Nie udało się zmienić statusu testu. Spróbuj ponownie.';
  }
}
