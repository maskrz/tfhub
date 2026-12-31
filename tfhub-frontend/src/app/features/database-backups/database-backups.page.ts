import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, catchError, finalize } from 'rxjs';
import { formatDateTime, formatFileSize } from '../../shared/format';
import { DatabaseBackupStatus, DatabaseBackupsApiService } from './database-backups-api.service';

@Component({
  template: `
    <section class="page" aria-labelledby="title">
      <h1 id="title">Kopie zapasowe</h1>
      <p>Kopia obejmuje bazę danych, ale nie zawiera zdjęć z importów treningów.</p>
      @if (error(); as message) {
        <p class="error" role="alert">{{ message }}</p>
      }
      @if (message(); as text) {
        <p role="status">{{ text }}</p>
      }
      @if (status(); as backup) {
        <dl>
          <div>
            <dt>Status ostatniej kopii</dt>
            <dd>
              <span
                class="status-badge"
                [class.status-badge--completed]="backup.status === 'SUCCESS'"
                [class.status-badge--error]="backup.status === 'FAILED'"
                [class.status-badge--warning]="backup.status === 'NEVER'"
                >{{ label(backup.status) }}</span
              >
            </dd>
          </div>
          <div>
            <dt>Ostatnia udana kopia</dt>
            <dd>
              {{ backup.lastSuccessfulAt ? formatDateTime(backup.lastSuccessfulAt) : 'Brak' }}
            </dd>
          </div>
          <div>
            <dt>Rozmiar ostatniej udanej kopii</dt>
            <dd>{{ backup.fileSize === null ? 'Brak' : formatFileSize(backup.fileSize) }}</dd>
          </div>
          <div>
            <dt>Ostatnia znana liczba zapisanych kopii</dt>
            <dd>{{ backup.storedCount }}</dd>
          </div>
          @if (backup.lastError) {
            <div>
              <dt>Ostatni błąd</dt>
              <dd role="alert">{{ backup.lastError }}</dd>
            </div>
          }
        </dl>
      }
      <div class="actions">
        <button
          class="button button--secondary"
          type="button"
          [disabled]="pending()"
          (click)="refresh()"
        >
          Odśwież
        </button>
        <button
          class="button button--primary"
          type="button"
          [disabled]="pending() || status()?.status === 'RUNNING'"
          (click)="start()"
        >
          Utwórz kopię
        </button>
      </div>
      <p>Odtwarzanie bazy wykonuje administrator serwera zgodnie z instrukcją operacyjną.</p>
    </section>
  `,
  styles: `
    .page {
      margin: 0 auto;
      max-width: var(--page-width);
      padding: var(--space-8) clamp(var(--page-gutter-mobile), 3vw, var(--page-gutter-desktop))
        var(--space-12);
    }
    h1 {
      color: #141c2b;
      font-size: var(--heading-page-size);
      font-weight: 700;
      letter-spacing: -0.045em;
      line-height: 1.05;
      margin: 0 0 0.75rem;
    }
    p {
      color: var(--text-muted);
      margin: 0 0 1rem;
    }
    dl {
      background: var(--surface-card);
      border: 1px solid var(--surface-border);
      border-radius: var(--card-radius);
      display: grid;
      gap: 1rem;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
      margin: 0 0 1rem;
      padding: 1.25rem;
    }
    dt {
      color: var(--text-muted);
      font-size: 0.85rem;
      font-weight: 600;
    }
    dd {
      margin: 0.3rem 0 0;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.65rem;
      margin-bottom: 1rem;
    }
    .error {
      color: #a12e2e;
    }
  `,
})
export class DatabaseBackupsPage implements OnInit {
  readonly formatDateTime = formatDateTime;
  readonly formatFileSize = formatFileSize;
  readonly status = signal<DatabaseBackupStatus | null>(null);
  readonly error = signal<string | null>(null);
  readonly message = signal<string | null>(null);
  readonly pending = signal(false);
  private readonly api = inject(DatabaseBackupsApiService);
  private readonly destroyRef = inject(DestroyRef);
  private timer: ReturnType<typeof setTimeout> | null = null;

  ngOnInit(): void {
    this.refresh();
    this.destroyRef.onDestroy(() => {
      if (this.timer !== null) clearTimeout(this.timer);
    });
  }

  refresh(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.pending.set(true);
    this.api
      .status()
      .pipe(
        catchError(() => {
          this.error.set('Nie udało się pobrać stanu kopii bazy danych.');
          return EMPTY;
        }),
        finalize(() => this.pending.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((status) => {
        this.error.set(null);
        this.status.set(status);
        if (status.status === 'RUNNING') this.timer = setTimeout(() => this.refresh(), 5000);
      });
  }

  start(): void {
    if (this.pending() || this.status()?.status === 'RUNNING') return;
    this.pending.set(true);
    this.error.set(null);
    this.message.set(null);
    this.api
      .start()
      .pipe(
        catchError((error: unknown) => {
          this.error.set(
            error instanceof HttpErrorResponse && error.status === 409
              ? 'Kopia jest już wykonywana.'
              : 'Nie udało się uruchomić kopii bazy danych.',
          );
          return EMPTY;
        }),
        finalize(() => this.pending.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        this.message.set('Rozpoczęto tworzenie kopii bazy danych.');
        this.refresh();
      });
  }

  label(status: DatabaseBackupStatus['status']): string {
    return { NEVER: 'Brak kopii', RUNNING: 'W trakcie', SUCCESS: 'Zakończono', FAILED: 'Błąd' }[
      status
    ];
  }
}
