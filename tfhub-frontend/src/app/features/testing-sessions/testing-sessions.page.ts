import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { EMPTY, catchError, finalize, forkJoin } from 'rxjs';
import { TestsApiService } from '../tests/tests-api.service';
import { TestResponse } from '../tests/test.model';
import { hasRole } from '../../core/auth/auth.model';
import { AuthService } from '../../core/auth/auth.service';
import { TestingSessionSummary, sessionGroupNames, sessionStatusLabel, sessionTestName } from './testing-session.model';
import { TestingSessionsApiService } from './testing-sessions-api.service';
import { TestingSessionDeleteConfirmationComponent } from './testing-session-delete-confirmation.component';
import { formatDate } from '../../shared/format';
import { FilterBarComponent } from '../../shared/filter-bar.component';
import { TrashIconComponent } from '../../shared/trash-icon.component';
import { TestTabsComponent } from '../../shared/test-tabs.component';

@Component({
  selector: 'app-testing-sessions-page',
  imports: [FilterBarComponent, FormsModule, RouterLink, TestTabsComponent, TestingSessionDeleteConfirmationComponent, TrashIconComponent],
  templateUrl: './testing-sessions.page.html',
  styleUrl: './testing-sessions.page.scss',
})
export class TestingSessionsPage implements OnInit {
  private readonly api = inject(TestingSessionsApiService);
  private readonly testsApi = inject(TestsApiService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  readonly sessions = signal<TestingSessionSummary[]>([]);
  readonly tests = signal<TestResponse[]>([]);
  readonly error = signal<string | null>(null);
  readonly loading = signal(false);
  readonly loaded = signal(false);
  readonly sessionToDelete = signal<TestingSessionSummary | null>(null);
  readonly deletionMessage = signal<string | null>(null);
  readonly query = signal('');
  readonly statusFilter = signal<'' | TestingSessionSummary['status']>('');
  readonly dateFrom = signal('');
  readonly dateTo = signal('');
  readonly sortColumn = signal<'test' | 'date' | 'participants'>('date');
  readonly sortDirection = signal<'asc' | 'desc'>('desc');
  readonly activeFilterCount = computed(() =>
    [this.dateFrom() || this.dateTo(), this.statusFilter()].filter(Boolean).length);
  readonly visibleSessions = computed(() => {
    const terms = this.query().trim().toLocaleLowerCase('pl').split(/\s+/).filter(Boolean);
    const status = this.statusFilter(), from = this.dateFrom(), to = this.dateTo();
    const column = this.sortColumn(), direction = this.sortDirection() === 'asc' ? 1 : -1;
    return this.sessions().filter(session => {
      if (status && session.status !== status) return false;
      if (from && session.date < from) return false;
      if (to && session.date > to) return false;
      const text = `${this.sessionTestName(session)} ${session.protocol} ${session.ownerName} ${sessionGroupNames(session)}`
        .toLocaleLowerCase('pl');
      return terms.every(term => text.includes(term));
    }).sort((left, right) => {
      let comparison: number;
      if (column === 'participants') comparison = left.participantCount - right.participantCount;
      else if (column === 'date') comparison = left.date.localeCompare(right.date);
      else comparison = this.sessionTestName(left).localeCompare(this.sessionTestName(right), 'pl', {
        sensitivity: 'base', numeric: true,
      });
      return (comparison || left.id - right.id) * direction;
    });
  });
  readonly formatDate = formatDate;
  readonly statusLabel = sessionStatusLabel;
  readonly groupNames = sessionGroupNames;

  ngOnInit(): void { this.load(); }
  load(): void {
    if (this.loading()) return;
    this.loading.set(true);
    this.error.set(null);
    forkJoin({ sessions: this.api.list(), tests: this.testsApi.getAll() }).pipe(
      catchError((error: unknown) => {
        this.error.set((error instanceof HttpErrorResponse && error.error?.detail)
          || 'Nie udało się pobrać sesji z matą. Spróbuj ponownie.');
        return EMPTY;
      }),
      finalize(() => this.loading.set(false)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(({ sessions, tests }) => {
      this.tests.set(tests);
      this.sessions.set(sessions);
      this.loaded.set(true);
    });
  }
  get canCreate(): boolean { return hasRole(this.auth.currentUser(), 'COACH'); }
  sessionTestName(session: TestingSessionSummary): string { return sessionTestName(session, this.tests()); }
  sortBy(column: 'test' | 'date' | 'participants'): void {
    if (this.sortColumn() === column) {
      this.sortDirection.update(direction => direction === 'asc' ? 'desc' : 'asc');
    } else {
      this.sortColumn.set(column);
      this.sortDirection.set('asc');
    }
  }
  deleted(id: number): void {
    this.sessions.update(sessions => sessions.filter(session => session.id !== id));
    this.sessionToDelete.set(null);
    this.deletionMessage.set('Sesja z matą została usunięta.');
  }
}
