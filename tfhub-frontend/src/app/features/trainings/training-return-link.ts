import { inject } from '@angular/core';
import { Router } from '@angular/router';

export interface TrainingReturnLink {
  url: string;
  label: string;
}

/**
 * Where a training form leads back to: the training's details when it was opened from there,
 * otherwise the list. Call it while the page is being created.
 */
export function trainingReturnLink(): TrainingReturnLink {
  const previous = inject(Router).currentNavigation()?.previousNavigation?.finalUrl?.toString() ?? '';
  return /^\/trainings\/\d+$/.test(previous)
    ? { url: previous, label: '← Wróć do treningu' }
    : { url: '/trainings', label: '← Wróć do treningów' };
}
