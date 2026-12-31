import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, catchError, finalize } from 'rxjs';
import { AccountsApiService } from '../accounts/accounts-api.service';
import { ModalDialogDirective } from '../../shared/modal-dialog.directive';
import { SearchableSelectDropdownComponent } from '../../shared/searchable-select-dropdown.component';
import { TestingSession } from './testing-session.model';
import { TestingSessionsApiService } from './testing-sessions-api.service';

/** Lets an administrator give a session to another active trainer. */
@Component({
  selector: 'app-testing-session-owner-dialog',
  imports: [ModalDialogDirective, SearchableSelectDropdownComponent],
  template: `
    <dialog
      appModalDialog
      class="modal modal--small"
      aria-labelledby="owner-title"
      (cancel)="$event.preventDefault(); cancel()"
    >
      <header class="modal-header"><h2 id="owner-title">Zmień prowadzącego</h2></header>
      <div class="modal-content">
        <p>
          Teraz sesję prowadzi {{ session().ownerName }}. Nowy prowadzący będzie mógł ją dokończyć i
          usunąć.
        </p>
        <div class="filter-field">
          <span>Trener</span>
          <app-searchable-select-dropdown
            [options]="trainers()"
            [selectedId]="selectedId()"
            label="Trener"
            controlId="session-owner-options"
            placeholder="Wybierz trenera"
            (selectedIdChange)="selectedId.set($event)"
          />
        </div>
        <p>Wynik zawodnika, którego nowy prowadzący nie trenuje, zostanie tylko w sesji.</p>
        @if (error(); as message) {
          <p class="form-error" role="alert">{{ message }}</p>
        }
      </div>
      <footer class="modal-footer">
        <button
          type="button"
          class="button button--secondary"
          [disabled]="saving()"
          (click)="cancel()"
        >
          Anuluj
        </button>
        <button
          type="button"
          class="button button--primary"
          [disabled]="saving() || !selectedId()"
          (click)="save()"
        >
          Zapisz
        </button>
      </footer>
    </dialog>
  `,
  styles: `
    .form-error {
      color: var(--button-danger);
    }
  `,
})
export class TestingSessionOwnerDialogComponent implements OnInit {
  readonly session = input.required<TestingSession>();
  /** Emits the changed session, or null when nothing changed. */
  readonly closed = output<TestingSession | null>();
  readonly trainers = signal<{ id: number; name: string }[]>([]);
  readonly selectedId = signal<number | null>(null);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  private readonly api = inject(TestingSessionsApiService);
  private readonly accountsApi = inject(AccountsApiService);
  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    this.accountsApi
      .getTrainers()
      .pipe(
        catchError(() => {
          this.error.set('Nie udało się pobrać listy trenerów. Zamknij okno i spróbuj ponownie.');
          return EMPTY;
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((accounts) =>
        this.trainers.set(
          accounts
            .filter((account) => account.active && account.id !== this.session().ownerId)
            .map((account) => ({
              id: account.id,
              name:
                account.firstName && account.lastName
                  ? `${account.firstName} ${account.lastName} (${account.username})`
                  : account.username,
            })),
        ),
      );
  }

  save(): void {
    const userId = this.selectedId();
    if (!userId || this.saving()) return;
    this.saving.set(true);
    this.error.set(null);
    this.api
      .owner(this.session().id, userId)
      .pipe(
        catchError((error: unknown) => {
          this.error.set(
            (error instanceof HttpErrorResponse && error.error?.detail) ||
              'Nie udało się zmienić prowadzącego. Spróbuj ponownie.',
          );
          return EMPTY;
        }),
        finalize(() => this.saving.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((session) => this.closed.emit(session));
  }

  cancel(): void {
    if (!this.saving()) this.closed.emit(null);
  }
}
