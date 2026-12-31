import { Injectable, signal } from '@angular/core';
import { Observable, Subject } from 'rxjs';

export interface ConfirmQuestion {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  /** Marks an action that removes data or access. */
  danger?: boolean;
}

/** Asks yes/no questions in the application's own dialog, shown by `ConfirmDialogComponent` in the page layout. */
@Injectable({ providedIn: 'root' })
export class ConfirmService {
  readonly question = signal<ConfirmQuestion | null>(null);
  private pending: Subject<boolean> | null = null;

  /** Emits the answer once and completes. A new question answers the previous one with "no". */
  ask(question: ConfirmQuestion): Observable<boolean> {
    this.answer(false);
    const pending = new Subject<boolean>();
    this.pending = pending;
    this.question.set(question);
    return pending.asObservable();
  }

  answer(confirmed: boolean): void {
    const pending = this.pending;
    this.pending = null;
    this.question.set(null);
    pending?.next(confirmed);
    pending?.complete();
  }
}
