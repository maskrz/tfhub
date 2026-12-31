import { HttpErrorResponse } from '@angular/common/http';
import {
  AfterViewInit,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { EMPTY, catchError, finalize, take } from 'rxjs';
import { TestingSessionSummary } from './testing-session.model';
import { TestingSessionsApiService } from './testing-sessions-api.service';

@Component({
  selector: 'app-testing-session-delete-confirmation',
  templateUrl: './testing-session-delete-confirmation.component.html',
  styleUrl: '../trainings/training-delete-confirmation.component.scss',
})
export class TestingSessionDeleteConfirmationComponent implements AfterViewInit {
  @Input({ required: true }) session!: TestingSessionSummary;
  @Input({ required: true }) testName!: string;
  @Input({ required: true }) date!: string;
  @Output() deleted = new EventEmitter<void>();
  @Output() cancelled = new EventEmitter<void>();
  @ViewChild('dialog') private dialog!: ElementRef<HTMLDialogElement>;

  readonly deleting = signal(false);
  readonly errorMessage = signal<string | null>(null);
  private readonly api = inject(TestingSessionsApiService);

  ngAfterViewInit(): void {
    const dialog = this.dialog.nativeElement;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }

  confirm(): void {
    if (this.deleting()) return;
    this.errorMessage.set(null);
    this.deleting.set(true);
    this.api
      .delete(this.session.id)
      .pipe(
        take(1),
        catchError((error: unknown) => {
          this.errorMessage.set(this.messageFor(error));
          return EMPTY;
        }),
        finalize(() => this.deleting.set(false)),
      )
      .subscribe(() => {
        this.closeDialog();
        this.deleted.emit();
      });
  }

  cancel(): void {
    if (this.deleting()) return;
    this.closeDialog();
    this.cancelled.emit();
  }

  onDialogCancel(event: Event): void {
    event.preventDefault();
    this.cancel();
  }

  private closeDialog(): void {
    const dialog = this.dialog.nativeElement;
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  }

  private messageFor(error: unknown): string {
    if (error instanceof HttpErrorResponse && error.status === 401)
      return 'Sesja wygasła lub użytkownik nie jest zalogowany.';
    if (error instanceof HttpErrorResponse && error.status === 403)
      return 'Brak dostępu do usunięcia sesji lub jej wyników.';
    if (error instanceof HttpErrorResponse && error.status === 404)
      return 'Nie znaleziono sesji lub jej wyników albo brak dostępu. Lista nie została zmieniona.';
    return 'Nie udało się usunąć sesji. Spróbuj ponownie.';
  }
}
