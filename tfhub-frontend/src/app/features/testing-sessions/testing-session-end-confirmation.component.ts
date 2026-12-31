import { Component, EventEmitter, Input, Output } from '@angular/core';
import { ModalDialogDirective } from '../../shared/modal-dialog.directive';

export interface SessionEndSummary {
  results: { id: number; name: string; guest: boolean; value: string }[];
  withoutResult: string[];
  /** People with a result who were not marked as finished. */
  unfinished: string[];
}

@Component({
  selector: 'app-testing-session-end-confirmation',
  imports: [ModalDialogDirective],
  templateUrl: './testing-session-end-confirmation.component.html',
  styleUrl: '../trainings/training-delete-confirmation.component.scss',
})
export class TestingSessionEndConfirmationComponent {
  @Input({ required: true }) testName!: string;
  @Input({ required: true }) summary!: SessionEndSummary;
  /** Emits true when the user confirms. */
  @Output() closed = new EventEmitter<boolean>();

  onDialogCancel(event: Event): void {
    event.preventDefault();
    this.closed.emit(false);
  }
}
