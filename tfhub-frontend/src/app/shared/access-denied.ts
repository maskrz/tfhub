import { HttpErrorResponse } from '@angular/common/http';

/** Trying again cannot help when the server denied access. */
export function isAccessDenied(error: unknown): boolean {
  return error instanceof HttpErrorResponse && error.status === 403;
}
