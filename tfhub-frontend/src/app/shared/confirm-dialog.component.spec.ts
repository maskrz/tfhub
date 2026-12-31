import { TestBed } from '@angular/core/testing';
import { ConfirmDialogComponent } from './confirm-dialog.component';
import { ConfirmQuestion, ConfirmService } from './confirm.service';

describe('ConfirmDialogComponent', () => {
  const question: ConfirmQuestion = {
    title: 'Usunąć wynik?',
    message: 'Nie można tego cofnąć.',
    confirmLabel: 'Usuń wynik',
    danger: true,
  };

  function open() {
    const fixture = TestBed.createComponent(ConfirmDialogComponent);
    const service = TestBed.inject(ConfirmService);
    const answers: boolean[] = [];
    service.ask(question).subscribe((answer) => answers.push(answer));
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    return { fixture, service, answers, host, dialog: host.querySelector('dialog')! };
  }

  it('shows the question and passes on the answer', () => {
    const { fixture, answers, host, dialog } = open();
    expect(dialog.textContent).toContain('Usunąć wynik?');
    expect(dialog.textContent).toContain('Nie można tego cofnąć.');

    (dialog.querySelector('.button--danger') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(answers).toEqual([true]);
    expect(host.querySelector('dialog')).toBeNull();
  });

  it('treats the cancel button and Escape as "no"', () => {
    const first = open();
    (first.dialog.querySelector('.button--secondary') as HTMLButtonElement).click();
    expect(first.answers).toEqual([false]);

    const second = open();
    const escape = new Event('cancel', { cancelable: true });
    second.dialog.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(second.answers).toEqual([false]);
  });

  it('answers "no" when another question is asked or the layout disappears', () => {
    const { fixture, service, answers } = open();
    const next: boolean[] = [];
    service.ask(question).subscribe((answer) => next.push(answer));
    expect(answers).toEqual([false]);
    expect(next).toEqual([]);

    fixture.destroy();
    expect(next).toEqual([false]);
    expect(service.question()).toBeNull();
  });
});
