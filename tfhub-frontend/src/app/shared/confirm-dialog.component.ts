import { Component, OnDestroy, inject } from '@angular/core';
import { ConfirmService } from './confirm.service';
import { ModalDialogDirective } from './modal-dialog.directive';

@Component({
  imports: [ModalDialogDirective],
  selector: 'app-confirm-dialog',
  template: `
    @if (confirm.question(); as question) {
      <dialog
        appModalDialog
        class="modal modal--small"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-message"
        (cancel)="$event.preventDefault(); confirm.answer(false)"
      >
        <header class="modal-header">
          <h2 id="confirm-title">{{ question.title }}</h2>
        </header>
        <div class="modal-content">
          <p id="confirm-message">{{ question.message }}</p>
        </div>
        <footer class="modal-footer">
          <button type="button" class="button button--secondary" (click)="confirm.answer(false)">
            {{ question.cancelLabel ?? 'Anuluj' }}
          </button>
          <button
            type="button"
            class="button"
            [class.button--danger]="question.danger"
            [class.button--primary]="!question.danger"
            (click)="confirm.answer(true)"
          >
            {{ question.confirmLabel }}
          </button>
        </footer>
      </dialog>
    }
  `,
})
export class ConfirmDialogComponent implements OnDestroy {
  protected readonly confirm = inject(ConfirmService);

  ngOnDestroy(): void {
    this.confirm.answer(false);
  }
}
