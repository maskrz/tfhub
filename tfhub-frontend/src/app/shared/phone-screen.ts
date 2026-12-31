import { DestroyRef, Signal, inject, signal } from '@angular/core';

/** Whether the screen is phone-sized. Follows rotation and window resizing. */
export function phoneScreen(): Signal<boolean> {
  const query = window.matchMedia?.('(max-width: 700px)');
  const matches = signal(query?.matches ?? false);
  if (query) {
    const update = () => matches.set(query.matches);
    query.addEventListener('change', update);
    inject(DestroyRef).onDestroy(() => query.removeEventListener('change', update));
  }
  return matches.asReadonly();
}
