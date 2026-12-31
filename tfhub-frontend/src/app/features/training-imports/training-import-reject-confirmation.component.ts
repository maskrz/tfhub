import { HttpErrorResponse } from '@angular/common/http';
import {
  AfterViewInit,
  Component,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { EMPTY, catchError, finalize, take } from 'rxjs';
import { TrainingImportsApiService } from './training-imports-api.service';

@Component({
  selector: 'app-training-import-reject-confirmation',
  templateUrl: './training-import-reject-confirmation.component.html',
  styleUrl: '../trainings/training-delete-confirmation.component.scss',
})
export class TrainingImportRejectConfirmationComponent implements AfterViewInit {
  readonly importId = input.required<number>();
  readonly rejected = output<void>();
  readonly cancelled = output<void>();
  readonly rejecting = signal(false);
  readonly errorMessage = signal<string | null>(null);

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly api = inject(TrainingImportsApiService);

  ngAfterViewInit(): void {
    const dialog = this.dialog().nativeElement;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }

  confirm(): void {
    if (this.rejecting()) return;
    this.errorMessage.set(null);
    this.rejecting.set(true);
    this.api
      .reject(this.importId())
      .pipe(
        take(1),
        catchError((error: unknown) => {
          this.errorMessage.set(this.getErrorMessage(error));
          return EMPTY;
        }),
        finalize(() => this.rejecting.set(false)),
      )
      .subscribe(() => this.rejected.emit());
  }

  cancel(): void {
    if (!this.rejecting()) this.cancelled.emit();
  }

  private getErrorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse && error.status === 401) {
      return 'Sesja wygasła lub użytkownik nie jest zalogowany.';
    }
    if (error instanceof HttpErrorResponse && error.status === 404) {
      return 'Nie znaleziono importu lub brak dostępu.';
    }
    if (error instanceof HttpErrorResponse && error.status === 409) {
      return 'Stan importu uległ zmianie. Zamknij okno i sprawdź jego aktualny status.';
    }
    return 'Nie udało się odrzucić importu. Spróbuj ponownie.';
  }
}
