import { HttpErrorResponse } from '@angular/common/http';
import { isAccessDenied } from './access-denied';

describe('isAccessDenied', () => {
  it('is true only for a refused request', () => {
    expect(isAccessDenied(new HttpErrorResponse({ status: 403 }))).toBe(true);
    expect(isAccessDenied(new HttpErrorResponse({ status: 500 }))).toBe(false);
    expect(isAccessDenied(new Error())).toBe(false);
  });
});
