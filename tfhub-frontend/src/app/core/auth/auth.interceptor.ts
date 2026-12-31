import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthService } from './auth.service';

export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return next(request).pipe(
    catchError((error: unknown) => {
      const isAuthRequest = ['/api/auth/login', '/api/auth/session', '/api/csrf'].includes(
        request.url,
      );
      if (error instanceof HttpErrorResponse && error.status === 401 && !isAuthRequest) {
        auth.clearSession();
        // Requests that fail together must not replace the page to return to with the login page.
        if (router.url.split(/[?#]/, 1)[0] !== '/login') {
          void router.navigate(['/login'], { queryParams: { returnUrl: router.url } });
        }
      }
      return throwError(() => error);
    }),
  );
};
