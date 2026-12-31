import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { authInterceptor } from './auth.interceptor';

@Component({ template: '' })
class EmptyPage {}

describe('authInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let router: Router;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: EmptyPage }]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    await router.navigateByUrl('/athletes?groupId=2');
  });

  afterEach(() => backend.verify());

  function expire(url: string): void {
    http.get(url).subscribe({ error: () => undefined });
    backend.expectOne(url).flush(null, { status: 401, statusText: 'Unauthorized' });
  }

  it.each(['/api/athletes', '/api/auth/sessions'])(
    'opens the login page and remembers the current one for %s',
    async (url) => {
      expire(url);
      await vi.waitFor(() => expect(router.url).toBe('/login?returnUrl=%2Fathletes%3FgroupId%3D2'));

      expire(url);
      await Promise.resolve();
      expect(router.url).toBe('/login?returnUrl=%2Fathletes%3FgroupId%3D2');
    },
  );

  it.each(['/api/auth/session', '/api/auth/login', '/api/csrf'])(
    'does not redirect for %s',
    async (url) => {
      const navigate = vi.spyOn(router, 'navigate');
      expire(url);
      expect(navigate).not.toHaveBeenCalled();
    },
  );
});
