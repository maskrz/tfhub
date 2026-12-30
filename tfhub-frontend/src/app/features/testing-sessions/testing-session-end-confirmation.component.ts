import { Component, EventEmitter, Input, Output } from '@angular/core';
import { ModalDialogDirective } from '../../shared/modal-dialog.directive';

@Component({
  selector: 'app-testing-session-end-confirmation',
  imports: [ModalDialogDirective],
  templateUrl: './testing-session-end-confirmation.component.html',
  styleUrl: '../trainings/training-delete-confirmation.component.scss',
})
export class TestingSessionEndConfirmationComponent {
  @Input({ required: true }) testName!: string;
  /** Participants who are still waiting for their turn. */
  @Input({ required: true }) waiting!: number;
  /** Emits true when the user confirms. */
  @Output() closed = new EventEmitter<boolean>();

  onDialogCancel(event: Event): void {
    event.preventDefault();
    this.closed.emit(false);
  }
}
