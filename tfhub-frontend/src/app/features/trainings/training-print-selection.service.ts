import { Injectable } from '@angular/core';

const STORAGE_KEY = 'tfhub.trainingPrintSelection';

/** Kept for the browser tab, so that refreshing the print preview does not lose the selection. */
@Injectable({ providedIn: 'root' })
export class TrainingPrintSelectionService {
  set(ids: number[]): void {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  }

  get(): number[] {
    try {
      const ids: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '[]');
      return Array.isArray(ids) ? ids.filter((id) => Number.isSafeInteger(id)) : [];
    } catch {
      return [];
    }
  }
}
