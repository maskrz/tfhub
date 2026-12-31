import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { AuthenticatedUser, hasRole, homeUrl, isStaff } from './auth.model';
import { AuthService } from './auth.service';

/** Allows the route when `check` returns true, otherwise redirects to the URL it returns. */
function userGuard(
  check: (user: AuthenticatedUser, path: string) => true | string,
  returnAfterLogin = false,
): CanActivateFn {
  return (_route, state) => {
    const auth = inject(AuthService);
    const router = inject(Router);
    return auth.ensureSession().pipe(
      map((user) => {
        if (!user) {
          return router.createUrlTree(
            ['/login'],
            returnAfterLogin ? { queryParams: { returnUrl: state.url } } : {},
          );
        }
        const result = check(user, state.url.split(/[?#]/, 1)[0]);
        return result === true ? true : router.parseUrl(result);
      }),
      catchError(() => of(router.createUrlTree(['/login']))),
    );
  };
}

export const authenticatedGuard: CanActivateFn = userGuard(() => true, true);

export const athleteProfileGuard: CanActivateFn = userGuard(
  (user, path) => (isStaff(user) || path === `/athletes/${user.athleteId}` ? true : homeUrl(user)),
  true,
);

export const homeGuard: CanActivateFn = userGuard((user) => homeUrl(user));

/** Viewing sports data. */
export const staffGuard: CanActivateFn = userGuard((user) =>
  isStaff(user) ? true : homeUrl(user),
);

/** Changing training data, which administrators may only view. */
export const coachGuard: CanActivateFn = userGuard((user) =>
  hasRole(user, 'COACH') ? true : homeUrl(user),
);

export const adminGuard: CanActivateFn = userGuard((user) =>
  hasRole(user, 'ADMIN') ? true : homeUrl(user),
);
