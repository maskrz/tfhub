import { DestroyRef, inject } from '@angular/core';
import { CanDeactivateFn } from '@angular/router';
import { ConfirmService } from './confirm.service';

export interface PageWithForm {
  hasUnsavedChanges(): boolean;
}

export interface UnsavedChanges {
  /** Remembers the current form value as saved. */
  markSaved(): void;
  changed(): boolean;
}

/**
 * Compares the form with its last saved value, so reordering and removing rows count too and
 * restoring the original value does not. The browser also warns when the tab is closed or reloaded.
 */
export function trackUnsavedChanges(value: () => unknown): UnsavedChanges {
  let saved: string | null = null;
  const changes: UnsavedChanges = {
    markSaved: () => {
      saved = JSON.stringify(value());
    },
    changed: () => saved !== null && saved !== JSON.stringify(value()),
  };
  warnBeforeUnload(() => changes.changed());
  return changes;
}

export function warnBeforeUnload(hasChanges: () => boolean): void {
  const listener = (event: BeforeUnloadEvent) => {
    if (hasChanges()) event.preventDefault();
  };
  window.addEventListener('beforeunload', listener);
  inject(DestroyRef).onDestroy(() => window.removeEventListener('beforeunload', listener));
}

export const unsavedChangesGuard: CanDeactivateFn<PageWithForm> = (page) =>
  !page.hasUnsavedChanges() ||
  inject(ConfirmService).ask({
    title: 'Masz niezapisane zmiany',
    message: 'Jeśli opuścisz tę stronę, zmiany nie zostaną zapisane.',
    confirmLabel: 'Opuść stronę',
    cancelLabel: 'Zostań',
    danger: true,
  });
