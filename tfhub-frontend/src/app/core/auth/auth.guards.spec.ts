import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { firstValueFrom, of } from 'rxjs';
import { routes } from '../../app.routes';
import { AuthService } from './auth.service';
import { UserRole } from './auth.model';
import { adminGuard, athleteProfileGuard, coachGuard, staffGuard } from './auth.guards';

describe('adminGuard', () => {
  let auth: { ensureSession: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    auth = { ensureSession: vi.fn() };
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AuthService, useValue: auth }],
    });
  });

  const activate = () =>
    firstValueFrom(
      TestBed.runInInjectionContext(() =>
        adminGuard({} as never, { url: '/accounts' } as never),
      ) as import('rxjs').Observable<boolean | ReturnType<Router['createUrlTree']>>,
    );

  it('protects the accounts route and redirects authenticated non-admins', async () => {
    const accountsRoute = routes.find((route) => route.path === 'accounts');
    expect(accountsRoute?.canActivate).toContain(adminGuard);

    auth.ensureSession.mockReturnValue(
      of({
        authenticated: true,
        userId: 1,
        username: 'admin',
        firstName: null,
        lastName: null,
        roles: ['ADMIN'],
        athleteId: null,
      }),
    );
    expect(await activate()).toBe(true);

    auth.ensureSession.mockReturnValue(
      of({
        authenticated: true,
        userId: 2,
        username: 'coach',
        firstName: null,
        lastName: null,
        roles: ['COACH'],
        athleteId: null,
      }),
    );
    const result = await activate();
    expect(result).not.toBe(true);
    expect(TestBed.inject(Router).serializeUrl(result as ReturnType<Router['createUrlTree']>)).toBe(
      '/dashboard',
    );
  });

  it('redirects unauthenticated direct route access to login', async () => {
    auth.ensureSession.mockReturnValue(of(null));
    const result = await activate();
    expect(result).not.toBe(true);
    expect(TestBed.inject(Router).serializeUrl(result as ReturnType<Router['createUrlTree']>)).toBe(
      '/login',
    );
  });

  it('separates viewing from trainer-only routes and supports combined roles', async () => {
    const run = async (
      guard: typeof adminGuard,
      roles: UserRole[],
      athleteId: number | null,
      url = '/x',
    ) => {
      auth.ensureSession.mockReturnValue(
        of({
          authenticated: true,
          userId: 1,
          username: 'user',
          firstName: null,
          lastName: null,
          roles,
          athleteId,
        }),
      );
      const result = await firstValueFrom(
        TestBed.runInInjectionContext(() =>
          guard({} as never, { url } as never),
        ) as import('rxjs').Observable<true | ReturnType<Router['createUrlTree']>>,
      );
      return result === true ? true : TestBed.inject(Router).serializeUrl(result);
    };
    expect(await run(staffGuard, ['ADMIN'], null)).toBe(true);
    expect(await run(coachGuard, ['ADMIN'], null)).toBe('/dashboard');
    expect(await run(coachGuard, ['ADMIN', 'COACH'], null)).toBe(true);
    expect(await run(adminGuard, ['COACH', 'ATHLETE'], 5)).toBe('/dashboard');
    expect(await run(staffGuard, ['ATHLETE'], 5)).toBe('/athletes/5');
    expect(await run(athleteProfileGuard, ['ATHLETE'], 5, '/athletes/6')).toBe('/athletes/5');
    expect(await run(athleteProfileGuard, ['ATHLETE'], 5, '/athletes/5?tab=1')).toBe(true);
    expect(await run(athleteProfileGuard, ['COACH', 'ATHLETE'], 5, '/athletes/6')).toBe(true);

    for (const path of [
      'trainings/new',
      'trainings/:id/edit',
      'trainings/:id/free-text/edit',
      'trainings/:id/complete',
    ]) {
      expect(routes.find((route) => route.path === path)?.canActivate).toEqual([coachGuard]);
    }
  });
});
