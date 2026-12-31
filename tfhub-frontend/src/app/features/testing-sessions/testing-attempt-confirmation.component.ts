import {
  AfterViewInit,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  ViewChild,
} from '@angular/core';

/** CANCEL drops an attempt without a measurement; CLOSE keeps a saved one that the mat did not confirm. */
export type AttemptAction = 'CANCEL' | 'CLOSE';

@Component({
  selector: 'app-testing-attempt-confirmation',
  templateUrl: './testing-attempt-confirmation.component.html',
  styleUrl: '../trainings/training-delete-confirmation.component.scss',
})
export class TestingAttemptConfirmationComponent implements AfterViewInit {
  @Input({ required: true }) action!: AttemptAction;
  @Input({ required: true }) athleteName!: string;
  /** Emits true when the user confirms. */
  @Output() closed = new EventEmitter<boolean>();
  @ViewChild('dialog') private dialog!: ElementRef<HTMLDialogElement>;

  ngAfterViewInit(): void {
    const dialog = this.dialog.nativeElement;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }

  close(confirmed: boolean): void {
    const dialog = this.dialog.nativeElement;
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
    this.closed.emit(confirmed);
  }

  onDialogCancel(event: Event): void {
    event.preventDefault();
    this.close(false);
  }
}
