import { NavigationError } from '@angular/router';

const STORAGE_KEY = 'tfhub.reloadedAt';
const MINIMUM_INTERVAL_MS = 30_000;

/** After a deployment an open tab asks for page files that no longer exist; loading the page anew fixes it. */
export function reloadAfterDeployment(
  error: NavigationError,
  open = (url: string) => window.location.assign(url),
): void {
  const message = error.error instanceof Error ? error.error.message : String(error.error);
  if (!/dynamically imported module|importing a module script failed/i.test(message)) return;
  // A file that is really missing must not reload the page forever.
  if (Date.now() - Number(sessionStorage.getItem(STORAGE_KEY)) < MINIMUM_INTERVAL_MS) return;
  sessionStorage.setItem(STORAGE_KEY, String(Date.now()));
  open(error.url);
}
