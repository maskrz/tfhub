import { TestBed } from '@angular/core/testing';
import { Observable } from 'rxjs';
import { ActivatedRouteSnapshot, RouterStateSnapshot } from '@angular/router';
import { ConfirmService } from './confirm.service';
import {
  PageWithForm,
  UnsavedChanges,
  trackUnsavedChanges,
  unsavedChangesGuard,
} from './unsaved-changes';

describe('unsaved changes', () => {
  let value: { names: string[] };
  let changes: UnsavedChanges;

  beforeEach(() => {
    value = { names: ['a', 'b'] };
    changes = TestBed.runInInjectionContext(() => trackUnsavedChanges(() => value));
  });

  afterEach(() => vi.restoreAllMocks());

  function unload(): boolean {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }

  it('ignores a form that has not been loaded and notices reordering', () => {
    expect(changes.changed()).toBe(false);
    changes.markSaved();
    expect(changes.changed()).toBe(false);
    expect(unload()).toBe(false);

    value = { names: ['b', 'a'] };
    expect(changes.changed()).toBe(true);
    expect(unload()).toBe(true);

    value = { names: ['a', 'b'] };
    expect(changes.changed()).toBe(false);
  });

  it('stops listening when the page is destroyed', () => {
    changes.markSaved();
    value = { names: [] };
    TestBed.resetTestingModule();
    expect(unload()).toBe(false);
  });

  it('asks only when there is something to lose', () => {
    const confirm = TestBed.inject(ConfirmService);
    const leave = (page: PageWithForm) =>
      TestBed.runInInjectionContext(() =>
        unsavedChangesGuard(
          page,
          {} as ActivatedRouteSnapshot,
          {} as RouterStateSnapshot,
          {} as RouterStateSnapshot,
        ),
      );

    expect(leave({ hasUnsavedChanges: () => false })).toBe(true);
    expect(confirm.question()).toBeNull();

    for (const answer of [false, true]) {
      const answers: unknown[] = [];
      (leave({ hasUnsavedChanges: () => true }) as Observable<boolean>).subscribe((value) =>
        answers.push(value),
      );
      expect(confirm.question()?.title).toBe('Masz niezapisane zmiany');
      confirm.answer(answer);
      expect(answers).toEqual([answer]);
    }
  });
});
